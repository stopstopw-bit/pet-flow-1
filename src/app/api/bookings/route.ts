import { GROOM_EXTRA_CARDS, groomUsesCard } from "@/lib/intake-rules";
import { receiptCourseSummary } from "@/lib/packages-store";
import { NextRequest, NextResponse } from "next/server";
import { intakeImageMessages } from "@/lib/intake-card-images";
import { petWords } from "@/lib/pet-kind";
import { isDayCareStay } from "@/lib/day-care";
import {
  createCalendarEvent,
  updateCalendarEventConfirmed,
  updateCalendarEvent,
  deleteCalendarEvent,
  bookingCalendarPayload,
  transportCalendarText,
} from "@/lib/calendar";
import {
  addBooking,
  cancelBooking,
  getBooking,
  listBookings,
  listBookingsByCustomerName,
  toBooking,
  updateBooking,
  deleteBooking,
  addBookingVaccinePhotos,
  setBookingVaccinePhotos,
  type StoredBooking,
} from "@/lib/bookings-store";
import { splitVaccinePhotos } from "@/lib/vaccine-photos";
import { AUTO_MESSAGE_TOPICS } from "@/lib/auto-messages";
import { rescheduleGroup, type DatePatch } from "@/lib/stay-sync";
import { bookingMatchesCustomer } from "@/lib/booking-customer-match";
import { catNameKey } from "@/lib/cat-name-replace";
import { isFeatureOn } from "@/lib/features";
import { groomProgram, isMassageProgram, lookupGroomPrograms, massageMix } from "@/lib/grooming-prices";
import { SESSION_COOKIE, verifySession } from "@/lib/auth";
import { withResolvedTenant, withTenant } from "@/lib/tenant-context";
import { requireCustomerSession, noCustomerSessionResponse } from "@/lib/customer-session";
import { copyCustomerDocsToBookings, findCustomerByLine, lineDeletedAt, listCustomers, resolveCustomerForBooking } from "@/lib/customers-store";
import { sendTelegramLater, formatBookingTelegram } from "@/lib/telegram";
import {
  pushLineMessage,
  buildConsentFlex,
  buildPrestayFlex,
  buildTimePickerFlex,
  buildGroomInfoFlex,
  buildDepositRequestFlex,
  buildBillSummaryFlex,
  buildReviewRequestFlex,
  reviewMessageFor,
  buildReceiptFlex,
  buildReadyForPickupFlex,
  buildDepositThanksFlex,
  buildDocRequestFlex,
  mergeIntakeCards,
  politeName,
  politeCat,
  type IntakeEntry,
} from "@/lib/line";
import { buildBookingConfirmFlex, buildShopLocationFlex } from "@/lib/booking-line-card";
import {
  findCustomerForBooking,
  recalculateCustomerTier,
  adjustDepositCredit,
  getCustomer,
  getIntakeStatus,
  copyBookingDocsToCustomer,
} from "@/lib/customers-store";
import { getSiteConfig } from "@/lib/config-store";
import { adminBranchScope, branchFilter, otherBranchDenied, staffAllowedBranches } from "@/lib/branch-scope";
import { bookingBranchId, branchById, isMultiBranch, knownBranchId, roomBranchId } from "@/lib/branches";
import { getLineCredentials } from "@/lib/line-config";
import { cleanRoomSegments } from "@/lib/room-segments";
import { cardOn, cardsOff, CARD_FEATURE, featureLabel } from "@/lib/features";
import { autoMuted } from "@/lib/auto-messages";
import { stayForGroom } from "@/lib/booking-group";
import { bangkokToday } from "@/lib/bangkok-date";
import { cleanTransport, hasTransport, transportEmoji, transportLabel } from "@/lib/transport";
import { consentDates, consentTextFor, renderTemplate } from "@/lib/messages";
import { hasEarlierPaidVisit, returningReviewText, returningShowsButton } from "@/lib/review-returning";
import { listInvoices, getInvoice, updateInvoice, invoiceCatNames, findOpenInvoiceForBooking } from "@/lib/invoices-store";
import { getPaymentConfig } from "@/lib/payment-config";
import {
  buildDepositReminderCard,
  buildPrestayFlexData,
  inStayBathText,
  buildCheckinBodyText,
  buildCheckoutBodyText,
  buildGroomInfoBody,
  getBookingTimeUrl,
  getGroomInfoUrl,
  getConsentUrl,
  getPetDocsUrl,
  buildStayInfoBody,
  bookingScheduleText,
} from "@/lib/booking-reminders";

export const dynamic = "force-dynamic";

/** หา LINE User ID ปลายทางของนัด (จากตัวนัด หรือจับคู่ลูกค้าในระบบ) */
async function resolveRecipient(
  b: StoredBooking,
  lineUserId?: string
): Promise<string> {
  const direct = String(lineUserId || b.lineUserId || "").trim();
  if (direct) return direct;
  const matched = await findCustomerForBooking(b);
  return matched?.lineUserId || "";
}

const NO_LINE_ERROR =
  "ยังไม่มี LINE User ID — ให้ลูกค้าเปิดแอปจาก LINE หรือผูกในโปรไฟล์ลูกค้า";

/** id ของทุกตัวในบ้าน (ปฏิทินส่งมาใน body.ids) — ไม่ส่งมา = ตัวที่กดตัวเดียว */
function groupIdsOf(b: StoredBooking, ids: unknown): string[] {
  return Array.isArray(ids) && ids.length > 0 ? ids.map(String) : [b.id];
}

/** ล็อกอินหลังบ้านอยู่ไหม — route นี้ใช้ร่วมกันทั้งแอปลูกค้าและหลังบ้าน */
async function getAdminSession(req: NextRequest) {
  return verifySession(req.cookies.get(SESSION_COOKIE)?.value);
}

/**
 * บ้านเดียวกัน จองพร้อมกันหลายตัว (ปฏิทินส่ง ids ของทั้งกลุ่มมาใน body.ids) → คืน booking
 * จำลองที่ catName เป็นชื่อรวมทุกตัว ใช้แทน booking เดิมตอนสร้างการ์ด/ข้อความทุกชนิด
 * (ยืนยันนัด/เตรียมตัวเข้าพัก/เงื่อนไข/เลือกเวลา/ยอดคงเหลือ) กันการ์ดโชว์แค่ตัวที่กดจากแถวนั้น
 * ทั้งที่จองมาด้วยกันทั้งบ้าน — ไม่งั้นแต่ละตัวจะได้การ์ดแยก ส่งซ้ำเกินจำเป็น
 */
async function resolveGroupBooking(b: StoredBooking, ids: unknown): Promise<StoredBooking> {
  const list: string[] = Array.isArray(ids) && ids.length > 0 ? ids.map(String) : [b.id];
  if (list.length <= 1) return b;
  const group = (
    await Promise.all(list.map((x) => (x === b.id ? Promise.resolve(b) : getBooking(x))))
  ).filter((x): x is StoredBooking => !!x);
  if (group.length <= 1) return b;
  // อาบก่อนกลับมากับการเข้าพัก = แมวตัวเดิม ชื่อไม่ซ้ำ
  return { ...b, catName: [...new Set(group.map((x) => x.catName))].join(", ") };
}

export async function GET(req: NextRequest) {
  const claimed = req.nextUrl.searchParams.get("lineUserId") || undefined;
  const session = await getAdminSession(req);

  // หลังบ้าน: ใช้ค่าที่ส่งมาตามเดิม (พนักงานอาจดูนัดของลูกค้ารายใดรายหนึ่ง)
  // และต้องไม่หยิบคุกกี้ลูกค้าที่อาจค้างอยู่ในเบราว์เซอร์เดียวกันมาใช้
  // ดูนัดของลูกค้ารายใดรายหนึ่ง (การ์ดลูกค้า) = ทุกสาขาเสมอ · รายการรวมของหลังบ้าน = ตามสาขาที่เลือกดู
  if (session)
    return withTenant(session.tenantId, async () =>
      handleGet(claimed, false, claimed ? null : await adminBranchScope(req))
    );

  // แอปลูกค้า: ยึดตัวตนจากคุกกี้ที่ตรวจกับ LINE แล้ว ไม่ใช่ค่าที่ client ส่งมา
  // ไม่งั้นใครรู้ lineUserId ของคนอื่นก็ดึงนัดทั้งหมดของเขาได้
  return withResolvedTenant(req, async () => {
    // ห้ามตกไปใช้ lineUserId ใน query — LINE ID ของคนเดียวกันซ้ำกันได้ทุกร้านที่อยู่ provider เดียวกัน
    // พนักงานร้านหนึ่งเห็น LINE ID ลูกค้าในหลังบ้าน แล้วเอาไปดึงนัดของคนนั้นจากอีกร้านได้
    const customer = await requireCustomerSession(req);
    const lineUserId = customer?.lineUserId;
    if (!lineUserId) {
      return noCustomerSessionResponse();
    }
    return handleGet(lineUserId, true);
  });
}

async function handleGet(lineUserId?: string, customerApp = false, branchId: string | null = null) {
  const allCustomers = lineUserId ? [] : await listCustomers();
  // ร้านลบลูกค้าแล้ว = ตัดการเชื่อม: ยังไม่สมัครใหม่ไม่เห็นนัดเลย สมัครใหม่แล้วเห็นเฉพาะนัดหลังวันลบ
  let deletedAt: string | undefined;
  if (lineUserId && customerApp) {
    if (!(await findCustomerByLine(lineUserId))) return NextResponse.json({ bookings: [] });
    deletedAt = await lineDeletedAt(lineUserId);
  }
  const visible = (list: StoredBooking[]) =>
    deletedAt ? list.filter((b) => b.createdAt > deletedAt) : list;
  let rows = visible(await listBookings(lineUserId));
  if (branchId) rows = (await branchFilter(branchId)).bookings(rows);
  // ร้านหลายสาขา: แนบชื่อสาขาของแต่ละนัด (ลูกค้าเห็นใน "คิวของฉัน" · หลังบ้านเห็นตอนดูทุกสาขา)
  const branchCfg = await getSiteConfig();
  const branchNameOf = (b: StoredBooking) =>
    isMultiBranch(branchCfg) ? branchById(branchCfg, bookingBranchId(branchCfg, b))?.name : undefined;
  // ร้านเปิด "ข้อมูลสุขภาพจากหน้าสมัครบนนัด" → แนบชัก/แพ้ + จับคู่ชื่อน้องแบบไม่สนเว้นวรรค/คำว่าน้อง
  const healthOn = isFeatureOn(branchCfg, "petHealthTags");
  const bare = (n: string) => catNameKey(n).replace(/^น้อง/, "");
  const items = rows.map((b) => {
    const customer = allCustomers.find((c) => bookingMatchesCustomer(b, c));
    // ป้ายเตือนที่พนักงานต้องเห็นก่อนจับน้อง — โน้ตลับร้านอยู่ในนี้ด้วย
    // จึงแนบเฉพาะฝั่งหลังบ้าน (allCustomers ว่างเสมอเมื่อเป็นแอปลูกค้า)
    const cat =
      customer?.cats.find((c) => c.name === b.catName) ||
      (healthOn
        ? customer?.cats.find((c) => catNameKey(c.name) === catNameKey(b.catName || "")) ||
          (bare(b.catName || "") ? customer?.cats.find((c) => bare(c.name) === bare(b.catName || "")) : undefined)
        : undefined);
    return {
      ...toBooking(b),
      // เวลาที่ลงนัด — ใช้แยกอาบน้ำที่เพิ่มทีหลัง (หลังปิดบิลค่าห้องแล้ว) ออกเป็นบิลของตัวเอง
      createdAt: b.createdAt,
      lineUserId: b.lineUserId,
      service: b.service,
      room: b.room,
      checkin: b.checkin,
      checkout: b.checkout,
      notes: b.notes,
      consentAcceptedAt: b.consentAcceptedAt,
      consentSignature: b.consentSignature,
      vaccinePhotoUrl: b.vaccinePhotoUrl,
      fleaTickTreated: b.fleaTickTreated,
      careNote: b.careNote,
      arrivalTime: b.arrivalTime,
      pickupTime: b.pickupTime,
      groomHealthInfo: b.groomHealthInfo,
      autoOff: b.autoOff || [],
      groomProgram: b.groomProgram,
      transport: b.transport,
      roomUnit: b.roomUnit,
      depositAmount: b.depositAmount,
      depositSlipUrl: b.depositSlipUrl,
      depositStatus: b.depositStatus,
      roomSegments: b.roomSegments,
      // สาขาจริงของนัด (ห้องพักตามสาขาของห้อง) — ไม่ใช่ค่าดิบที่บันทึกไว้ ซึ่งนัดห้องพัก/นัดเก่าไม่มี
      branchId: isMultiBranch(branchCfg) ? bookingBranchId(branchCfg, b) : b.branchId,
      branchName: branchNameOf(b),
      customerId: customer?.id,
      catMedical: cat?.medical || undefined,
      catStaffNote: cat?.staffNote || undefined,
      catPrivateNote: cat?.staffPrivateNote || undefined,
      ...(healthOn ? { catSeizure: cat?.seizureHistory || undefined, catAllergy: cat?.allergy || undefined } : {}),
    };
  });
  if (lineUserId && customerApp) {
    const raw = visible(await listBookings(lineUserId));
    const todos = await customerTodos(raw, lineUserId);
    return NextResponse.json({ bookings: items.map((x) => ({ ...x, todo: todos.get(x.id) })) });
  }
  return NextResponse.json({ bookings: items });
}

/** เรื่องที่ลูกค้ายังต้องทำก่อนวันนัด — ใช้บนหน้า "คิวของฉัน" ให้ทำต่อได้เองโดยไม่ต้องหาการ์ด LINE */
export type BookingTodo = { info?: "stay" | "groom"; vaccine?: boolean; idcard?: boolean; consent?: boolean };

/**
 * ชุดเดียวกับที่การ์ดขอข้อมูลอัตโนมัติถาม (cron/reminders): ข้อมูลน้อง · สมุดวัคซีน (ทุกรอบ) ·
 * บัตรประชาชน (เข้าพัก ครั้งเดียว) · กฎ + กดยินยอม (ทุกนัด) — ข้ามเรื่องที่ร้านปิดไว้ (ทั้งร้าน/รายนัด)
 * อาบก่อนกลับระหว่างเข้าพักไม่มีรายการของตัวเอง (ไปกับฟอร์ม/ข้อตกลงของการเข้าพัก)
 */
async function customerTodos(list: StoredBooking[], lineUserId: string) {
  const out = new Map<string, BookingTodo>();
  const todoCfg = await getSiteConfig();
  const off = cardsOff(todoCfg);
  const groomVaccineOnce = todoCfg.automation?.groomVaccineOnce === true;
  const today = bangkokToday();
  for (const b of list) {
    if (b.status !== "pending" && b.status !== "confirmed") continue;
    if ((b.checkout || b.checkin || b.date || "").slice(0, 10) < today) continue;
    if (b.service !== "room" && stayForGroom(b, list)) continue;
    const muted = (t: string) => off.includes(t) || autoMuted(b, t);
    const st = await getIntakeStatus(lineUserId, String(b.catName));
    const room = b.service === "room";
    const todo: BookingTodo = {
      ...(room
        ? !st.stayInfo && !muted("stayInfo") && { info: "stay" as const }
        : !st.groomInfo && !muted("groomInfo") && { info: "groom" as const }),
      ...(!b.vaccinePhotoUrl && !(groomVaccineOnce && !room && st.vaccine) && !muted("vaccine") && { vaccine: true }),
      ...(room && !st.idCard && !muted("idcard") && { idcard: true }),
      ...(!b.consentAcceptedAt && !muted("consent") && { consent: true }),
    };
    if (Object.keys(todo).length) out.set(b.id, todo);
  }
  return out;
}

export async function POST(req: NextRequest) {
  // หลังบ้านเท่านั้น — ลูกค้าจองเองมีเส้นทางของตัวเองที่ /api/bookings/self (ตรวจสิทธิ์+ความว่างครบ)
  // route นี้อยู่ใน SHARED_API (middleware ปล่อยผ่าน) ถ้าไม่เช็คตรงนี้ ใครก็สร้างนัด/ลูกค้าปลอมได้
  const session = await getAdminSession(req);
  if (!session) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return withTenant(session.tenantId, () => handlePost(req));
}

const DUPLICATE_WINDOW_MS = 3 * 60 * 1000;

async function findRecentDuplicate(
  customerName: string,
  body: Record<string, unknown>
): Promise<StoredBooking | undefined> {
  const catName = typeof body.catName === "string" ? body.catName.trim() : "";
  if (!catName || (body.service !== "room" && body.service !== "groom")) return undefined;
  const date = String(body.date || body.checkin || "");
  const time = String(body.time || "");
  const checkout = String(body.checkout || "");
  const now = Date.now();
  try {
    const rows = await listBookingsByCustomerName(customerName);
    return rows.find(
      (b) =>
        b.status !== "cancelled" &&
        b.catName.trim() === catName &&
        b.service === body.service &&
        (b.date || "") === date &&
        (b.time || "") === time &&
        (b.checkout || "") === checkout &&
        now - new Date(b.createdAt).getTime() < DUPLICATE_WINDOW_MS
    );
  } catch {
    return undefined;
  }
}

async function handlePost(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const customer = await resolveCustomerForBooking({
    customerName: body.customerName,
    catName: body.catName,
    lineUserId: body.lineUserId,
    customerId: body.customerId,
    phone: body.phone,
    staffNote: body.notes,
  });
  if (!customer) {
    return NextResponse.json({ error: "cat_name_required" }, { status: 400 });
  }

  // กันนัดซ้ำจากการกดบันทึกย้ำ (เน็ตช้า กด 2-3 ที) — ถ้าเพิ่งสร้างนัดเดียวกันเป๊ะ
  // (ลูกค้า + น้อง + บริการ + วัน/เวลา) ไปไม่ถึง 3 นาที ให้คืนนัดเดิม ไม่สร้างใหม่
  const dupe = await findRecentDuplicate(customer.name, body);
  if (dupe) {
    return NextResponse.json({
      ok: true,
      duplicate: true,
      booking: toBooking(dupe),
      customerId: customer.id,
    });
  }

  const isRoom = body.service === "room";
  // บริการที่บ้านใช้ได้เฉพาะนัดอาบน้ำ/นวด
  const cleanedTransport = cleanTransport(body.transport);
  const transport = isRoom && cleanedTransport?.atHome ? undefined : cleanedTransport;
  // ร้านหลายสาขา: ห้องพักตามสาขาของห้อง · อาบน้ำ/นวดตามสาขาที่ส่งมา หรือสาขาที่หลังบ้านเลือกดูอยู่
  const branchConfig = await getSiteConfig();
  // พนักงานที่ถูกจำกัดสาขา ลงนัดอาบน้ำ/นวดได้เฉพาะสาขาของตัวเอง (ส่งสาขาอื่นมา = ใช้สาขาที่ดูอยู่แทน)
  const allowedBranches = isMultiBranch(branchConfig) ? await staffAllowedBranches(req, branchConfig) : null;
  const askedBranch = knownBranchId(branchConfig, body.branchId ? String(body.branchId) : undefined);
  const branchId = isMultiBranch(branchConfig)
    ? (isRoom ? roomBranchId(branchConfig, body.room) : undefined) ||
      (askedBranch && (!allowedBranches || allowedBranches.includes(askedBranch)) ? askedBranch : undefined) ||
      (await adminBranchScope(req)) ||
      undefined
    : undefined;
  const booking = await addBooking({
    branchId,
    customerName: customer.name,
    catName: body.catName,
    service: body.service,
    date: body.date || body.checkin || "",
    time: body.time,
    checkout: body.checkout,
    checkin: body.checkin,
    room: body.room,
    roomUnit: body.roomUnit ? Number(body.roomUnit) || undefined : undefined,
    // ย้ายห้องกลางทาง — ร้านจัดให้จากหลังบ้านเท่านั้น
    // ย้ายห้องกลางทาง (route นี้หลังบ้านเท่านั้น)
    roomSegments:
      body.service === "room"
        ? cleanRoomSegments(body.roomSegments, {
            room: body.room,
            roomUnit: body.roomUnit ? Number(body.roomUnit) || undefined : undefined,
            checkin: body.checkin,
            checkout: body.checkout,
          })
        : undefined,
    lineUserId: customer.lineUserId,
    notes: body.notes,
    groomProgram: body.groomProgram ? String(body.groomProgram) : undefined,
    transport,
    // เวลารับ/ส่งที่ร้านรู้แล้ว → ใส่ arrival/pickup ไว้เลย cron จะได้ไม่ถามลูกค้าซ้ำ
    arrivalTime: isRoom ? transport?.pickupTime : undefined,
    pickupTime: isRoom ? transport?.dropoffTime : undefined,
  });

  const massage = body.service !== "room" && isMassageProgram(
      groomProgram(String(body.groomProgram || ""), lookupGroomPrograms(await getSiteConfig()))
    );
  const serviceLabel =
    body.service === "room" ? (isDayCareStay(body) ? "Day Care" : "ห้องพัก") : massage ? "นวด" : "อาบน้ำ";
  const cal = await createCalendarEvent({
    summary: `${body.service === "room" ? "🏠" : massage ? "💆" : "🛁"}${transportEmoji(booking.transport)} ${body.catName} (${customer.name})`,
    description: `${serviceLabel} · ${body.notes || ""}${transportCalendarText(booking.transport)}`,
    start: body.date || body.checkin,
    end: body.checkout || body.date || body.checkin,
    time: body.time,
    allDay: body.service === "room" && !body.time,
    service: body.service === "room" ? "room" : "groom",
    eventId: booking.id,
  });

  // เวลามาส่ง/มารับที่ร้านกรอกตอนจองห้อง (ถ้ารู้) — ใช้จัดห้องต่อคิววันเดียวกัน ลูกค้าไม่ต้องเลือกซ้ำ
  const hhmm = (v: unknown) => (typeof v === "string" && /^\d{2}:\d{2}$/.test(v) ? v : undefined);
  const roomTimes =
    body.service === "room"
      ? { arrivalTime: hhmm(body.arrivalTime), pickupTime: hhmm(body.pickupTime) }
      : {};
  await updateBooking(booking.id, {
    calendarEventId: cal.eventId,
    ...(roomTimes.arrivalTime ? { arrivalTime: roomTimes.arrivalTime } : {}),
    ...(roomTimes.pickupTime ? { pickupTime: roomTimes.pickupTime } : {}),
  });

  const base = process.env.NEXT_PUBLIC_APP_URL || "";
  const icsUrl = `${base}/api/calendar/${booking.id}`;

  // ลูกค้าส่งสมุดวัคซีน / กดยอมรับข้อตกลงไว้ก่อนร้านลงนัด → ใส่ให้นัดนี้เลย ไม่ขึ้นว่ายังไม่ส่ง
  await copyCustomerDocsToBookings(customer.id).catch(() => 0);
  const withDocs = (await getBooking(booking.id)) || booking;
  const vaccineCount = splitVaccinePhotos(withDocs.vaccinePhotoUrl).length;

  sendTelegramLater(
    formatBookingTelegram("📌 จองใหม่", {
      ลูกค้า: customer.name,
      น้อง: body.catName,
      บริการ: serviceLabel,
      ...(hasTransport(booking.transport)
        ? booking.transport.atHome
          ? { "🏠 ที่บ้านลูกค้า": [transportLabel(booking.transport), booking.transport.address].filter(Boolean).join(" · ") }
          : { รับส่ง: transportLabel(booking.transport) }
        : {}),
      วันที่: `${body.date || body.checkin}${body.time ? ` ${body.time}` : ""}`,
      ...(vaccineCount ? { สมุดวัคซีน: `ลูกค้าแนบมาแล้ว ${vaccineCount} รูป 📸` } : {}),
      ...(withDocs.consentAcceptedAt ? { ข้อตกลง: "✅ ลูกค้ากดยอมรับไว้แล้ว" } : {}),
      ปฏิทิน: cal.googleUrl || icsUrl,
    }),
      { booking: booking }
  );

  return NextResponse.json({
    ok: true,
    booking: toBooking(booking),
    customerId: customer.id,
    calendar: { ...cal, icsUrl },
  });
}

export async function PATCH(req: NextRequest) {
  const session = await getAdminSession(req);
  if (session) return withTenant(session.tenantId, () => handlePatch(req, true));
  return withResolvedTenant(req, () => handlePatch(req, false));
}

async function handlePatch(req: NextRequest, admin: boolean) {
  const body = await req.json().catch(() => ({}));
  const { id, action, checkinTime } = body;
  // ลูกค้า (ไม่ได้ล็อกอินหลังบ้าน) ยืนยันตัวด้วยคุกกี้ที่ตรวจกับ LINE แล้วเท่านั้น ห้ามเชื่อ lineUserId ใน body
  const lineUserId: string | undefined = admin
    ? body.lineUserId
    : (await requireCustomerSession(req))?.lineUserId;
  // ดูตัวอย่างการ์ดก่อนส่งจริง — ทำทุกอย่างเหมือนส่งจริงเป๊ะ (ข้อมูล/เงื่อนไขเดียวกัน)
  // แค่ข้ามขั้นตอน push เข้า LINE + การเขียนข้อมูลที่มีผลจริง (เช่น ผูกมัดจำ) เท่านั้น
  const preview = body.preview === true;
  const b = await getBooking(id);
  if (!b) return NextResponse.json({ error: "not found" }, { status: 404 });

  // พนักงานที่ถูกจำกัดสาขา แตะนัดของสาขาอื่นไม่ได้ (ดูตัวอย่างการ์ดก็ไม่ได้ เพราะเห็นข้อมูลลูกค้า)
  if (admin) {
    const denied = await otherBranchDenied(req, (cfg) => bookingBranchId(cfg, b));
    if (denied) return NextResponse.json({ error: "branch_forbidden", message: denied }, { status: 403 });
  }

  // ลูกค้าใน LINE ทำได้อย่างเดียวคือกดยืนยันนัด "ของตัวเอง"
  // การกระทำอื่นทั้งหมด (ยกเลิก แก้ไข ส่งการ์ด เรียกเก็บเงิน) ต้องล็อกอินหลังบ้าน
  if (!admin) {
    const ownsBooking = !!lineUserId && b.lineUserId === lineUserId;
    if ((action !== "confirm" && action !== "confirm_group") || !ownsBooking) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
    // นัดที่ลูกค้าจองเอง — ร้านเท่านั้นที่ยืนยันได้ ต้องกันที่ API ด้วย ไม่ใช่แค่ซ่อนปุ่ม
    // (ไม่งั้นยังจองเอง-ยืนยันเองได้ผ่านการ์ด LINE เก่าหรือยิง API ตรง)
    if (b.selfBooked) {
      return NextResponse.json(
        { error: "waiting_shop_confirm", message: "รอร้านยืนยันคิวนะคะ" },
        { status: 403 }
      );
    }
  }

  // ร้านปิดการ์ดเรื่องนี้ในตั้งค่า › เปิด/ปิดฟีเจอร์ — กันที่ API ด้วย ไม่ใช่แค่ซ่อนปุ่ม
  const singlePart = singleCardPart(action, body.kind, b);
  if (singlePart && !cardOn(await getSiteConfig(), singlePart)) {
    return NextResponse.json(
      { error: `ร้านปิด "${featureLabel(CARD_FEATURE[singlePart])}" ไว้ในตั้งค่า › เปิด/ปิดฟีเจอร์` },
      { status: 403 }
    );
  }

  let notifyError: string | undefined;
  if (action === "confirm") {
    // เวลาที่เลือกตอนกดยืนยัน = เวลามาส่งน้อง (ที่เดียวกับหน้าเลือกเวลา/หลังบ้าน/แจ้งเตือน)
    await updateBooking(id, {
      status: "confirmed",
      ...(checkinTime ? { checkinTime, arrivalTime: checkinTime } : {}),
    });

    // ร้านกดยืนยันคิว: ไม่ส่งอะไรหาลูกค้า — วัน/เวลานัดอยู่ในการ์ดเตือนนัดล่วงหน้าใบเดียวอยู่แล้ว
    // (เจ้าของร้านไม่อยากให้ลูกค้าได้หลายข้อความ ให้รวมไปทีเดียว)

    if (b.calendarEventId) {
      await updateCalendarEventConfirmed(b.calendarEventId, {
        summary: `${b.service === "room" ? "🏠" : "🛁"} ${b.catName} (${b.customerName})`,
        description: `${b.service === "room" ? "ห้องพัก" : "อาบน้ำ"} · ${b.notes || ""}`,
        start: b.date || b.checkin || "",
        end: b.checkout || b.date || b.checkin || "",
        time: b.time,
        allDay: b.service === "room" && !b.time,
        service: b.service === "room" ? "room" : "groom",
        checkinTime,
      });
    }
    // ลูกค้ายืนยัน (กรอกข้อมูล) ไม่ส่งข้อความอะไรเลย (เจ้าของร้าน 2026-10-27) · แจ้งร้านเฉพาะตอนร้านกดยืนยันเอง
    if (admin) sendTelegramLater(
      formatBookingTelegram("✅ ร้านยืนยันนัดแล้ว", {
        ลูกค้า: String(b.customerName),
        น้อง: String(b.catName),
        วันที่: String(b.date || b.checkin),
      }),
      { booking: b }
    );
    const matched = await findCustomerForBooking(b);
    if (matched) await recalculateCustomerTier(matched.id);
    const updated = await getBooking(id);
    return NextResponse.json({ ok: true, booking: toBooking(updated!), notifyError });
  }

  // บ้านเดียวกัน จองพร้อมกันหลายตัว → ยืนยันทีเดียวทั้งกลุ่ม แจ้งร้านเป็นข้อความเดียว
  // (เมื่อก่อนลูกค้ากดยืนยันทีละตัว แต่ละตัวยิง Telegram แยก 3-4 ข้อความรัวๆ)
  if (action === "confirm_group") {
    const ids: string[] =
      Array.isArray(body.ids) && body.ids.length > 0 ? body.ids.map(String) : [id];
    const confirmed: (typeof b)[] = [];
    for (const bid of ids) {
      const bk = bid === id ? b : await getBooking(bid);
      if (!bk) continue;
      // ยืนยันได้เฉพาะนัดของตัวเอง แม้จะมาในกลุ่มเดียวกัน — กันแอบยัด id ของคนอื่นปนมา
      if (!admin && !(!!lineUserId && bk.lineUserId === lineUserId)) continue;
      // นัดที่ลูกค้าจองเอง ร้านเท่านั้นที่ยืนยันได้ — กันพ่วงมาในกลุ่มของทั้งบ้าน
      if (!admin && bk.selfBooked && bk.status !== "confirmed") continue;
      await updateBooking(bk.id, {
        status: "confirmed",
        // เวลามาส่งน้องเป็นของการเข้าพัก — อาบน้ำก่อนกลับที่ยืนยันมาพร้อมกันไม่ต้องได้เวลานี้
        ...(checkinTime && bk.service !== "groom" ? { checkinTime, arrivalTime: checkinTime } : {}),
      });
      if (bk.calendarEventId) {
        await updateCalendarEventConfirmed(bk.calendarEventId, {
          summary: `${bk.service === "room" ? "🏠" : "🛁"} ${bk.catName} (${bk.customerName})`,
          description: `${bk.service === "room" ? "ห้องพัก" : "อาบน้ำ"} · ${bk.notes || ""}`,
          start: bk.date || bk.checkin || "",
          end: bk.checkout || bk.date || bk.checkin || "",
          time: bk.time,
          allDay: bk.service === "room" && !bk.time,
          service: bk.service === "room" ? "room" : "groom",
          checkinTime,
        });
      }
      confirmed.push(bk);
    }
    if (confirmed.length === 0) {
      return NextResponse.json({ error: "not found" }, { status: 404 });
    }
    const first = confirmed[0]!;
    if (admin) sendTelegramLater(
      formatBookingTelegram("✅ ร้านยืนยันนัดแล้ว", {
        ลูกค้า: String(first.customerName),
        น้อง: [...new Set(confirmed.map((x) => x!.catName))].join(", "),
        วันที่: String(first.date || first.checkin),
      }),
      { booking: first }
    );
    const matched = await findCustomerForBooking(first);
    if (matched) await recalculateCustomerTier(matched.id);
    return NextResponse.json({ ok: true, count: confirmed.length });
  }

  // การ์ดยืนยันคิว — ส่งหลังร้านลงนัดให้ลูกค้า (ติ๊กส่งตอนบันทึกจอง หรือกดส่งซ้ำจากปุ่มส่ง LINE)
  // บ้านเดียวกันจองหลายตัว = การ์ดเดียวรวมชื่อทุกตัว · เข้าพัก + อาบน้ำก่อนกลับ = บอกวันอาบในการ์ดเดียวกัน
  if (action === "send_booked") {
    const cfg = await getSiteConfig();
    // ของใหม่ปิดไว้เป็นค่าเริ่มต้น — ร้านเปิดเองที่ ตั้งค่า › อัตโนมัติ
    if (cfg.automation?.bookedCard !== true) {
      return NextResponse.json(
        { error: "ร้านยังไม่ได้เปิด \"การ์ด LINE ยืนยันคิว\" ในตั้งค่า › อัตโนมัติ" },
        { status: 403 }
      );
    }
    const to = await resolveRecipient(b, lineUserId);
    if (!to && !preview) return NextResponse.json({ error: NO_LINE_ERROR }, { status: 400 });
    try {
      const ids = groupIdsOf(b, body.ids);
      const group = (
        await Promise.all(ids.map((x) => (x === b.id ? Promise.resolve(b) : getBooking(x))))
      ).filter((x): x is StoredBooking => !!x);
      // การ์ดยึดนัดเข้าพักเป็นหลัก (อาบน้ำก่อนกลับอยู่ในแถวแยก) — จองอาบน้ำอย่างเดียว = นัดอาบน้ำ
      const stays = group.filter((x) => x.service === "room");
      const main = stays.length > 0 ? stays : group;
      const head = main.find((x) => x.id === b.id) || main[0] || b;
      const catLabel = [...new Set(main.map((x) => x.catName))].join(", ") || head.catName;
      const bathText =
        stays.length > 0
          ? inStayBathText(
              stays.map((x) => x.id),
              await listBookings(),
              cfg
            ) || undefined
          : undefined;
      const flex = await buildBookingConfirmFlex(
        {
          id: head.id,
          catName: String(catLabel),
          customerName: String(head.customerName),
          service: String(head.service),
          date: head.date,
          time: head.time,
          checkin: head.checkin,
          checkout: head.checkout,
          room: head.room,
          roomSegments: head.roomSegments,
          notes: head.notes,
          groomProgram: head.groomProgram,
          transport: head.transport,
          branchId: head.branchId,
          bathText,
        },
        main,
        "booked"
      );
      if (preview) return NextResponse.json({ ok: true, preview: [flex] });
      await pushLineMessage(to, [flex]);
      return NextResponse.json({ ok: true });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return NextResponse.json({ error: message }, { status: 500 });
    }
  }

  // แผนที่ร้านอย่างเดียว — ลูกค้าถามทางบ่อย ไม่ต้องส่งการ์ดนัดทั้งใบ
  if (action === "send_location") {
    let to = String(lineUserId || b.lineUserId || "").trim();
    if (!to) to = (await findCustomerForBooking(b))?.lineUserId || "";
    if (!to) {
      return NextResponse.json(
        { error: "ยังไม่มี LINE User ID — ให้ลูกค้าเปิดแอปจาก LINE หรือผูกในโปรไฟล์ลูกค้า" },
        { status: 400 }
      );
    }
    const flex = await buildShopLocationFlex(b);
    if (!flex) {
      return NextResponse.json({ error: "ยังไม่ได้ใส่ลิงก์ Google Maps ของร้าน — ใส่ที่ ตั้งค่า › ร้าน" }, { status: 400 });
    }
    if (preview) return NextResponse.json({ ok: true, preview: [flex] });
    await pushLineMessage(to, [flex]);
    return NextResponse.json({ ok: true });
  }

  if (action === "send_reminder") {
    let to = String(lineUserId || b.lineUserId || "").trim();
    if (!to) {
      const matched = await findCustomerForBooking(b);
      to = matched?.lineUserId || "";
    }
    if (!to) {
      return NextResponse.json(
        { error: "ยังไม่มี LINE User ID — ให้ลูกค้าเปิดแอปจาก LINE หรือผูกในโปรไฟล์ลูกค้า" },
        { status: 400 }
      );
    }

    try {
      // บ้านเดียวกัน จองพร้อมกันหลายตัว (ปฏิทินส่ง ids ของทั้งกลุ่มมา) → รวมชื่อแมว
      // ทุกตัวในการ์ดเดียว ไม่งั้นการ์ดจะโชว์แค่ตัวที่กดจากแถวนั้น ทั้งที่จองมาด้วยกัน
      const ids: string[] =
        Array.isArray(body.ids) && body.ids.length > 0 ? body.ids.map(String) : [id];
      const group = (
        await Promise.all(ids.map((x) => (x === id ? Promise.resolve(b) : getBooking(x))))
      ).filter((x): x is StoredBooking => !!x);
      const catLabel = group.length > 1 ? group.map((x) => x.catName).join(", ") : b.catName;

      const flex = await buildBookingConfirmFlex({
        id,
        catName: String(catLabel),
        customerName: String(b.customerName),
        service: String(b.service),
        date: b.date,
        time: b.time,
        checkin: b.checkin,
        checkout: b.checkout,
        room: b.room,
        roomSegments: b.roomSegments,
        notes: b.notes,
        groomProgram: b.groomProgram,
        transport: b.transport,
        branchId: b.branchId,
      }, group);

      if (preview) return NextResponse.json({ ok: true, preview: [flex] });
      await pushLineMessage(to, [flex]);
      return NextResponse.json({ ok: true });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return NextResponse.json({ error: message }, { status: 500 });
    }
  }

type InfoKind = "stay" | "groom";
function defaultInfoKind(b: StoredBooking): InfoKind {
  return b.service === "room" ? "stay" : "groom";
}
/** ร้านเลือกเองได้ว่าจะถามแบบไหน (ทุกนัดส่งได้ทั้งสองแบบ) — ไม่ส่งมา = ตามบริการของนัด */
// function (ไม่ใช่ const) — singleCardPart ถูกเรียกก่อนบรรทัดนี้ ถ้าเป็น const จะ error "before initialization"
function pickInfoKind(raw: unknown, b: StoredBooking): InfoKind {
  return raw === "stay" || raw === "groom" ? raw : defaultInfoKind(b);
}
/** ปุ่มส่งการ์ดเดี่ยว → หัวข้อการ์ด (ใช้เช็คสวิตช์ฟีเจอร์) · null = ไม่ใช่การ์ดที่ปิดได้ */
function singleCardPart(action: unknown, kind: unknown, b: StoredBooking): string | null {
  switch (action) {
    case "send_groom_info":
    case "send_groom_info_group":
      return pickInfoKind(kind, b) === "stay" ? "stayInfo" : "groomInfo";
    case "send_vaccine_request":
      return "vaccine";
    case "send_idcard_request":
      return "idcard";
    case "send_consent":
      return "consent";
    case "send_prestay":
      return "prestay";
    case "send_checkin_reminder":
      return "checkin";
    case "send_checkout_reminder":
      return "checkout";
    default:
      return null;
  }
}
/**
 * เคยกรอกฟอร์มแบบนี้ไว้แล้วหรือยัง (ผูกกับตัวน้อง ข้ามนัดก็ยังจำได้)
 * ข้อ "ถามใหม่ทุกนัด" (โรคติดต่อ/เชื้อรา) ตอบไว้เกินสัปดาห์ = ขออีกรอบ — ฟอร์มโชว์แค่ข้อนั้น
 */
const infoAlreadyFilled = async (to: string, catName: string, kind: InfoKind) => {
  const st = await getIntakeStatus(to, catName);
  return kind === "stay" ? st.stayInfo : st.groomInfo;
};

/** นัดเข้าพักใช้การ์ดขอประวัติใบเดียวกัน — เปลี่ยนหัวการ์ด/วันที่ให้ตรงบริการ (หัวที่ร้านตั้งเองเป็นของการ์ดก่อนอาบน้ำ — นัดเข้าพักใช้หัวเข้าพักเสมอ) */
function groomInfoCardFor(
  b: StoredBooking,
  cfg: Awaited<ReturnType<typeof getSiteConfig>>,
  kind: InfoKind = defaultInfoKind(b)
) {
  const style = cfg.cards?.groomInfo;
  if (kind === "groom") {
    return {
      body: buildGroomInfoBody,
      style,
      dateText: b.date
        ? `${style?.texts?.datePrefix || "📅 นัดอาบน้ำ:"} ${b.date}${b.time ? ` ${b.time}` : ""}`
        : undefined,
    };
  }
  return {
    body: buildStayInfoBody,
    style: { ...style, texts: { ...style?.texts, header: "🐾 ข้อมูลน้องก่อนเข้าพัก" } },
    dateText: bookingScheduleText(b),
  };
}

  // ── การ์ดสอบถามประวัติน้องก่อนอาบน้ำ (กดเอง) ──
  if (action === "send_groom_info") {
    const to = await resolveRecipient(b, lineUserId);
    if (!to) {
      return NextResponse.json({ error: NO_LINE_ERROR }, { status: 400 });
    }
    // เคยกรอกประวัติแล้ว → ไม่ขอซ้ำเด็ดขาด (ประวัติผูกกับตัวแมว ข้ามนัดก็ยังจำได้)
    const kind = pickInfoKind(body.kind, b);
    if (await infoAlreadyFilled(to, String(b.catName), kind)) {
      return NextResponse.json(
        { error: `${b.catName} เคยกรอกประวัติแล้ว ไม่ขอซ้ำค่ะ` },
        { status: 400 }
      );
    }
    const cfg = await getSiteConfig();
    const url = await getGroomInfoUrl(b.id, kind);
    const card = groomInfoCardFor(b, cfg, kind);
    const flex = buildGroomInfoFlex({
      catName: String(b.catName),
      petEmoji: petWords(cfg).emoji,
      dateText: card.dateText,
      body: card.body(b, cfg),
      url: url || undefined,
      label: cfg.cards?.groomInfo?.texts?.button || "🩺 แจ้งประวัติน้อง",
    }, card.style);
    try {
      if (preview) return NextResponse.json({ ok: true, preview: [flex] });
      await pushLineMessage(to, [flex]);
      return NextResponse.json({ ok: true });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return NextResponse.json({ error: message }, { status: 500 });
    }
  }

  // ── การ์ดสอบถามประวัติน้องก่อนอาบน้ำ แบบรวมทั้งบ้าน (หลายตัวพร้อมกัน) — ส่งการ์ดเดียว ลิงก์เดียว กรอกครบทุกตัวในหน้าเดียว ──
  if (action === "send_groom_info_group") {
    const ids: string[] = Array.isArray(body.ids) && body.ids.length > 0 ? body.ids : [id];
    const to = await resolveRecipient(b, lineUserId);
    if (!to) {
      return NextResponse.json({ error: NO_LINE_ERROR }, { status: 400 });
    }
    const found = (
      await Promise.all(ids.map((x: string) => getBooking(x)))
    ).filter((x): x is StoredBooking => !!x);
    if (found.length === 0) {
      return NextResponse.json({ error: "not found" }, { status: 404 });
    }
    // ตัวที่เคยกรอกประวัติแล้ว → ตัดออก ไม่ขอซ้ำเด็ดขาด
    const kind = pickInfoKind(body.kind, b);
    const bookings: StoredBooking[] = [];
    for (const x of found) {
      if (!(await infoAlreadyFilled(to, String(x.catName), kind))) bookings.push(x);
    }
    if (bookings.length === 0) {
      return NextResponse.json(
        { error: "ทุกตัวเคยกรอกประวัติแล้ว ไม่ขอซ้ำค่ะ" },
        { status: 400 }
      );
    }
    const cfg = await getSiteConfig();
    const url = await getGroomInfoUrl(bookings.map((x) => x.id), kind);
    const catNames = bookings.map((x) => x.catName).join(", ");
    const card = groomInfoCardFor(b, cfg, kind);
    const flex = buildGroomInfoFlex({
      catName: catNames,
      petEmoji: petWords(cfg).emoji,
      dateText: card.dateText,
      body: card.body(
        { catName: bookings.length > 1 ? `น้องๆ ${bookings.length} ตัว` : catNames },
        cfg
      ),
      url: url || undefined,
      label:
        bookings.length > 1
          ? `${cfg.cards?.groomInfo?.texts?.button || "🩺 แจ้งประวัติน้อง"} (${bookings.length} ตัว)`
          : cfg.cards?.groomInfo?.texts?.button || "🩺 แจ้งประวัติน้อง",
    }, card.style);
    try {
      if (preview) return NextResponse.json({ ok: true, preview: [flex] });
      await pushLineMessage(to, [flex]);
      return NextResponse.json({ ok: true });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return NextResponse.json({ error: message }, { status: 500 });
    }
  }

  // ── การ์ดขอสมุดวัคซีน / ขอบัตรประชาชน (กดเองจากการ์ดนัด) — ปุ่มเปิดหน้าแนบรูปของนัดนี้ ──
  if (action === "send_vaccine_request" || action === "send_idcard_request") {
    const to = await resolveRecipient(b, lineUserId);
    if (!to) {
      return NextResponse.json({ error: NO_LINE_ERROR }, { status: 400 });
    }
    const kind = action === "send_vaccine_request" ? "vaccine" : "idcard";
    // จองทั้งบ้าน — ลิงก์เดียวแนบสมุดวัคซีนได้ครบทุกตัว (บัตรประชาชนผูกกับเจ้าของ ใช้นัดเดียวพอ)
    const groupIds: string[] =
      kind === "vaccine" && Array.isArray(body.ids) && body.ids.length > 0 ? body.ids.map(String) : [b.id];
    const url = await getPetDocsUrl(groupIds, kind);
    if (!url) {
      return NextResponse.json(
        { error: "ยังไม่ได้ตั้ง LIFF ID — ไป Admin → ติดตั้ง เพื่อตั้งค่าก่อน" },
        { status: 400 }
      );
    }
    const cfg = await getSiteConfig();
    const gb = await resolveGroupBooking(b, body.ids);
    const flex = buildDocRequestFlex({
      kind,
      businessName: cfg.business.name,
      catName: String(gb.catName),
      petEmoji: petWords(cfg).emoji,
      dateText: bookingScheduleText(gb),
      url,
    }, cfg.cards?.docRequest);
    try {
      if (preview) return NextResponse.json({ ok: true, preview: [flex] });
      await pushLineMessage(to, [flex]);
      return NextResponse.json({ ok: true });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return NextResponse.json({ error: message }, { status: 500 });
    }
  }

  // ── พนักงานแนบ / ลบรูปสมุดวัคซีนของน้องเองในหลังบ้าน (เฉพาะหลังบ้าน — ลูกค้าโดนกันไว้ด้านบนแล้ว) ──
  if (action === "add_vaccine_photos") {
    const photos: string[] = Array.isArray(body.photos)
      ? body.photos.map((v: unknown) => String(v || ""))
      : [];
    const res = await addBookingVaccinePhotos(b.id, photos);
    if (!res.ok) {
      return NextResponse.json(
        { error: res.error === "no_photo" ? "ไม่พบรูปที่แนบ" : "บันทึกไม่สำเร็จ" },
        { status: res.error === "no_photo" ? 400 : 500 }
      );
    }
    // เก็บที่ตัวน้องด้วย — หน้าข้อมูลลูกค้าขึ้น "ได้รับแล้ว" และรอบหน้าไม่ขอซ้ำ
    await copyBookingDocsToCustomer(b, { newPhotos: res.addedUrls });
    return NextResponse.json({ ok: true, vaccinePhotoUrl: res.urls.join("\n") });
  }
  if (action === "remove_vaccine_photo") {
    const target = String(body.url || "");
    const urls = splitVaccinePhotos(b.vaccinePhotoUrl).filter((u) => u !== target);
    const res = await setBookingVaccinePhotos(b.id, urls);
    if (!res.ok) return NextResponse.json({ error: "บันทึกไม่สำเร็จ" }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  // ── การ์ดให้ลูกค้าเลือกเวลาส่ง/รับน้อง (กดเอง) ──
  if (action === "send_checkin_reminder" || action === "send_checkout_reminder") {
    const to = await resolveRecipient(b, lineUserId);
    if (!to) {
      return NextResponse.json({ error: NO_LINE_ERROR }, { status: 400 });
    }
    const cfg = await getSiteConfig();
    // บ้านเดียวกัน จองพร้อมกันหลายตัว — ใช้ booking จำลองที่มีชื่อรวมทุกตัวแทน b เดิม
    const gb = await resolveGroupBooking(b, body.ids);
    const type = action === "send_checkin_reminder" ? "checkin" : "checkout";
    const url = await getBookingTimeUrl(b.id, type);
    const flex =
      type === "checkin"
        ? buildTimePickerFlex({
            title: "🕒 เลือกเวลาเข้าพัก",
            body: buildCheckinBodyText(gb, cfg),
            url: url || undefined,
            label: "🕒 เลือกเวลาส่งน้อง",
          }, cfg.cards?.timePicker)
        : buildTimePickerFlex({
            title: "🕒 เลือกเวลารับน้อง",
            body: buildCheckoutBodyText(gb, cfg),
            url: url || undefined,
            label: "🕒 เลือกเวลารับน้อง",
          }, cfg.cards?.timePicker);
    try {
      if (preview) return NextResponse.json({ ok: true, preview: [flex] });
      await pushLineMessage(to, [flex]);
      return NextResponse.json({ ok: true });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return NextResponse.json({ error: message }, { status: 500 });
    }
  }

  // ── 📦 ส่งชุดการ์ดที่เลือกเอง — หลายการ์ดใน push เดียว (LINE นับเป็น 1 ข้อความ) ──
  // parts: reminder | prestay | consent | groomInfo | checkin | checkout
  //        | vaccine | idcard | deposit(+depositAmount) | depositThanks | summary | payment
  //        | receipt (เฉพาะบิลที่จ่ายแล้ว) | review
  // ── 📋 การ์ดรวมขอข้อมูล — ใบเดียวหลายปุ่ม เฉพาะเรื่องที่บ้านนี้ยังขาด (ประวัติ/สมุดวัคซีน/บัตร/กฎ + มัดจำถ้าใส่ยอดมา) ──
  // ใช้ทางเดียวกับชุดการ์ด แค่เลือกหัวข้อให้เองตามบริการ แล้วบังคับรวมเป็นใบเดียวแม้เหลือเรื่องเดียว
  const intakeAlways = action === "send_intake";
  /**
   * เรื่องที่ร้านเลือกให้แยกเป็นการ์ดของตัวเอง (ที่เหลือรวมเป็นการ์ดใบเดียวปุ่มเดียว) —
   * separateParts = รายชื่อเรื่อง · separate: true = แยกทุกเรื่อง
   */
  const separateKinds = new Set<string>(
    !intakeAlways
      ? []
      : body.separate === true
        ? ["stayInfo", "info", "vaccine", "idcard", "time", "consent", "deposit"]
        : (Array.isArray(body.separateParts) ? body.separateParts : [])
            .map(String)
            .map((x: string) => (x === "groomInfo" ? "info" : x === "checkin" ? "time" : x))
  );
  if (intakeAlways) {
    const room = b.service === "room";
    const hasDeposit = Number(body.depositAmount) > 0;
    // ร้านติ๊กเลือกเองว่าจะขออะไรบ้าง · ไม่ส่งมา = ทุกเรื่องตามบริการ (ระบบยังข้ามเรื่องที่ส่งแล้วให้)
    // checkin = เลือกเวลาส่งน้อง — ขั้นหนึ่งในปุ่มเดียวกัน (ก่อนกดยินยอม)
    const allowed = new Set(["stayInfo", "groomInfo", "vaccine", "idcard", "checkin", "consent"]);
    const raw: string[] = Array.isArray(body.parts) ? body.parts.map(String) : [];
    const picked: string[] | null = Array.isArray(body.parts) ? raw.filter((x) => allowed.has(x)) : null;
    // นัดอาบน้ำ: ประวัติ + เฉพาะการ์ดที่ร้านตั้งให้ขอในนัดอาบน้ำ (ตั้งค่า › ขอข้อมูลตามบริการ)
    const groomCfg = room ? null : await getSiteConfig();
    body.parts = [
      ...(picked ??
        (room
          ? ["stayInfo", "vaccine", "idcard", "checkin", "consent"]
          : ["groomInfo", ...GROOM_EXTRA_CARDS.map((c) => c.key).filter((k) => groomUsesCard(groomCfg, k))])),
      ...(hasDeposit ? ["deposit"] : []),
      // แจ้งยอดชำระค่าบริการ (บิล) — การ์ดแยกของตัวเอง ส่งไปพร้อมกันในข้อความเดียว
      ...(raw.includes("payment") ? ["payment"] : []),
    ];
  }
  if (action === "send_bundle" || intakeAlways) {
    const to = await resolveRecipient(b, lineUserId);
    if (!to) {
      return NextResponse.json({ error: NO_LINE_ERROR }, { status: 400 });
    }
    // เรื่องขอข้อมูลหลายเรื่องรวมเป็นการ์ดใบเดียว จึงเลือกได้เกิน 5 หัวข้อ — นับ 5 ใบที่ตัวการ์ดจริงตอนท้าย
    const cfg = await getSiteConfig();
    // ตัดการ์ดที่ร้านปิดในตั้งค่า › เปิด/ปิดฟีเจอร์ออก (การ์ดรวมขอข้อมูลก็ขอเฉพาะเรื่องที่เปิดอยู่)
    const parts: string[] = (Array.isArray(body.parts) ? body.parts : [])
      .map(String)
      .filter((p: string) => cardOn(cfg, p))
      .slice(0, 20);
    if (parts.length === 0) {
      return NextResponse.json(
        { error: intakeAlways ? "ร้านปิดการ์ดขอข้อมูลทุกเรื่องไว้ในตั้งค่า › เปิด/ปิดฟีเจอร์" : "เลือกอย่างน้อย 1 การ์ด" },
        { status: 400 }
      );
    }
    const messages: object[] = [];
    /** การ์ดที่ระบบข้ามให้ พร้อมเหตุผล — ส่งกลับไปบอกพนักงานที่หน้าจอ */
    const skipped: string[] = [];
    // บ้านเดียวกัน จองพร้อมกันหลายตัว (ปฏิทินส่ง ids ของทั้งกลุ่มมา) — ใช้ booking จำลอง
    // ที่มีชื่อรวมทุกตัว แทน b เดิม ทุกการ์ดในชุดจะได้มีชื่อครบทุกตัวเหมือนกันหมด
    const gb = await resolveGroupBooking(b, body.ids);
    const householdIds: string[] =
      Array.isArray(body.ids) && body.ids.length > 0 ? body.ids.map(String) : [b.id];
    const household = (
      await Promise.all(householdIds.map((x) => (x === b.id ? Promise.resolve(b) : getBooking(x))))
    ).filter((x): x is StoredBooking => !!x);
    /** เรื่องขอข้อมูล (ประวัติ/สมุดวัคซีน/บัตร/กฎ/มัดจำ) — ตั้งแต่ 2 เรื่องรวมเป็นการ์ดใบเดียว แทรกตรงเรื่องแรก */
    const intake: IntakeEntry[] = [];
    let intakeAt = -1;
    const addIntake = (e: IntakeEntry) => {
      if (intakeAt < 0) intakeAt = messages.length;
      intake.push(e);
    };
    // เปิดจากหน้าบิล ส่ง invoiceId มาด้วย — บิลที่ไม่ได้ผูก bookingId (ออกบิลเอง แล้วหน้าบิลจับคู่นัดจากชื่อลูกค้า+น้อง)
    // หาด้วย bookingId ไม่เจอ ใบเสร็จ/ขอรีวิว/สรุปบิลเลยไม่ออกสักใบ → ใช้บิลที่ส่งมาก่อน ไม่งั้นค่อยหาจากนัดทั้งบ้าน
    const pinnedInv = body.invoiceId ? await getInvoice(String(body.invoiceId)) : null;
    const invoiceFor = async (prefer: "paid" | "open") => {
      if (pinnedInv) return pinnedInv;
      const all = await listInvoices();
      const ids = new Set([b.id, ...household.map((x) => x.id)]);
      const mine = all.filter((i) => !!i.bookingId && ids.has(i.bookingId));
      const direct = mine.filter((i) => i.bookingId === b.id);
      const want = (i: (typeof all)[number]) => (prefer === "paid" ? i.status === "paid" : i.status !== "paid");
      return direct.find(want) || mine.find(want) || direct[0] || mine[0];
    };

    // เลือกทั้งแจ้งเตือนนัด + เลือกเวลาเช็คอิน → ปุ่มเลือกเวลาอยู่ในการ์ดแจ้งเตือนนัดใบเดียว ไม่แยกการ์ด
    const reminderTimeUrl =
      parts.includes("reminder") && parts.includes("checkin") && !b.arrivalTime
        ? await getBookingTimeUrl(b.id, "checkin")
        : "";
    // ร้านเปิด "รวมสรุปการจองไว้ในการ์ดแจ้งยอด" (ปรับแต่งการ์ด LINE › สรุปยอด · ค่าเริ่มต้นปิด) แล้วติ๊กทั้ง
    // "สรุปการจอง" + "แจ้งเก็บเงิน" → ส่งการ์ดแจ้งยอดใบเดียวที่ไล่รายการครบ ไม่ต้องมีสรุปการจองซ้ำ
    const billShow = cfg.cards?.billSummary?.show || {};
    const mergeSummaryIntoPayment =
      parts.includes("summary") &&
      parts.includes("payment") &&
      billShow.payItems !== false &&
      billShow.mergeSummary === true;
    for (const part of parts) {
      if (part === "checkin" && reminderTimeUrl) continue;
      if (part === "summary" && mergeSummaryIntoPayment) continue;
      if (part === "reminder") {
        messages.push(
          await buildBookingConfirmFlex({
            id,
            catName: String(gb.catName),
            customerName: String(b.customerName),
            service: String(b.service),
            date: b.date,
            time: b.time,
            checkin: b.checkin,
            checkout: b.checkout,
            room: b.room,
            roomSegments: b.roomSegments,
            notes: b.notes,
            groomProgram: b.groomProgram,
            transport: b.transport,
            timeUrl: reminderTimeUrl || undefined,
            branchId: b.branchId,
          }, household)
        );
      } else if (part === "consent") {
        // กดยอมรับนัดนี้ครบทุกตัวแล้ว → ไม่ขอซ้ำ (ทุกนัดใหม่ยังต้องกดใหม่)
        if (household.every((x) => x.consentAcceptedAt)) {
          skipped.push("กดยอมรับกฎของนัดนี้แล้ว ไม่ขอซ้ำ");
          continue;
        }
        const url = await getConsentUrl(b.id);
        if (url) {
          addIntake({
            kind: "consent",
            url,
            ids: [b.id],
            card: buildConsentFlex({
              businessName: cfg.business.name,
              ...consentTextFor(cfg.messages, b.service, "th", {
                ...massageMix(household, lookupGroomPrograms(cfg)),
              }),
              catName: String(gb.catName),
              petEmoji: petWords(cfg).emoji,
              ...consentDates(gb, cfg.rooms),
              url,
            }, cfg.cards?.consent),
          });
        }
      } else if (part === "prestay") {
        // ไม่แนบลิงก์เซ็น — ถ้าต้องการให้ติ๊ก "เงื่อนไข + ลายเซ็น" เพิ่มเอง
        messages.push(
          buildPrestayFlex({
            ...buildPrestayFlexData(gb, cfg),
            bath: inStayBathText(groupIdsOf(b, body.ids), await listBookings(), cfg) || undefined,
            consentUrl: undefined,
          }, cfg.cards?.prestay)
        );
      } else if (part === "receipt" || part === "depositThanks") {
        const inv = await invoiceFor("paid");
        if (!inv) skipped.push("หาบิลของนัดนี้ไม่เจอ — ข้าม" + (part === "receipt" ? "ใบเสร็จ" : "การ์ดขอบคุณมัดจำ"));
        else if (part === "receipt" && inv.status !== "paid") skipped.push("บิลยังไม่ปิด — ข้ามใบเสร็จ");
        if (inv && part === "receipt" && inv.status === "paid") {
          const paidByCredit = inv.paymentMethod === "member_credit";
          // เครดิตปัจจุบัน = ยอดหลังหักบิลนี้ไปแล้ว (บิลถูกปิดไปก่อนถึงจะส่งใบเสร็จได้)
          const creditCustomer =
            paidByCredit && inv.customerId ? await getCustomer(inv.customerId) : null;
          // ลูกค้ามีคอร์สอยู่ → สรุปคอร์สที่เหลือทุกใบไปท้ายใบเสร็จด้วย (เหมือนส่งจากหน้าบิล)
          const courses = await receiptCourseSummary(inv.customerId, inv.packageId, inv.packageUnits);
          messages.push(
            buildReceiptFlex({
              invoiceId: inv.id,
              customerName: inv.customerName,
              catName: invoiceCatNames(inv),
              total: inv.total,
              discount: inv.discount,
              promoLabel: inv.promoLabel,
              pointsEarned: inv.pointsEarned || 0,
              shopName: cfg.business.name,
              items: (inv.items || []).map((it) => ({ label: it.label, amount: it.amount })),
              memberCreditUsed: paidByCredit ? inv.total : undefined,
              memberCreditLeft: creditCustomer?.memberCredit,
              courses,
              paymentMethod:
                inv.paymentMethod === "member_credit"
                  ? "Member Credit"
                  : inv.paymentMethod === "cash"
                    ? "เงินสด"
                    : inv.paymentMethod === "package"
                      ? "หักจากคอร์ส"
                      : "โอนเงิน",
            }, cfg.cards?.receipt)
          );
        }
        if (inv && part === "depositThanks" && (inv.deposit || 0) > 0) {
          messages.push(
            buildDepositThanksFlex({
              title: cfg.messages.depositThanksTitle,
              body: renderTemplate(cfg.messages.depositThanksBody, {
                name: politeName(inv.customerName),
                cat: politeCat(inv.catName),
                amount: (inv.deposit || 0).toLocaleString(),
              }),
              terms: cfg.messages.depositTerms || [],
              amount: inv.deposit || 0,
            }, cfg.cards?.depositThanks)
          );
        }
      } else if (part === "summary" || part === "review") {
        const inv = await invoiceFor("open");
        if (!inv) skipped.push("หาบิลของนัดนี้ไม่เจอ — ข้าม" + (part === "review" ? "การ์ดขอรีวิว" : "สรุปการจอง"));
        if (inv && part === "summary") {
          const payment = await getPaymentConfig();
          messages.push(
            buildBillSummaryFlex({
              mode: "booking",
              title: cfg.billing.summaryBookingTitle,
              closing: "",
              customerName: inv.customerName,
              catName: inv.catName,
              scheduleText: bookingScheduleText(b),
              items: inv.items,
              subtotal: inv.subtotal,
              discount: inv.discount,
              promoLabel: inv.promoLabel,
              total: inv.total,
              deposit: inv.deposit || 0,
              remaining: Math.max(0, inv.total - (inv.deposit || 0)),
              bankName: payment.bankName,
              accountNumber: payment.accountNumber,
              accountName: payment.accountName,
            }, cfg.cards?.billSummary)
          );
        }
        if (inv && part === "review") {
          const reviewUrl = cfg.business.reviewUrl || cfg.business.maps;
          if (reviewUrl) {
            const hasGroom = (inv.items || []).some(
              (it) =>
                it.kind === "grooming" ||
                /อาบน้ำ|กรูม|premium|malaseb/i.test(it.label)
            );
            const hasRoom = (inv.items || []).some((it) => /คืน|ห้อง/.test(it.label));
            const returning = returningReviewText(cfg.cards?.review);
            const isReturning =
              !!returning &&
              hasEarlierPaidVisit(await listInvoices(inv.customerId), inv.customerId, {
                invoiceId: inv.id,
                bookingIds: [b.id, ...(inv.bookingId ? [inv.bookingId] : [])],
                before: inv.createdAt,
              });
            const msg = isReturning && returning
              ? { ...returning, body: renderTemplate(returning.body, { shop: cfg.business.name, cat: politeCat(inv.catName) }) }
              : reviewMessageFor(hasGroom, hasRoom, cfg.business.name, cfg.cards?.review);
            messages.push(
              buildReviewRequestFlex({
                title: msg.title,
                body: msg.body,
                reviewUrl,
                reviewLabel: cfg.business.reviewButtonText,
                hideButton: isReturning && !returningShowsButton(cfg.cards?.review),
              }, cfg.cards?.review)
            );
          } else skipped.push("ยังไม่ได้ใส่ลิงก์รีวิว/Google Maps ในตั้งค่าร้าน — ข้ามการ์ดขอรีวิว");
        }
      } else if (part === "groomInfo" || part === "stayInfo") {
        // stayInfo = ฟอร์มข้อมูลก่อนเข้าพัก · groomInfo = ประวัติก่อนอาบน้ำ (ชุดเดียวกับหน้าข้อมูลลูกค้า)
        const kind: InfoKind = part === "stayInfo" ? "stay" : "groom";
        // บ้านเดียวกันมาหลายตัว = ถามประวัติทั้งบ้านในการ์ดเดียว ลิงก์เดียว กรอกครบในหน้าเดียว
        // (เหมือนปุ่มส่งเดี่ยว "สอบถามประวัติ" ไม่ใช่ถามแค่ตัวที่กดมาจากแถวนั้น)
        const groupIds: string[] =
          Array.isArray(body.ids) && body.ids.length > 0
            ? body.ids.map(String)
            : [b.id];
        const groupBookings = (
          await Promise.all(
            groupIds.map((x) => (x === b.id ? Promise.resolve(b) : getBooking(x)))
          )
        ).filter((x): x is StoredBooking => !!x);
        // เคยกรอกประวัติไว้แล้ว → ไม่ถามซ้ำ (ประวัติผูกกับตัวแมว ข้ามนัดก็ยังจำได้)
        const needInfo: StoredBooking[] = [];
        for (const g of groupBookings) {
          const existing = to ? await infoAlreadyFilled(to, String(g.catName), kind) : undefined;
          if (existing) skipped.push(`${g.catName}: เคยกรอกประวัติแล้ว ไม่ขอซ้ำ`);
          else needInfo.push(g);
        }
        if (needInfo.length > 0) {
          const url = await getGroomInfoUrl(needInfo.map((x) => x.id), kind);
          const catNames = needInfo.map((x) => x.catName).join(", ");
          const card = groomInfoCardFor(b, cfg, kind);
          addIntake({
            kind: kind === "stay" ? "stayInfo" : "info",
            url: url || undefined,
            ids: needInfo.map((x) => x.id),
            count: needInfo.length,
            card: buildGroomInfoFlex({
              catName: catNames,
              petEmoji: petWords(cfg).emoji,
              dateText: card.dateText,
              body: card.body(
                { catName: needInfo.length > 1 ? `น้องๆ ${needInfo.length} ตัว` : catNames },
                cfg
              ),
              url: url || undefined,
              label:
                needInfo.length > 1
                  ? `${cfg.cards?.groomInfo?.texts?.button || "🩺 แจ้งประวัติน้อง"} (${needInfo.length} ตัว)`
                  : cfg.cards?.groomInfo?.texts?.button || "🩺 แจ้งประวัติน้อง",
            }, card.style),
          });
        }
      } else if (part === "checkin" && b.arrivalTime) {
        // ลูกค้าเลือกเวลาส่งน้องไว้แล้ว → ไม่ถามซ้ำ (อยากถามใหม่ใช้ปุ่มส่งเดี่ยวแทน)
        skipped.push(`เลือกเวลาเข้าพักไว้แล้ว (${b.arrivalTime}) ไม่ถามซ้ำ`);
      } else if (part === "checkout" && b.pickupTime) {
        skipped.push(`เลือกเวลารับน้องไว้แล้ว (${b.pickupTime}) ไม่ถามซ้ำ`);
      } else if (part === "vaccine" || part === "idcard") {
        // สมุดวัคซีนขอทุกรอบ ข้ามเฉพาะนัดที่แนบมาแล้ว · บัตรประชาชนครั้งเดียวต่อลูกค้า
        const status = await Promise.all(household.map((x) => getIntakeStatus(to, String(x.catName))));
        let ask = household;
        if (part === "vaccine") {
          // ร้านเปิด "นัดอาบน้ำ ขอสมุดวัคซีนครั้งเดียว" → น้องมีรูปในบัญชีแล้วไม่ขอ
          const once = (await getSiteConfig()).automation?.groomVaccineOnce === true;
          const groomOnce = (x: StoredBooking, i: number) => once && x.service !== "room" && status[i]?.vaccine;
          ask = household.filter((x, i) => !x.vaccinePhotoUrl && !groomOnce(x, i));
          household.forEach((x, i) => {
            if (x.vaccinePhotoUrl) skipped.push(`${x.catName}: นัดนี้แนบสมุดวัคซีนแล้ว ไม่ขอซ้ำ`);
            else if (groomOnce(x, i)) skipped.push(`${x.catName}: มีสมุดวัคซีนในบัญชีแล้ว (อาบน้ำขอครั้งเดียว)`);
          });
        } else if (status[0]?.idCard) {
          ask = [];
          skipped.push("มีบัตรประชาชนแล้ว ไม่ขอซ้ำ");
        }
        if (ask.length === 0) continue;
        const url = await getPetDocsUrl(part === "vaccine" ? ask.map((x) => x.id) : [b.id], part);
        if (url) {
          addIntake({
            kind: part,
            url,
            ids: part === "vaccine" ? ask.map((x) => x.id) : [b.id],
            count: part === "vaccine" ? ask.length : undefined,
            card: buildDocRequestFlex({
              kind: part,
              businessName: cfg.business.name,
              catName: part === "vaccine" ? ask.map((x) => x.catName).join(", ") : String(gb.catName),
              petEmoji: petWords(cfg).emoji,
              dateText: bookingScheduleText(gb),
              url,
            }, cfg.cards?.docRequest),
          });
        } else skipped.push("ยังไม่ได้ตั้ง LIFF ID — ข้ามการ์ดขอเอกสาร");
      } else if (part === "checkin") {
        // เลือกเวลาส่งน้องเป็นขั้นหนึ่งของปุ่มเดียว (ไปกับประวัติ/วัคซีน/บัตร/กฎ ถ้าเลือกส่งด้วย)
        // ส่งเรื่องนี้เรื่องเดียว = การ์ดเลือกเวลาใบเดิม
        const url = await getBookingTimeUrl(b.id, "checkin");
        const card = buildTimePickerFlex({
          title: "🕒 เลือกเวลาเข้าพัก",
          body: buildCheckinBodyText(gb, cfg),
          url: url || undefined,
          label: "🕒 เลือกเวลาส่งน้อง",
        }, cfg.cards?.timePicker);
        if (url) addIntake({ kind: "time", url, ids: [b.id], card });
        else messages.push(card);
      } else if (part === "checkout") {
        const url = await getBookingTimeUrl(b.id, part);
        messages.push(
          buildTimePickerFlex({
            title: "🕒 เลือกเวลารับน้อง",
            body: buildCheckoutBodyText(gb, cfg),
            url: url || undefined,
            label: "🕒 เลือกเวลารับน้อง",
          }, cfg.cards?.timePicker)
        );
      } else if (part === "deposit") {
        const amount = Math.round(Number(body.depositAmount) || 0);
        if (amount > 0) {
          // ผูกมัดจำเหมือนกดปุ่มเรียกเก็บมัดจำเดี่ยว: มีบิลค้าง → ผูกบิล, ไม่มี → เครดิตล่วงหน้า
          // ตอนพรีวิว ข้ามการผูกจริง — แค่โชว์ตัวอย่างการ์ดด้วยยอดเดียวกัน ไม่แตะข้อมูลจริง
          if (!preview) {
            // นับบิลรวมทั้งบ้านด้วย ไม่งั้นมัดจำไปตกเป็นเครดิตล่วงหน้า แล้วบิลจริงไม่มีมัดจำ
            const found = await findOpenInvoiceForBooking(b.id);
            const openInv = found && found.status !== "paid" ? found : undefined;
            const customer = await findCustomerForBooking(b);
            if (openInv) {
              await updateInvoice(openInv.id, { deposit: amount });
            } else if (customer) {
              await adjustDepositCredit(customer.id, amount);
            }
            if (openInv || customer) {
              const s = await getAdminSession(req).catch(() => null);
              const { logAudit } = await import("@/lib/audit-log");
              const { requireTenantId } = await import("@/lib/tenant-context");
              await logAudit({
                tenantId: requireTenantId(),
                actorType: "tenant",
                actorId: s?.name || s?.role || "ไม่ทราบ",
                action: "request_deposit",
                resourceType: openInv ? "invoice" : "customer",
                resourceId: openInv ? openInv.id : customer!.id,
                afterState: {
                  ลูกค้า: String(b.customerName),
                  มัดจำที่เรียกเก็บ: amount,
                  ลงที่: openInv ? `บิล ${openInv.id}` : "เครดิตมัดจำล่วงหน้าของลูกค้า (ยังไม่มีบิล)",
                },
              }).catch(() => {});
            }
          }
          const payment = await getPaymentConfig();
          // ไปกับเรื่องขอข้อมูลอื่นได้ — มีเรื่องอื่นด้วยจะกลายเป็นกล่องยอดมัดจำ + ปุ่มคัดลอกเลขบัญชีในการ์ดรวม
          addIntake({
            kind: "deposit",
            deposit: {
              amount,
              bankName: payment.bankName,
              accountNumber: payment.accountNumber,
              accountName: payment.accountName,
            },
            card: buildDepositRequestFlex({
              title: cfg.messages.depositRequestTitle,
              body: renderTemplate(cfg.messages.depositRequestBody, {
                name: String(b.customerName),
                cat: politeCat(String(b.catName)),
                amount: amount.toLocaleString(),
                pct: "",
              }),
              amount,
              bankName: payment.bankName,
              accountNumber: payment.accountNumber,
              accountName: payment.accountName,
            }, cfg.cards?.depositRequest),
          });
        }
      } else if (part === "payment") {
        const inv = await invoiceFor("open");
        if (!inv) skipped.push("หาบิลของนัดนี้ไม่เจอ — ข้ามการ์ดแจ้งยอด");
        if (inv) {
          const payment = await getPaymentConfig();
          const deposit = inv.deposit || 0;
          const mode = deposit > 0 ? "remaining" : "full";
          messages.push(
            buildBillSummaryFlex({
              mode,
              title:
                mode === "remaining"
                  ? cfg.cards?.billSummary?.texts?.remainingTitle || "แจ้งยอดคงเหลือที่ต้องโอน"
                  : cfg.billing.summaryFullTitle,
              closing: "",
              customerName: inv.customerName,
              catName: inv.catName,
              scheduleText: bookingScheduleText(b),
              items: inv.items,
              subtotal: inv.subtotal,
              discount: inv.discount,
              promoLabel: inv.promoLabel,
              total: inv.total,
              deposit,
              remaining: Math.max(0, inv.total - deposit),
              bankName: payment.bankName,
              accountNumber: payment.accountNumber,
              accountName: payment.accountName,
              // ชุดเดียวกันส่ง "สรุปการจอง" แยกด้วย → การ์ดนี้บอกแค่ยอด ไม่ไล่รายการซ้ำอีกรอบ
              hideItems: parts.includes("summary") && !mergeSummaryIntoPayment,
            }, cfg.cards?.billSummary)
          );
        }
      }
    }

    const together = intake.filter((e) => !separateKinds.has(e.kind));
    const apart = intake.filter((e) => separateKinds.has(e.kind)).map((e) => e.card);
    if (intake.length > 0) {
      const liffId = together.length > 0 ? (await getLineCredentials())?.liffId : undefined;
      messages.splice(
        intakeAt,
        0,
        ...(together.length > 0
          ? mergeIntakeCards(
              together,
              {
                service: b.service === "room" ? "stay" : "groom",
                catName: String(gb.catName),
                petEmoji: petWords(cfg).emoji,
                businessName: cfg.business.name,
                dateText: bookingScheduleText(gb),
                always: intakeAlways,
                flow: liffId ? { liffId, by: "b" } : undefined,
              },
              cfg.cards?.intake
            )
          : []),
        ...apart
      );
      // ขอแบบสอบถามก่อนเข้าพัก/ก่อนอาบน้ำ → รูปที่ร้านตั้งไว้ไปก่อนการ์ด (เกิน 5 ใบ = ไม่ส่งรูป)
      const withBath =
        b.service === "room" && Boolean(inStayBathText(groupIdsOf(b, body.ids), await listBookings(), cfg));
      const pics = intakeImageMessages(cfg, intake, { withBath });
      if (pics.length > 0 && messages.length + pics.length <= 5) messages.splice(intakeAt, 0, ...pics);
    }
    if (intakeAlways && intake.length === 0 && messages.length === 0) {
      return NextResponse.json(
        { error: "บ้านนี้ส่งข้อมูลครบทุกอย่างแล้ว ไม่มีอะไรต้องขอเพิ่มค่ะ", skipped },
        { status: 400 }
      );
    }
    if (messages.length > 5) {
      return NextResponse.json(
        { error: `รวมแล้วได้ ${messages.length} การ์ด — LINE ส่งได้สูงสุด 5 ใบต่อข้อความ เอาออกบางใบก่อนนะคะ` },
        { status: 400 }
      );
    }
    if (messages.length === 0) {
      return NextResponse.json(
        {
          error: skipped.length
            ? `ไม่มีการ์ดให้ส่ง — ${skipped.join(", ")}`
            : "สร้างการ์ดไม่ได้สักใบ — เช็คว่ามีบิล/ตั้งค่า LIFF แล้ว",
        },
        { status: 400 }
      );
    }
    try {
      if (preview) return NextResponse.json({ ok: true, preview: messages, skipped });
      await pushLineMessage(to, messages);
      return NextResponse.json({ ok: true, sent: messages.length, skipped });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return NextResponse.json({ error: message }, { status: 500 });
    }
  }

  // ── ส่งข้อความเตือน (กดเอง) — ใช้ข้อความชุดเดียวกับ cron อัตโนมัติ ──
  if (
    action === "send_prestay" ||
    action === "send_consent" ||
    action === "send_deposit_reminder"
  ) {
    const to = await resolveRecipient(b, lineUserId);
    if (!to) {
      return NextResponse.json({ error: NO_LINE_ERROR }, { status: 400 });
    }
    const cfg = await getSiteConfig();
    // บ้านเดียวกัน จองพร้อมกันหลายตัว — ใช้ booking จำลองที่มีชื่อรวมทุกตัวแทน b เดิม
    const gb = await resolveGroupBooking(b, body.ids);

    // เงื่อนไขก่อนเข้าพัก → ส่งเป็น "การ์ด" พร้อมปุ่มไปหน้ากดยอมรับ
    if (action === "send_consent") {
      const url = await getConsentUrl(b.id);
      if (!url) {
        return NextResponse.json(
          { error: "ยังไม่ได้ตั้ง LIFF ID — ไป Admin → ติดตั้ง เพื่อตั้งค่าก่อน" },
          { status: 400 }
        );
      }
      const flex = buildConsentFlex({
        businessName: cfg.business.name,
        ...consentTextFor(cfg.messages, b.service, "th", {
          ...massageMix([gb], lookupGroomPrograms(cfg)),
        }),
        catName: String(gb.catName),
        petEmoji: petWords(cfg).emoji,
        ...consentDates(gb, cfg.rooms),
        url,
      }, cfg.cards?.consent);
      try {
        if (preview) return NextResponse.json({ ok: true, preview: [flex] });
        await pushLineMessage(to, [flex]);
        return NextResponse.json({ ok: true });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        return NextResponse.json({ error: message }, { status: 500 });
      }
    }

    // แจ้งเข้าพัก → การ์ดเดียว: รายละเอียดเตรียมตัว + ปุ่มไปกดยอมรับเงื่อนไข
    if (action === "send_prestay") {
      // การ์ดแจ้งเข้าพัก = เรื่องเตรียมตัวอย่างเดียว ไม่แนบลิงก์เซ็นแล้ว
      // (เงื่อนไข+ลายเซ็นแยกเป็นปุ่มของตัวเอง จะได้เลือกส่งทีละอย่างได้)
      const flex = buildPrestayFlex({
        ...buildPrestayFlexData(gb, cfg),
        bath: inStayBathText(groupIdsOf(b, body.ids), await listBookings(), cfg) || undefined,
        consentUrl: undefined,
      }, cfg.cards?.prestay);
      try {
        if (preview) return NextResponse.json({ ok: true, preview: [flex] });
        await pushLineMessage(to, [flex]);
        return NextResponse.json({ ok: true });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        return NextResponse.json({ error: message }, { status: 500 });
      }
    }

    let card: object | null = null;
    {
      // send_deposit_reminder — หาใบแจ้งหนี้ที่มีมัดจำและยังค้างยอด
      const invoices = await listInvoices();
      const inv = invoices.find(
        (i) => i.bookingId === b.id && i.status === "pending" && (i.deposit || 0) > 0
      );
      if (!inv) {
        return NextResponse.json(
          { error: "ยังไม่มีบิลที่มีมัดจำค้างยอดของนัดนี้ — สร้างบิล + รับมัดจำก่อน" },
          { status: 400 }
        );
      }
      card = buildDepositReminderCard(gb, inv, cfg);
      if (!card) {
        return NextResponse.json(
          { error: "ไม่มียอดคงเหลือที่ต้องโอนแล้ว" },
          { status: 400 }
        );
      }
    }

    try {
      // การ์ดแจ้งยอดคงเหลือ (เมื่อก่อนเป็นข้อความตัวหนังสือ) — แก้ข้อความได้ที่ /admin/cards
      if (preview) return NextResponse.json({ ok: true, preview: [card] });
      await pushLineMessage(to, [card]);
      return NextResponse.json({ ok: true });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return NextResponse.json({ error: message }, { status: 500 });
    }
  }

  // ── เลื่อนวัน / ต่อคืน ทั้งบ้านในครั้งเดียว + ปรับบิลให้ตรงจำนวนคืน ──
  if (action === "reschedule") {
    const patch: DatePatch = {};
    if (body.date != null) patch.date = String(body.date);
    if (body.time != null) patch.time = String(body.time) || undefined;
    if (body.checkin != null) patch.checkin = String(body.checkin) || undefined;
    if (body.checkout != null) patch.checkout = String(body.checkout) || undefined;
    if (patch.checkin && patch.checkout && patch.checkout < patch.checkin) {
      return NextResponse.json({ error: "checkout_before_checkin" }, { status: 400 });
    }
    const res = await rescheduleGroup(id, patch, body.applyToGroup !== false);
    if (!res.ok) return NextResponse.json({ error: res.error }, { status: 404 });

    for (const u of res.updated) {
      if (u.calendarEventId && u.status !== "cancelled") {
        await updateCalendarEvent(u.calendarEventId, bookingCalendarPayload(u));
      }
    }
    const h = res.updated[0];
    const inv = res.invoice;
    sendTelegramLater(
      formatBookingTelegram(h?.service === "room" ? "📅 เลื่อนวัน/ต่อคืน" : "📅 เลื่อนนัด", {
        ลูกค้า: String(h?.customerName || ""),
        น้อง: res.updated.map((u) => u.catName).join(", "),
        วันที่:
          h?.service === "room"
            ? `${h?.checkin || "-"} → ${h?.checkout || "-"}`
            : `${h?.date || "-"} ${h?.time || ""}`,
        บิล:
          inv.kind === "updated"
            ? `แก้บิลเดิมเป็น ${inv.nights} คืน · ${inv.total} บาท`
            : inv.kind === "created_extra"
              ? `ออกบิลพักต่อ ${inv.nights} คืน · ${inv.total} บาท`
              : inv.kind === "warn"
                ? `⚠️ ${inv.message}`
                : "-",
      }),
      { booking: h }
    );
    return NextResponse.json({
      ok: true,
      movedCount: res.movedCount,
      invoice: res.invoice,
      bookings: res.updated.map(toBooking),
    });
  }

  if (action === "update") {
    const patch: Parameters<typeof updateBooking>[1] = {};
    if (body.customerName != null) patch.customerName = String(body.customerName);
    if (body.catName != null) patch.catName = String(body.catName);
    if (body.service != null) patch.service = body.service;
    if (body.date != null) patch.date = String(body.date);
    if (body.time != null) patch.time = String(body.time) || undefined;
    if (body.checkin != null) patch.checkin = String(body.checkin) || undefined;
    if (body.checkout != null) patch.checkout = String(body.checkout) || undefined;
    if (body.room != null) patch.room = String(body.room) || undefined;
    // ห้องจริงที่ปักหมุด — ส่ง 0 มาคือ "ให้ระบบเดาเอง" (ล้างการปักหมุด) ต้องเก็บเป็น 0 ไม่ใช่
    // undefined ไม่งั้นแยกไม่ออกว่า "ไม่ได้ส่งฟิลด์นี้มา" กับ "ตั้งใจถอนหมุด" แล้วถอนไม่ได้ผล
    if (body.roomUnit != null) patch.roomUnit = Number(body.roomUnit) || 0;
    if (body.notes != null) patch.notes = String(body.notes) || undefined;
    if (body.status != null) patch.status = body.status;
    // เวลาส่ง/รับน้อง — ปกติลูกค้าเลือกเองผ่านการ์ด LINE แต่ร้านรู้เวลาอยู่แล้ว
    // (คุยทางโทรศัพท์/แชทตรง) ก็กรอกแทนให้ลูกค้าได้เลย ไม่ต้องรอลูกค้ากดเลือก
    if (body.arrivalTime != null) patch.arrivalTime = String(body.arrivalTime) || undefined;
    if (body.pickupTime != null) patch.pickupTime = String(body.pickupTime) || undefined;
    // โปรแกรมอาบน้ำ — รับได้เฉพาะ id ที่มีจริง (รวมโปรแกรมที่ร้านเพิ่มเอง, ค่าว่าง = ล้างโปรแกรมออก)
    if (body.groomProgram != null) {
      const pid = String(body.groomProgram);
      const programs = lookupGroomPrograms(await getSiteConfig());
      patch.groomProgram = pid && groomProgram(pid, programs) ? pid : "";
    }
    // ย้ายนัดอาบน้ำ/นวดไปอีกสาขา (ห้องพักไม่ต้อง — ตามสาขาของห้องที่เลือก) · พนักงานย้ายได้เฉพาะไปสาขาที่ตัวเองมีสิทธิ์
    if (body.branchId != null && (patch.service ?? b.service) !== "room") {
      const cfg = await getSiteConfig();
      const to = isMultiBranch(cfg) ? knownBranchId(cfg, String(body.branchId)) : undefined;
      if (to && to !== bookingBranchId(cfg, b)) {
        const allowed = await staffAllowedBranches(req, cfg);
        if (allowed && !allowed.includes(to)) {
          return NextResponse.json({ error: "branch_forbidden", message: "คุณไม่มีสิทธิ์สาขาปลายทางค่ะ" }, { status: 403 });
        }
        patch.branchId = to;
      }
    }
    // รับ-ส่ง — ส่ง null/{} มา = ยกเลิกบริการรับ-ส่งของนัดนี้
    if (body.transport !== undefined) patch.transport = cleanTransport(body.transport);
    // ย้ายห้องกลางทาง — [] = อยู่ห้องเดียวตลอด · คิดจากห้อง/วันใหม่ในคำขอนี้ (ถ้ามี)
    // แก้วัน/ห้องแรกโดยไม่ได้ส่งช่วงมา → กรองช่วงเดิมให้อยู่ในวันใหม่
    const datesChanged = patch.checkin !== undefined || patch.checkout !== undefined || patch.room !== undefined;
    if (body.roomSegments !== undefined || (datesChanged && b.roomSegments?.length)) {
      patch.roomSegments = cleanRoomSegments(body.roomSegments ?? b.roomSegments, {
        room: patch.room ?? b.room,
        roomUnit: patch.roomUnit !== undefined ? patch.roomUnit || undefined : b.roomUnit,
        checkin: patch.checkin ?? b.checkin,
        checkout: patch.checkout ?? b.checkout,
      });
    }
    // หัวข้อข้อความอัตโนมัติที่นัดนี้ไม่ต้องส่ง
    if (Array.isArray(body.autoOff)) {
      const valid = new Set(AUTO_MESSAGE_TOPICS.map((t) => t.id));
      // custom:<id> = การ์ดที่ร้านสร้างเองซึ่งตั้งส่งอัตโนมัติ (ดู lib/custom-cards.ts)
      patch.autoOff = body.autoOff
        .map(String)
        .filter((t: string) => valid.has(t) || /^custom:[A-Za-z0-9_-]{1,40}$/.test(t));
    }

    const updated = await updateBooking(id, patch);
    if (!updated) return NextResponse.json({ error: "not found" }, { status: 404 });

    if (updated.calendarEventId && updated.status !== "cancelled") {
      await updateCalendarEvent(updated.calendarEventId, bookingCalendarPayload(updated));
    }

    // แก้ทั้งบ้าน: ตัวแรกแจ้งครั้งเดียวพอ ตัวที่เหลือส่ง silent มา กันแจ้งเตือนรัวทีละตัว
    if (!body.silent) sendTelegramLater(
      formatBookingTelegram("✏️ แก้ไขนัด", {
        ลูกค้า: String(updated.customerName),
        น้อง: String(updated.catName),
        วันที่: String(updated.date || updated.checkin),
        เวลา: String(updated.time || "-"),
      }),
      { booking: updated }
    );

    return NextResponse.json({ ok: true, booking: toBooking(updated) });
  }

  // ── น้องพร้อมกลับบ้าน — กดปุ่มเดียว ลูกค้ารู้ทันที ไม่ต้องโทรมาถามว่าเสร็จยัง ──
  if (action === "set_ready" || action === "set_done" || action === "set_no_show") {
    const status =
      action === "set_ready" ? "ready" : action === "set_done" ? "done" : "no_show";
    const gb = await resolveGroupBooking(b, body.ids);
    const ids: string[] =
      Array.isArray(body.ids) && body.ids.length > 0 ? body.ids.map(String) : [id];
    const cfg = await getSiteConfig();

    // แจ้งลูกค้าเฉพาะตอน "พร้อมรับกลับ" — อีก 2 สถานะเป็นงานหลังบ้านล้วน
    const notify = status === "ready" && body.notify !== false;
    const flex = buildReadyForPickupFlex(
      {
        customerName: String(b.customerName),
        catName: String(gb.catName),
        service: b.service === "room" ? "room" : "groom",
        shopName: cfg.business.name,
        pickupTime: b.pickupTime,
      },
      cfg.cards?.readyForPickup
    );

    if (preview) {
      return NextResponse.json({ ok: true, preview: notify ? [flex] : [] });
    }

    for (const x of ids) {
      const target = x === id ? b : await getBooking(x);
      // กันกดข้ามเคสของบ้านอื่นที่ id หลุดมาใน ids
      if (!target || target.customerName !== b.customerName) continue;
      await updateBooking(x, { status });
    }

    let sent = false;
    if (notify) {
      const to = await resolveRecipient(b, lineUserId);
      if (to) {
        try {
          await pushLineMessage(to, [flex]);
          sent = true;
        } catch {
          /* ส่งไม่ผ่านก็ไม่ย้อนสถานะ — พนักงานเห็นผลที่หน้าจอแล้วแจ้งเองได้ */
        }
      }
    }

    sendTelegramLater(
      formatBookingTelegram(
        status === "ready"
          ? "🎉 น้องพร้อมกลับบ้าน"
          : status === "done"
            ? "✅ ปิดงานแล้ว"
            : "🚫 ลูกค้าไม่มาตามนัด",
        {
          ลูกค้า: String(b.customerName),
          น้อง: String(gb.catName),
          บริการ: b.service === "room" ? "ห้องพัก" : "อาบน้ำ",
          ...(status === "ready" ? { แจ้งลูกค้า: sent ? "ส่งแล้ว" : "ไม่ได้ส่ง" } : {}),
        }
      ),
      { booking: b }
    );

    return NextResponse.json({ ok: true, sent, status });
  }

  if (action === "cancel") {
    const updated = await cancelBooking(id);
    if (!updated) return NextResponse.json({ error: "not found" }, { status: 404 });

    if (b.calendarEventId) {
      const del = await deleteCalendarEvent(b.calendarEventId);
      if (!del.ok) {
        await updateCalendarEvent(b.calendarEventId, bookingCalendarPayload(b), {
          cancelled: true,
        });
      }
    }

    sendTelegramLater(
      formatBookingTelegram("❌ ยกเลิกนัด", {
        ลูกค้า: String(b.customerName),
        น้อง: String(b.catName),
        วันที่: String(b.date || b.checkin),
      }),
      { booking: b }
    );

    return NextResponse.json({ ok: true, booking: toBooking(updated) });
  }

  // ลบนัดทิ้งถาวร — เผื่อลงข้อมูลผิด (คนละเรื่องกับ cancel ที่แค่เปลี่ยนสถานะ)
  if (action === "delete") {
    if (b.calendarEventId) {
      await deleteCalendarEvent(b.calendarEventId);
    }
    await deleteBooking(id);
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "unknown action" }, { status: 400 });
}
