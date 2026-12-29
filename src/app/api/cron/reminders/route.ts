import { NextRequest, NextResponse } from "next/server";
import { keepMissedOn, pushAutoLine } from "@/lib/missed-line";
import { intakeImageMessages } from "@/lib/intake-card-images";
import { petKindOf, petWords } from "@/lib/pet-kind";
import { listBookings, updateBooking } from "@/lib/bookings-store";
import { autoMuted } from "@/lib/auto-messages";
import { listInvoices } from "@/lib/invoices-store";
import { getSiteConfig } from "@/lib/config-store";
import { cardOn, cardsOff, isFeatureOn } from "@/lib/features";
import { lookupGroomPrograms, massageMix } from "@/lib/grooming-prices";
import { buildBookingConfirmFlex } from "@/lib/booking-line-card";
import {
  buildPrestayFlex,
  buildTimePickerFlex,
  buildReviewRequestFlex,
  buildGroomInfoFlex,
  buildConsentFlex,
  buildDocRequestFlex,
  mergeIntakeCards,
  intakeStartLink,
  politeCat,
  type IntakeEntry,
} from "@/lib/line";
import { getLineCredentials } from "@/lib/line-config";
import { sendTelegram, formatBookingTelegram } from "@/lib/telegram";
import {
  buildDepositReminderCard,
  balanceReminderSender,
  buildPrestayFlexData,
  buildCheckinBodyText,
  inStayBathText,
  buildGroomInfoBody,
  getBookingTimeUrl,
  checkinPickerSender,
  getGroomInfoUrl,
  getConsentUrl,
  getPetDocsUrl,
  buildStayInfoBody,
  bookingScheduleText,
  prestayDue,
} from "@/lib/booking-reminders";
import { deletedLineFilter, listCustomers, getCatGroomInfo, getCatStaffNotes, getIntakeStatus } from "@/lib/customers-store";
import type { StoredBooking } from "@/lib/bookings-store";
import { parseGroomInfo, groomInfoSummary } from "@/lib/groom-info";
import { groomUsesCard, summaryFields } from "@/lib/intake-rules";
import { renderTemplate, consentDates, consentTextFor } from "@/lib/messages";
import { withTenant } from "@/lib/tenant-context";
import { listActiveTenantIds } from "@/lib/tenant-directory";
import { verifyCronSecret } from "@/lib/cron-auth";
import { stayForGroom, groupBookings, groupCatNames } from "@/lib/booking-group";
import { findBirthdayMatch } from "@/lib/birthday-greeting";
import { queueBirthdayGreeting } from "@/lib/birthday-queue";
import { getAppUrlFromEnv } from "@/lib/telegram-config";
import { logAutoRound } from "@/lib/auto-round-log";
import { hasEarlierPaidVisit, returningReviewText, returningShowsButton } from "@/lib/review-returning";

function addDays(dateStr: string, n: number) {
  const dt = new Date(`${dateStr}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}

/**
 * Cron 12:00 น. ไทย (05:00 UTC) — ยืนยันนัดพรุ่งนี้ + เตือนมัดจำ 7 วัน + รายละเอียดเข้าพัก 3 วันก่อน
 * รันแทนทุกร้านที่ยังใช้งานอยู่ — เดิม (จาก CatCha เดี่ยว) รันแค่ร้าน bootstrap ร้านเดียว
 * ทำให้ร้านอื่นในระบบ multi-tenant ไม่เคยได้รับการเตือนอัตโนมัติเลย
 */
export async function GET(req: NextRequest) {
  const denied = verifyCronSecret(req);
  if (denied) return denied;

  const tenantIds = await listActiveTenantIds();
  const results = await Promise.all(
    tenantIds.map(async (tenantId) => {
      try {
        return { tenantId, ...(await withTenant(tenantId, runForTenant)) };
      } catch (e) {
        return { tenantId, ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    })
  );
  await Promise.all(
    results.map((r) =>
      logAutoRound(r.tenantId, "reminders", "12:00", r as unknown as Record<string, unknown>)
    )
  );
  return NextResponse.json({ ok: true, tenants: results.length, results });
}

/**
 * เรื่องที่ต้องขอก่อนรับน้องที่บ้านนี้ยังขาด (ชุดเดียวกับหน้าข้อมูลลูกค้า) — พ่วงไปกับการ์ดอัตโนมัติรอบนั้น
 * ส่งเฉพาะที่ลูกค้ายังไม่ได้ส่ง และนัดไม่ได้ปิดหัวข้อนั้นไว้ · กฎ + กดยินยอม แยกส่งโดยคนเรียก
 * room = ข้อมูลก่อนเข้าพัก + สมุดวัคซีน + บัตรประชาชน
 * groom = เฉพาะการ์ดที่ร้านตั้งให้ขอในนัดอาบน้ำ (สมุดวัคซีน / บัตร — ดู intake-rules.ts) · ประวัติอาบน้ำมีของเดิมแล้ว
 * คืนเป็นรายการเรื่อง — คนเรียกรวมเป็นการ์ดใบเดียวด้วย mergeIntakeCards
 */
async function intakeCardsFor(
  group: StoredBooking[],
  mode: "room" | "groom",
  cfg: Awaited<ReturnType<typeof getSiteConfig>>
): Promise<IntakeEntry[]> {
  if (cfg.automation?.intakeAutoEnabled === false) return [];
  const primary = group[0];
  const to = primary.lineUserId;
  if (!to) return [];
  const status = await Promise.all(group.map((x) => getIntakeStatus(String(x.lineUserId || to), x.catName)));
  const out: IntakeEntry[] = [];
  const names = (xs: StoredBooking[]) => xs.map((x) => x.catName).join(", ");

  if (mode === "room") {
    const needStay = group.filter((x, i) => !autoMuted(x, "stayInfo") && !status[i].stayInfo);
    if (needStay.length > 0) {
      const url = await getGroomInfoUrl(needStay.map((x) => x.id), "stay");
      const style = cfg.cards?.groomInfo;
      const btn = style?.texts?.button || "🩺 แจ้งประวัติน้อง";
      out.push({
        kind: "stayInfo",
        url: url || undefined,
        count: needStay.length,
        ids: needStay.map((x) => x.id),
        card: buildGroomInfoFlex(
          {
            catName: names(needStay),
            petEmoji: petWords(cfg).emoji,
            dateText: bookingScheduleText(primary),
            body: buildStayInfoBody(
              { catName: needStay.length > 1 ? `น้องๆ ${needStay.length} ตัว` : names(needStay) },
              cfg
            ),
            url: url || undefined,
            label: needStay.length > 1 ? `${btn} (${needStay.length} ตัว)` : btn,
          },
          // หัวที่ร้านตั้งเองเป็นของการ์ดก่อนอาบน้ำ — นัดเข้าพักใช้หัวเข้าพักเสมอ
          { ...style, texts: { ...style?.texts, header: "🐾 ข้อมูลน้องก่อนเข้าพัก" } }
        ),
      });
    }
  }

  const wantVaccine = mode === "room" || groomUsesCard(cfg, "vaccine");
  // สมุดวัคซีนขอทุกรอบ (วัคซีนหมดอายุได้) — ข้ามเฉพาะนัดที่แนบมาแล้ว
  // ร้านเปิด "นัดอาบน้ำ ขอสมุดวัคซีนครั้งเดียว" → น้องมีรูปในบัญชีแล้วไม่ขอ (เข้าพักยังขอทุกรอบ)
  const groomOnce = mode === "groom" && cfg.automation?.groomVaccineOnce === true;
  const needVaccine = group.filter(
    (x, i) => wantVaccine && !autoMuted(x, "vaccine") && !x.vaccinePhotoUrl && !(groomOnce && status[i].vaccine)
  );
  if (needVaccine.length > 0) {
    const url = await getPetDocsUrl(needVaccine.map((x) => x.id), "vaccine");
    if (url) {
      out.push({
        kind: "vaccine",
        url,
        count: needVaccine.length,
        ids: needVaccine.map((x) => x.id),
        card: buildDocRequestFlex(
          {
            kind: "vaccine",
            businessName: cfg.business.name,
            catName: names(needVaccine),
            petEmoji: petWords(cfg).emoji,
            dateText: bookingScheduleText(primary),
            url,
          },
          cfg.cards?.docRequest
        ),
      });
    }
  }

  if (
    (mode === "room" || groomUsesCard(cfg, "idcard")) &&
    !group.every((x) => autoMuted(x, "idcard")) &&
    !status[0].idCard
  ) {
    const url = await getPetDocsUrl([primary.id], "idcard");
    if (url) {
      out.push({
        kind: "idcard",
        url,
        ids: [primary.id],
        card: buildDocRequestFlex(
          {
            kind: "idcard",
            businessName: cfg.business.name,
            catName: names(group),
            petEmoji: petWords(cfg).emoji,
            dateText: bookingScheduleText(primary),
            url,
          },
          cfg.cards?.docRequest
        ),
      });
    }
  }
  return out;
}

/** การ์ดกฎ + กดยินยอม ของนัดนี้ — ทุกนัดต้องกดยอมรับใหม่ (ลูกค้าเก่าก็ด้วย) ยอมรับแล้วไม่ส่งซ้ำ */
async function consentCardFor(
  group: StoredBooking[],
  b: StoredBooking,
  cfg: Awaited<ReturnType<typeof getSiteConfig>>
): Promise<IntakeEntry | null> {
  if (group.every((x) => autoMuted(x, "consent")) || group.every((x) => x.consentAcceptedAt)) return null;
  const consentUrl = await getConsentUrl(b.id);
  if (!consentUrl) return null;
  const card = buildConsentFlex(
    {
      businessName: cfg.business.name,
      ...consentTextFor(cfg.messages, b.service, "th", {
        ...massageMix(group, lookupGroomPrograms(cfg)),
      }),
      catName: String(b.catName),
      petEmoji: petWords(cfg).emoji,
      ...consentDates(b, cfg.rooms),
      url: consentUrl,
    },
    cfg.cards?.consent
  );
  return { kind: "consent", url: consentUrl, ids: [b.id], card };
}

async function runForTenant() {
  const cfg = await getSiteConfig();
  const auto = cfg.automation;
  /** การ์ดรวมขอข้อมูลใช้ปุ่มเดียวไล่ทีละหน้า — ต้องมี LIFF ID */
  const liffId = (await getLineCredentials())?.liffId;
  const errors: string[] = [];
  let sent = 0;
  let groomInfoCards = 0;
  let groomBriefs = 0;

  const todayStr = new Date().toISOString().slice(0, 10);
  // การ์ดที่ร้านปิดในตั้งค่า › เปิด/ปิดฟีเจอร์ = ถือว่าทุกนัดปิดหัวข้อนั้นไว้ (ไม่ได้บันทึกลงนัดจริง)
  // ยกเว้นการ์ดเตรียมตัว — ชุดก่อนเข้าพักยังต้องส่งเรื่องอื่นที่เปิดอยู่ แค่ไม่ใส่การ์ดเตรียมตัว
  const featureMuted = cardsOff(cfg).filter((t) => t !== "prestay");
  // ร้านลบลูกค้าแล้ว = ไม่ส่งอะไรหานัดเก่าของคนนั้นอีก (นัดยังค้างในปฏิทินร้าน)
  const cutOff = await deletedLineFilter();
  const allBookings = (await listBookings()).filter((b) => !cutOff(b)).map((b) =>
    featureMuted.length ? { ...b, autoOff: [...(b.autoOff || []), ...featureMuted] } : b
  );
  const allInvoices = await listInvoices();

  // ── ยืนยันนัด ล่วงหน้า N วัน (ตั้งค่าได้ · เปิด/ปิดได้) ──
  const confirmDate = addDays(todayStr, auto?.confirmDaysBefore ?? 1);
  const confirmList =
    auto?.confirmTomorrowEnabled === false
      ? []
      : allBookings.filter(
          (b) =>
            b.lineUserId &&
            b.status !== "cancelled" &&
            b.status !== "no_show" &&
            !autoMuted(b, "confirm") &&
            (b.checkin || b.date) === confirmDate &&
            // อาบน้ำก่อนกลับ: น้องอยู่ที่ร้านแล้ว ไม่ต้องยืนยัน/ขอประวัติแยก — เป็นส่วนหนึ่งของการเข้าพัก
            !stayForGroom(b, allBookings)
        );
  // นัดที่ถึงรอบส่งวันนี้แต่ไม่ได้ผูกกับ LINE ลูกค้า — ส่งการ์ดไม่ได้ จดไว้ให้ร้านเห็นในประวัติการใช้งาน
  const dueDates = new Set([confirmDate, addDays(todayStr, auto?.prestayReminderDays ?? 3)]);
  const noLine = allBookings.filter(
    (b) =>
      !b.lineUserId &&
      b.status !== "cancelled" &&
      b.status !== "no_show" &&
      dueDates.has(String(b.checkin || b.date || ""))
  ).length;

  // บ้านเดียวกัน วันเดียวกัน (จองหลายตัวพร้อมกัน) → รวมเป็นการ์ดยืนยันใบเดียว
  // อาบน้ำคนละรอบเวลาก็รวม (groomByDay) — การ์ดบอกเวลารายตัวให้เอง ลูกค้ากดยืนยันครั้งเดียวทั้งบ้าน
  // ลิงก์ยืนยันใช้ตัวแทนกลุ่มได้ เพราะหน้า "คิวของฉัน" จัดกลุ่มด้วยกุญแจเดียวกันนี้
  for (const group of groupBookings(confirmList, { groomByDay: true })) {
    const primary = group[0];
    if (!primary.lineUserId) continue;
    try {
      const catLabel = groupCatNames(group);
      // เข้าพักที่ลูกค้าเลือกเวลามาส่งแล้ว = ยืนยันกับเราแล้ว และได้การ์ดเตรียมตัว (วัน/ห้อง) ไปก่อนหน้านี้แล้ว
      // ไม่ต้องส่งการ์ด "กำหนดการนัด" ซ้ำอีกใบ — ส่งเฉพาะบ้านที่ยังไม่ได้เลือกเวลา
      // จองกระชั้นที่ได้ชุดก่อนเข้าพักตามหลังในรอบนี้ (ดู prestayDue) — ชุดนั้นบอกวัน/ห้องแล้ว ไม่ต้องส่งซ้ำ
      const skipConfirmCard =
        primary.service === "room" &&
        (group.every((x) => x.arrivalTime) ||
          (auto?.prestayReminderEnabled !== false &&
            cardOn(cfg, "prestay") &&
            !group.every((x) => autoMuted(x, "prestay")) &&
            prestayDue(group, cfg) === "catchup"));
      // รวมการ์ดของวันนี้ไว้ใน push เดียว (เตือนนัด + ขอประวัติ ถ้าจำเป็น) — นับ 1 ข้อความ LINE
      const dayMessages: object[] = skipConfirmCard ? [] : [
        await buildBookingConfirmFlex({
          id: primary.id,
          catName: catLabel,
          customerName: primary.customerName,
          service: primary.service,
          date: primary.date,
          time: primary.time,
          checkin: primary.checkin,
          checkout: primary.checkout,
          room: primary.room,
          roomSegments: primary.roomSegments,
          notes: primary.notes,
          groomProgram: primary.groomProgram,
          transport: primary.transport,
          branchId: primary.branchId,
        }, group),
      ];

      // เรื่องที่ต้องขอจากลูกค้ารอบนี้ (ประวัติ/สมุดวัคซีน/กฎ) — รวมเป็นการ์ดใบเดียวตอนท้าย
      const intake: IntakeEntry[] = [];

      // นัดอาบน้ำ: เช็คทีละตัวในกลุ่ม — ตัวที่เคยกรอกประวัติแล้วบรีฟให้ร้านทาง Telegram
      // ตัวที่ยังไม่เคย รวมขอในการ์ดเดียว (ลิงก์เดียวกรอกได้ครบทุกตัว เหมือนปุ่มขอประวัติรวม)
      if (auto?.groomInfoEnabled !== false && primary.service === "groom") {
        const checked: { b: typeof primary; info: ReturnType<typeof parseGroomInfo>; fresh: boolean }[] = [];
        for (const cat of group) {
          if (autoMuted(cat, "groomInfo") || !cat.lineUserId) continue;
          const st = await getIntakeStatus(cat.lineUserId, cat.catName);
          const info = parseGroomInfo(await getCatGroomInfo(cat.lineUserId, cat.catName));
          checked.push({ b: cat, info, fresh: st.groomInfo });
        }
        const alreadyHave = checked.filter((x) => x.info);
        // ยังไม่เคยกรอก หรือข้อ "ถามใหม่ทุกนัด" (โรคติดต่อ/เชื้อรา) ตอบไว้นานแล้ว → ขอฟอร์มอีกรอบ
        const needInfo = checked.filter((x) => !x.fresh);

        for (const { b: cat, info } of alreadyHave) {
          // โน้ตนิสัย/โน้ตลับร้าน — สิ่งที่ช่างต้องรู้ก่อนจับน้อง (เช่น กัด ดุตอนอาบ)
          // Telegram เห็นเฉพาะพนักงาน จึงใส่โน้ตลับได้ ลูกค้าไม่เห็น
          const notes = cat.lineUserId
            ? await getCatStaffNotes(cat.lineUserId, cat.catName)
            : undefined;
          await sendTelegram(
            formatBookingTelegram(`🩺 บรีฟก่อนอาบน้ำ: ${cat.catName}`, {
              ลูกค้า: cat.customerName,
              วันนัด: `${cat.date || ""}${cat.time ? ` ${cat.time}` : ""}`,
              ...groomInfoSummary(info!, summaryFields("groom", petKindOf(cfg), cfg, info as Record<string, unknown>)),
              ...(notes?.medical ? { "โรคประจำตัว/ยา": notes.medical } : {}),
              ...(notes?.seizureHistory ? { "ประวัติชัก/ช็อค": notes.seizureHistory } : {}),
              ...(notes?.allergy ? { ประวัติการแพ้: notes.allergy } : {}),
              ...(notes?.staffNote ? { นิสัย: notes.staffNote } : {}),
              ...(notes?.privateNote ? { "🔒 โน้ตลับร้าน": notes.privateNote } : {}),
              ...(cat.notes ? { โน้ตนัดนี้: cat.notes } : {}),
            })
          );
          groomBriefs++;
        }
        // เคยกรอกประวัติแล้ว = ไม่ส่งการ์ดขอประวัติอีก — ยกเว้นข้อ "ถามใหม่ทุกนัด" ที่ตอบไว้นานแล้ว (ฟอร์มโชว์แค่ข้อนั้น)
        // ร้านยังได้บรีฟทาง Telegram ด้านบนตามเดิม
        // ยังไม่เคยกรอกประวัติ แต่ร้านเคยจดโน้ตไว้ (เช่น "กัด") — ช่างต้องรู้อยู่ดี
        // ไม่งั้นเคสอันตรายที่สุดคือเคสที่ไม่มีประวัติ กลับเป็นเคสที่ไม่มีใครเตือน
        for (const { b: cat } of needInfo.filter((x) => !x.info)) {
          const notes = cat.lineUserId
            ? await getCatStaffNotes(cat.lineUserId, cat.catName)
            : undefined;
          if (
            !notes?.privateNote &&
            !notes?.staffNote &&
            !notes?.medical &&
            !notes?.seizureHistory &&
            !notes?.allergy
          )
            continue;
          await sendTelegram(
            formatBookingTelegram(`🩺 บรีฟก่อนอาบน้ำ: ${cat.catName}`, {
              ลูกค้า: cat.customerName,
              วันนัด: `${cat.date || ""}${cat.time ? ` ${cat.time}` : ""}`,
              ประวัติ: "ยังไม่เคยกรอก — ขอไปในการ์ดวันนี้แล้ว",
              ...(notes.medical ? { "โรคประจำตัว/ยา": notes.medical } : {}),
              ...(notes.seizureHistory ? { "ประวัติชัก/ช็อค": notes.seizureHistory } : {}),
              ...(notes.allergy ? { ประวัติการแพ้: notes.allergy } : {}),
              ...(notes.staffNote ? { นิสัย: notes.staffNote } : {}),
              ...(notes.privateNote ? { "🔒 โน้ตลับร้าน": notes.privateNote } : {}),
            })
          );
          groomBriefs++;
        }
        if (needInfo.length > 0) {
          const names = needInfo.map((x) => x.b.catName).join(", ");
          const url = await getGroomInfoUrl(needInfo.map((x) => x.b.id));
          intake.push({
            kind: "info",
            url: url || undefined,
            count: needInfo.length,
            ids: needInfo.map((x) => x.b.id),
            card: buildGroomInfoFlex({
              catName: names,
              petEmoji: petWords(cfg).emoji,
              dateText: primary.date ? `📅 นัดอาบน้ำ: ${primary.date}${primary.time ? ` ${primary.time}` : ""}` : undefined,
              body: buildGroomInfoBody(
                { catName: needInfo.length > 1 ? `น้องๆ ${needInfo.length} ตัว` : names },
                cfg
              ),
              url: url || undefined,
              label:
                needInfo.length > 1
                  ? `🩺 แจ้งประวัติน้อง (${needInfo.length} ตัว)`
                  : "🩺 แจ้งประวัติน้อง",
            }, cfg.cards?.groomInfo),
          });
          groomInfoCards++;
        }
      }

      // นัดอาบน้ำ: ถามสมุดวัคซีน / กฎ+กดยินยอม ที่ยังขาด (เฉพาะที่ร้านตั้งให้ขอในนัดอาบน้ำ) พ่วงไปกับการ์ดยืนยันเลย
      // (นัดเข้าพักถามในชุดก่อนเข้าพักแทน — ส่งล่วงหน้ากว่า มีเวลาเตรียม)
      if (primary.service === "groom") {
        intake.push(...(await intakeCardsFor(group, "groom", cfg)));
        if (cfg.automation?.intakeAutoEnabled !== false && groomUsesCard(cfg, "consent")) {
          const consent = await consentCardFor(group, primary, cfg);
          if (consent) intake.push(consent);
        }
      }
      // ยังไม่เคยตอบแบบสอบถามก่อนอาบน้ำ → รูปที่ร้านตั้งไว้ไปก่อนการ์ด (ร้านไม่ตั้ง = ไม่มีรูป)
      dayMessages.push(...intakeImageMessages(cfg, intake));
      // ขาดหลายเรื่อง = การ์ดใบเดียว ปุ่มเดียวไล่ทีละหน้า (เรื่องเดียว = การ์ดเดิม)
      dayMessages.push(
        ...mergeIntakeCards(
          intake,
          {
            service: primary.service === "room" ? "stay" : "groom",
            catName: catLabel,
            petEmoji: petWords(cfg).emoji,
            businessName: cfg.business.name,
            dateText: bookingScheduleText(primary),
            flow: liffId ? { liffId, by: "b" } : undefined,
          },
          cfg.cards?.intake
        )
      );

      // ไม่มีปุ่มยืนยันนัดแล้ว (กรอกข้อมูล = ยืนยัน) — นัดอาบน้ำที่ไม่มีอะไรต้องกรอกเลย
      // ถือว่ายืนยันตั้งแต่ได้การ์ดกำหนดการนัด ไม่ค้าง "รอยืนยัน" (ลูกค้าจองเองยังรอร้านยืนยันตามเดิม)
      if (primary.service === "groom" && intake.length === 0 && dayMessages.length > 0) {
        for (const x of group) {
          if (x.status === "pending" && !x.selfBooked) await updateBooking(x.id, { status: "confirmed" });
        }
      }

      if (dayMessages.length === 0) continue;
      await pushAutoLine(String(primary.lineUserId), dayMessages, {
        label: primary.service === "room" ? "แจ้งนัด + ขอข้อมูลก่อนเข้าพัก" : "แจ้งนัด + ขอข้อมูลก่อนอาบน้ำ",
        customerName: primary.customerName,
        catName: catLabel,
        bookingIds: group.map((x) => x.id),
        date: primary.checkin || primary.date,
      });
      sent++;
    } catch (e) {
      errors.push(`${primary.id}: ${String(e)}`);
    }
  }

  // ── เตือนก่อนเข้าพัก (ห้องพัก) — จำนวนวันตั้งค่าได้ในหลังบ้าน ──
  const in7 = addDays(todayStr, auto?.depositReminderDays ?? 7);
  const afterCheckoutReview = addDays(todayStr, -(auto?.reviewRequestDaysAfter ?? 1));

  let depositReminders = 0;
  let prestayReminders = 0;
  let reviewRequests = 0;

  // บ้านเดียวกันเข้าพักพร้อมกันหลายตัว = การ์ดใบเดียว ไม่ใช่ใบต่อแมวหนึ่งตัว
  // (เมื่อก่อนวนทีละนัด บ้านที่ฝาก 3 ตัวจึงได้การ์ดเลือกเวลารับ-ส่งรัวๆ 3 ใบ)
  const roomStays = allBookings.filter(
    (b) =>
      b.service === "room" &&
      b.lineUserId &&
      b.status !== "cancelled" &&
      b.status !== "no_show"
  );
  for (const group of groupBookings(roomStays)) {
    const primary = group[0];
    const ids = group.map((x) => x.id);
    // ใช้ชื่อรวมทุกตัวในการ์ด แต่คงข้อมูลนัดอื่นๆ ของตัวแทนกลุ่มไว้
    const b = { ...primary, catName: groupCatNames(group) };
    const to = String(primary.lineUserId);
    /** ปิดเฉพาะเมื่อปิดครบทุกตัวในบ้าน — ปิดตัวเดียวไม่ควรทำให้ทั้งบ้านเงียบ */
    const groupMuted = (topic: string) => group.every((x) => autoMuted(x, topic));

    // #1 — แจ้งยอดคงเหลือแยก N วันก่อนเข้าพัก (ถ้ามีมัดจำ + ยังค้าง) — ปกติยอดอยู่ในการ์ดเตรียมตัว
    // ส่งแยกเฉพาะเมื่อปิดการ์ดเตรียมตัว หรือตั้งให้เตือนยอดหลังการ์ดเตรียมตัว (ดู balanceReminderSender)
    if (b.checkin === in7 && balanceReminderSender(group, cfg) === "deposit") {
      const inv = allInvoices.find(
        (i) => i.bookingId && ids.includes(i.bookingId) && i.status === "pending" && (i.deposit || 0) > 0
      );
      if (inv) {
        const card = buildDepositReminderCard(b, inv, cfg);
        if (card) {
          try {
            await pushAutoLine(to, [card], {
              label: "แจ้งยอดคงเหลือก่อนเข้าพัก",
              customerName: b.customerName,
              catName: String(b.catName),
              bookingIds: ids,
              date: b.checkin,
            });
            depositReminders++;
          } catch (e) {
            errors.push(`deposit ${b.id}: ${String(e)}`);
          }
        }
        // แจ้งร้านด้วย — ลูกค้าอาจไม่สนใจการ์ดที่ส่งไป กันร้านลืมตามเก็บยอดคงเหลือตอนวันเข้าพักจริง
        const remaining = inv.total - (inv.deposit || 0);
        if (remaining > 0) {
          await sendTelegram(
            formatBookingTelegram(`💰 เตือนเก็บยอดคงเหลือ (เข้าพักอีก ${auto?.depositReminderDays ?? 7} วัน)`, {
              ลูกค้า: b.customerName,
              น้อง: String(b.catName),
              เข้าพัก: b.checkin || b.date || "",
              ยอดคงเหลือ: `${remaining.toLocaleString()} บาท`,
            })
          );
        }
      }
    }

    // #4 — ก่อนเข้าพัก N วัน: การ์ดใบเดียว = เตรียมตัว + ข้อมูลที่ยังขาด (ปุ่มเดียว) + ยอดคงเหลือ
    // + ปุ่มเลือกเวลาส่งน้อง — ลิงก์ยอมรับชี้ที่นัดนี้เท่านั้น
    if (
      auto?.prestayReminderEnabled !== false &&
      !groupMuted("prestay") &&
      prestayDue(group, cfg) !== null
    ) {
      // ปุ่มเลือกเวลาเช็คอินอยู่ในการ์ดเตรียมตัวเลย ไม่ส่งการ์ดเลือกเวลาแยกอีกใบ
      // (ข้ามถ้าเลือกเวลาแล้ว หรือ cron เตือนเช็คอินเป็นคนส่งแทน — บ้านหนึ่งได้ปุ่มนี้รอบเดียว)
      // จองกระชั้นจนรอบเตือนเช็คอินก็ผ่านไปแล้ว — ใส่ปุ่มเลือกเวลาในชุดตามหลังนี้แทน (ถ้ายังไม่ได้เลือก)
      const picker = checkinPickerSender(group, cfg);
      const lateNoPicker =
        picker === null &&
        prestayDue(group, cfg) === "catchup" &&
        isFeatureOn(cfg, "checkinTime") &&
        group.some((x) => !x.arrivalTime);
      const timeUrl =
        picker === "prestay" || lateNoPicker
          ? await getBookingTimeUrl(b.id, "checkin")
          : "";
      // กฎ + กดยินยอม (ปิดรายนัดได้ ไม่ส่งซ้ำถ้ากดยอมรับนัดนี้แล้ว) + ข้อมูลก่อนเข้าพัก / สมุดวัคซีน /
      // บัตรประชาชน ที่ยังขาด → เป็นปุ่มเดียวในการ์ดเตรียมตัว ระบบพาไปทีละหน้า
      const consent = await consentCardFor(group, b, cfg);
      const intake = [...(consent ? [consent] : []), ...(await intakeCardsFor(group, "room", cfg))];
      // มีเรื่องต้องกรอกด้วย → เลือกเวลาส่งน้องเป็นขั้นหนึ่งในปุ่มเดียวกัน (ก่อนกดยินยอมขั้นสุดท้าย)
      // ลูกค้ากดปุ่มเดียวแล้วตอบทุกอย่างจบ ไม่ต้องกลับมากดปุ่มเลือกเวลาอีกปุ่ม
      const timeInFlow = !!timeUrl && intake.length > 0;
      if (timeInFlow) {
        intake.push({
          kind: "time",
          url: timeUrl,
          ids: [b.id],
          card: buildTimePickerFlex({
            title: "🕒 เลือกเวลาเข้าพัก",
            body: buildCheckinBodyText(b, cfg),
            url: timeUrl,
            label: "🕒 เลือกเวลาส่งน้อง",
          }, cfg.cards?.timePicker),
        });
      }
      const flow = liffId ? { liffId, by: "b" as const } : undefined;
      const prestayOn = cardOn(cfg, "prestay");
      const intakeLink = prestayOn ? intakeStartLink(intake, { flow }, cfg.cards?.intake) : null;
      // ยอดคงเหลือ (มีบิลค้าง + มัดจำแล้ว) อยู่ในการ์ดใบเดียวกัน
      let balanceCard: object | null = null;
      let balance: Parameters<typeof buildPrestayFlex>[0]["balance"];
      if (balanceReminderSender(group, cfg) === "prestay") {
        const inv = allInvoices.find(
          (i) => i.bookingId && ids.includes(i.bookingId) && i.status === "pending" && (i.deposit || 0) > 0
        );
        const remaining = inv ? inv.total - (inv.deposit || 0) : 0;
        if (inv && remaining > 0) {
          balance = {
            deposit: inv.deposit || 0,
            remaining,
            bankName: cfg.payment.bankName,
            accountNumber: cfg.payment.accountNumber,
            accountName: cfg.payment.accountName,
          };
          if (!prestayOn) balanceCard = buildDepositReminderCard(b, inv, cfg);
        }
      }
      // ทุกอย่างรวมในการ์ดใบเดียว: เตรียมตัว + ข้อมูลที่ยังขาด + ยอดคงเหลือ + ปุ่มเลือกเวลา
      const prestayBundle: object[] = prestayOn
        ? [
            buildPrestayFlex({
              ...buildPrestayFlexData(b, cfg),
              bath: inStayBathText(ids, allBookings, cfg) || undefined,
              consentUrl: undefined,
              timeUrl: (!timeInFlow && timeUrl) || undefined,
              intake: intakeLink || undefined,
              balance,
            }, cfg.cards?.prestay),
          ]
        : [];
      // ร้านปิดการ์ดเตรียมตัว / ทำเป็นปุ่มเดียวไม่ได้ (ไม่มี LIFF ID) → การ์ดขอข้อมูลแยกแบบเดิม
      if (!intakeLink) {
        prestayBundle.push(
          ...mergeIntakeCards(
            intake,
            {
              service: "stay",
              catName: String(b.catName),
              petEmoji: petWords(cfg).emoji,
              businessName: cfg.business.name,
              dateText: bookingScheduleText(b),
              flow,
            },
            cfg.cards?.intake
          )
        );
      }
      // ร้านปิดการ์ดเตรียมตัว → ปุ่มเลือกเวลา/ยอดคงเหลือไม่มีที่อยู่ ส่งเป็นการ์ดแยกเหมือนเดิม
      if (!prestayOn && timeUrl && !timeInFlow) {
        prestayBundle.push(
          buildTimePickerFlex({
            title: "🕒 เลือกเวลาเข้าพัก",
            body: buildCheckinBodyText(b, cfg),
            url: timeUrl,
            label: "🕒 เลือกเวลาส่งน้อง",
          }, cfg.cards?.timePicker)
        );
      }
      if (balanceCard) prestayBundle.push(balanceCard);
      // ยังไม่ได้ตอบแบบสอบถามก่อนเข้าพัก → รูปที่ร้านตั้งไว้ไปก่อนการ์ด (ร้านไม่ตั้ง = ไม่มีรูป)
      if (prestayBundle.length > 0) {
        const withBath = Boolean(inStayBathText(ids, allBookings, cfg));
        prestayBundle.unshift(...intakeImageMessages(cfg, intake, { withBath }));
      }
      // ร้านปิดการ์ดเตรียมตัว และบ้านนี้ไม่มีเรื่องอื่นต้องส่ง — ไม่ส่งอะไร
      if (prestayBundle.length > 0) {
        try {
          await pushAutoLine(to, prestayBundle, {
            label: "เตรียมตัวก่อนเข้าพัก + ขอข้อมูล",
            customerName: b.customerName,
            catName: String(b.catName),
            bookingIds: ids,
            date: b.checkin,
          });
          prestayReminders++;
        } catch (e) {
          errors.push(`prestay ${b.id}: ${String(e)}`);
        }
      }
    }

    // เตือนเช็คอิน/เช็คเอาท์ (ถามเวลามาส่ง/มารับน้อง) ย้ายไปที่ cron/checkin-checkout
    // แล้ว — เวลาที่ส่งตั้งได้ในหลังบ้าน (เช้า/เที่ยง/หัวค่ำ) จึงต้องมี cron แยกที่รันได้
    // หลายรอบต่อวัน ไม่ใช่ผูกกับรอบเที่ยงของ cron นี้ตัวเดียวเหมือนก่อน

    // ⭐ ขอรีวิว หลังเช็คเอาท์ (แยกจากใบเสร็จ — ลูกค้าใช้บริการจริงแล้ว)
    if (
      auto?.reviewRequestEnabled !== false &&
      !groupMuted("review") &&
      b.checkout &&
      b.checkout === afterCheckoutReview
    ) {
      const reviewUrl = cfg.business.reviewUrl || cfg.business.maps;
      if (reviewUrl) {
        // ลูกค้าเก่า (เคยมีบิลจ่ายแล้วก่อนรอบนี้) + ร้านตั้งข้อความลูกค้าเก่าไว้ → ส่งคำขอบคุณแทนคำขอรีวิว
        const returning = returningReviewText(cfg.cards?.review);
        const stayInv = allInvoices.find((i) => i.bookingId && ids.includes(i.bookingId));
        const isReturning =
          !!returning &&
          hasEarlierPaidVisit(allInvoices, stayInv?.customerId, {
            invoiceId: stayInv?.id,
            bookingIds: ids,
            before: stayInv?.createdAt || b.createdAt,
          });
        const flex = buildReviewRequestFlex({
          title: isReturning && returning ? returning.title : "⭐ ขอบคุณที่ใช้บริการค่ะ",
          body: renderTemplate(isReturning && returning ? returning.body : cfg.messages.reviewRequest, {
            shop: cfg.business.name,
            cat: politeCat(b.catName),
          }),
          reviewUrl,
          reviewLabel: cfg.business.reviewButtonText,
          hideButton: isReturning && !returningShowsButton(cfg.cards?.review),
        }, cfg.cards?.review);
        try {
          await pushAutoLine(to, [flex], {
            label: "ขอรีวิวหลังเช็คเอาท์",
            customerName: b.customerName,
            catName: String(b.catName),
            bookingIds: ids,
            date: b.checkout,
          });
          reviewRequests++;
        } catch (e) {
          errors.push(`review ${b.id}: ${String(e)}`);
        }
      }
    }
  }

  // ── 🎂 คัดกรองวันเกิด (แมว/เจ้าของ) เข้าคิวรอตรวจ — ไม่ส่งอัตโนมัติ ──
  // เดิมส่งทันทีตอนเจอ ข้อความหรือชื่อผิดแก้ทีหลังไม่ได้ ตอนนี้จอดในคิวให้คนตรวจ
  // แล้วกดส่งเองที่ /admin/birthdays — คูปองก็ยังไม่แจกจนกว่าจะกดส่งจริง (ดูใน route นั้น)
  let birthdayQueued = 0;
  const mmdd = todayStr.slice(5); // "MM-DD"
  try {
    if (auto?.birthdayEnabled !== false && isFeatureOn(cfg, "birthdays")) {
      const allCustomers = await listCustomers();
      for (const c of allCustomers) {
        if (!c.lineUserId || c.marketingConsent === false) continue;
        const hit = findBirthdayMatch(c, mmdd);
        if (!hit) continue;
        try {
          const res = await queueBirthdayGreeting({
            customerId: c.id,
            customerName: c.name,
            kind: hit.kind,
            catName: hit.catName,
            forDate: todayStr,
          });
          if (res.queued) birthdayQueued++;
        } catch (e) {
          errors.push(`birthday-queue ${c.id}: ${String(e)}`);
        }
      }
    }
  } catch (e) {
    errors.push(`birthday-scan: ${String(e)}`);
  }

  if (birthdayQueued > 0) {
    const base = getAppUrlFromEnv();
    await sendTelegram(
      formatBookingTelegram("🎂 มีวันเกิดรอตรวจก่อนส่ง", {
        จำนวน: String(birthdayQueued),
        ตรวจที่: base ? `${base}/admin/birthdays` : "หลังบ้าน > วันเกิดลูกค้า",
      })
    );
  }

  // ร้านเปิดเก็บการ์ดที่ส่งไม่ถึงไว้ (ค่าเริ่มต้นปิด) → Telegram บอกด้วยว่าส่งไม่ถึงกี่ใบ
  const missedHint = errors.length > 0 && (await keepMissedOn());
  if (
    confirmList.length > 0 ||
    depositReminders > 0 ||
    prestayReminders > 0 ||
    reviewRequests > 0 ||
    groomInfoCards > 0 ||
    groomBriefs > 0 ||
    missedHint
  ) {
    await sendTelegram(
      formatBookingTelegram("⏰ เตือนอัตโนมัติ 12:00", {
        ยืนยันนัด: String(confirmList.length),
        ส่งการ์ดสำเร็จ: String(sent),
        แจ้งยอดคงเหลือ: String(depositReminders),
        แจ้งเข้าพัก: String(prestayReminders),
        ขอรีวิว: String(reviewRequests),
        ประวัติก่อนอาบน้ำ: String(groomInfoCards),
        บรีฟก่อนอาบน้ำ: String(groomBriefs),
        ...(missedHint
          ? {
              "⚠️ ส่ง LINE ไม่ถึง": `${errors.length} รายการ`,
              ทำต่อ: "ก๊อปข้อความส่งเองในแชทลูกค้า ที่หน้าแรกหลังบ้าน › การ์ดที่ส่งไม่ถึง",
            }
          : {}),
      })
    );
  }

  // หมายเหตุ: "เตรียมตัวพรุ่งนี้" ย้ายไปส่งรวมกับสรุปปิดวันตอน 2 ทุ่ม (cron/daily-close)
  // แล้ว — ไม่ส่งซ้ำตอนเที่ยงอีก

  return {
    ok: true,
    due: confirmList.length,
    sent,
    depositReminders,
    prestayReminders,
    reviewRequests,
    groomInfoCards,
    groomBriefs,
    birthdayQueued,
    noLine,
    errors,
  };
}
