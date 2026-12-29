import { NextRequest, NextResponse } from "next/server";
import { logAutoRound } from "@/lib/auto-round-log";
import { listBookings } from "@/lib/bookings-store";
import { autoMuted } from "@/lib/auto-messages";
import { isFeatureOn } from "@/lib/features";
import { getSiteConfig } from "@/lib/config-store";
import { buildTimePickerFlex } from "@/lib/line";
import { keepMissedOn, pushAutoLine } from "@/lib/missed-line";
import { sendTelegram, formatBookingTelegram } from "@/lib/telegram";
import {
  buildCheckinBodyText,
  buildCheckoutBodyText,
  getBookingTimeUrl,
  checkinPickerSender,
} from "@/lib/booking-reminders";
import { withTenant } from "@/lib/tenant-context";
import { listActiveTenantIds } from "@/lib/tenant-directory";
import { verifyCronSecret } from "@/lib/cron-auth";
import { bangkokNowTime, bangkokToday } from "@/lib/bangkok-date";
import { runCustomCardsSafe } from "@/lib/custom-cards-server";
import { groupBookings, groupCatNames } from "@/lib/booking-group";
import { deletedLineFilter } from "@/lib/customers-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function addDays(dateStr: string, n: number) {
  const dt = new Date(`${dateStr}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}

/**
 * Cron ถามเวลาส่ง/รับน้อง — รันหลายรอบต่อวัน (08:00 / 12:00 / 18:00 / 19:30 ไทย ตาม vercel.json)
 * แต่ละครั้งเช็คแค่ตัวเองว่าใช่รอบที่ร้านตั้งไว้ไหม (checkinReminderTime / checkoutReminderTime
 * ในตั้งค่า > อัตโนมัติ) เพราะร้านตั้งได้ว่าจะให้ถามตอนเช้า เที่ยง หรือหัวค่ำ ไม่ใช่ตายตัวเหมือนเดิม
 * ที่ผูกกับรอบเที่ยงของ cron/reminders ตัวเดียว — รันแทนทุกร้านที่ยังใช้งานอยู่ (multi-tenant)
 */
export async function GET(req: NextRequest) {
  const denied = verifyCronSecret(req);
  if (denied) return denied;

  const slot = req.nextUrl.searchParams.get("slot") || "";
  // การ์ดที่ร้านสร้างเอง: รอบนี้ส่งการ์ดที่ถึงเวลาของวันนี้แล้ว (ถ้ารอบรายชั่วโมงส่งไปก่อนแล้ว ระบบจดไว้ ไม่ส่งซ้ำ)
  const today = bangkokToday();
  const hour = Number(bangkokNowTime().slice(0, 2));
  const tenantIds = await listActiveTenantIds();
  const results = await Promise.all(
    tenantIds.map(async (tenantId) => {
      try {
        return {
          tenantId,
          ...(await withTenant(tenantId, async () => ({
            ...(await runForTenant(slot)),
            customCards: await runCustomCardsSafe(today, hour),
          }))),
        };
      } catch (e) {
        return { tenantId, ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    })
  );
  await Promise.all(
    results
      .filter((r) => !("skipped" in r && r.skipped))
      .map((r) => logAutoRound(r.tenantId, "checkin-checkout", slot, r as unknown as Record<string, unknown>))
  );
  return NextResponse.json({ ok: true, slot, tenants: results.length, results });
}

async function runForTenant(slot: string) {
  const cfg = await getSiteConfig();
  const auto = cfg.automation;
  const errors: string[] = [];
  let checkinReminders = 0;
  let checkoutReminders = 0;

  // ร้านปิด "ให้ลูกค้าเลือกเวลาส่ง-รับน้อง" ในตั้งค่า › เปิด/ปิดฟีเจอร์ — ไม่ส่งการ์ดเลือกเวลา
  const timeOn = isFeatureOn(cfg, "checkinTime");
  const doCheckin = timeOn && auto?.checkinReminderEnabled !== false && (auto?.checkinReminderTime || "12:00") === slot;
  const doCheckout = timeOn && auto?.checkoutReminderEnabled !== false && (auto?.checkoutReminderTime || "19:30") === slot;
  if (!doCheckin && !doCheckout) {
    return { ok: true, skipped: true, checkinReminders, checkoutReminders };
  }

  const todayStr = new Date().toISOString().slice(0, 10);
  const inCheckin = addDays(todayStr, auto?.checkinReminderDays ?? 1);
  const inCheckout = addDays(todayStr, auto?.checkoutReminderDays ?? 1);

  // ร้านลบลูกค้าแล้ว = ไม่ส่งอะไรหานัดเก่าของคนนั้นอีก
  const cutOff = await deletedLineFilter();
  const roomStays = (await listBookings()).filter(
    (b) =>
      b.service === "room" &&
      b.lineUserId &&
      !cutOff(b) &&
      b.status !== "cancelled" &&
      b.status !== "no_show"
  );

  for (const group of groupBookings(roomStays)) {
    const primary = group[0];
    const b = { ...primary, catName: groupCatNames(group) };
    const to = String(primary.lineUserId);
    const groupMuted = (topic: string) => group.every((x) => autoMuted(x, topic));

    // เตือนเช็คอิน N วันก่อนเข้าพัก → การ์ดให้ลูกค้าเลือกเวลามาส่งน้อง
    // ข้ามถ้าลูกค้าเลือกเวลาแล้ว หรือชุดก่อนเข้าพักแนบการ์ดนี้ไปแล้ว/จะแนบในวันเดียวกัน
    // — เมื่อก่อนตั้งจำนวนวันตรงกัน ลูกค้าได้การ์ดเดียวกัน 2 ใบห่างกันไม่กี่นาที
    if (
      doCheckin &&
      b.checkin === inCheckin &&
      checkinPickerSender(group, cfg) === "checkin"
    ) {
      const url = await getBookingTimeUrl(b.id, "checkin");
      const flex = buildTimePickerFlex(
        {
          title: "🕒 เลือกเวลาเข้าพัก",
          body: buildCheckinBodyText(b, cfg),
          url: url || undefined,
          label: "🕒 เลือกเวลาส่งน้อง",
        },
        cfg.cards?.timePicker
      );
      try {
        await pushAutoLine(to, [flex], {
          label: "เลือกเวลาส่งน้อง (เช็คอิน)",
          customerName: b.customerName,
          catName: String(b.catName),
          bookingIds: group.map((x) => x.id),
          date: b.checkin,
        });
        checkinReminders++;
      } catch (e) {
        errors.push(`checkin ${b.id}: ${String(e)}`);
      }
    }

    // เตือนเช็คเอาท์ N วันก่อนออก → การ์ดให้ลูกค้าเลือกเวลามารับน้อง
    if (
      doCheckout &&
      !groupMuted("checkout") &&
      b.checkout &&
      b.checkout === inCheckout &&
      group.some((x) => !x.pickupTime)
    ) {
      const url = await getBookingTimeUrl(b.id, "checkout");
      const flex = buildTimePickerFlex(
        {
          title: "🕒 เลือกเวลารับน้อง",
          body: buildCheckoutBodyText(b, cfg),
          url: url || undefined,
          label: "🕒 เลือกเวลารับน้อง",
        },
        cfg.cards?.timePicker
      );
      try {
        await pushAutoLine(to, [flex], {
          label: "เลือกเวลารับน้อง (เช็คเอาท์)",
          customerName: b.customerName,
          catName: String(b.catName),
          bookingIds: group.map((x) => x.id),
          date: b.checkout,
        });
        checkoutReminders++;
      } catch (e) {
        errors.push(`checkout ${b.id}: ${String(e)}`);
      }
    }
  }

  if (checkinReminders > 0 || checkoutReminders > 0 || errors.length > 0) {
    await sendTelegram(
      formatBookingTelegram(`🕒 เตือนเวลาส่ง/รับน้อง (${slot})`, {
        เตือนเช็คอิน: String(checkinReminders),
        เตือนเช็คเอาท์: String(checkoutReminders),
        พลาด: String(errors.length),
        ...(errors.length > 0 && (await keepMissedOn())
          ? { ทำต่อ: "ก๊อปข้อความส่งเองในแชทลูกค้า ที่หน้าแรกหลังบ้าน › การ์ดที่ส่งไม่ถึง" }
          : {}),
      })
    );
  }

  return {
    ok: errors.length === 0,
    checkinReminders,
    checkoutReminders,
    errors,
  };
}
