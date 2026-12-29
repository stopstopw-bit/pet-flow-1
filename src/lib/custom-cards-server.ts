/**
 * ฝั่งเซิร์ฟเวอร์ของการ์ดที่ร้านสร้างเอง — สร้างการ์ดพร้อมลิงก์จริง + ส่งอัตโนมัติก่อน/หลังนัด
 * บันทึกว่าส่งบ้านไหนไปแล้วในตาราง site_config แถว id = "custom-cards-log:<ร้าน>" (ไม่เพิ่มตาราง)
 * กันส่งซ้ำเมื่อ cron ถูกเรียกซ้ำ · ร้านปิดได้ที่ automation.customCards = false
 */
import { getSupabase } from "./supabase/server";
import { getSiteConfig } from "./config-store";
import { getLineCredentials, shopAppBase } from "./line-config";
import { requireTenantId } from "./tenant-context";
import { listBookings, type StoredBooking } from "./bookings-store";
import { autoMuted } from "./auto-messages";
import { groupBookings, groupCatNames, bookingGroupKey, stayForGroom } from "./booking-group";
import { pushAutoLine } from "./missed-line";
import { resolveBroadcastActionUri } from "./line-broadcast";
import { formatThaiDateShort } from "./format-thai-date";
import {
  buildCustomCardFlex,
  customAutoTopic,
  customCardButtons,
  customCardProblem,
  readCustomCards,
  type CustomCard,
  type CustomCardVars,
} from "./custom-cards";

/** ร้านใช้ "การ์ดที่สร้างเอง" ได้ไหม (ไม่มีค่า = เปิด · ร้านปิดเองได้) — ร้านที่ไม่ได้สร้างการ์ดก็ไม่มีอะไรส่ง */
export function customCardsOn(cfg: { automation?: { customCards?: boolean } }) {
  return cfg.automation?.customCards !== false;
}

export async function buildCustomCardMessage(card: CustomCard, vars: CustomCardVars) {
  const liffId = (await getLineCredentials())?.liffId;
  const base = await shopAppBase();
  const cfg = await getSiteConfig();
  return buildCustomCardFlex(
    card,
    vars,
    customCardButtons(card, (id) => resolveBroadcastActionUri(id, liffId, cfg.business, base))
  );
}

/** ค่าที่เติมในการ์ดจากนัด (บ้านเดียวกันหลายตัว = ชื่อรวม) */
export function varsFromBookings(group: StoredBooking[], shop: string): CustomCardVars {
  const b = group[0];
  const start = b?.service === "room" ? b.checkin || b.date : b?.date;
  const end = b?.service === "room" ? b.checkout || start : b?.date;
  return {
    customer: b?.customerName,
    cat: groupCatNames(group),
    date: start ? formatThaiDateShort(start) : "",
    checkout: end ? formatThaiDateShort(end) : "",
    shop,
  };
}

const logId = () => `custom-cards-log:${requireTenantId()}`;
type Log = Record<string, string>;
const memLog = new Map<string, Log>();

async function loadLog(): Promise<Log> {
  const sb = getSupabase();
  if (!sb) return { ...(memLog.get(logId()) || {}) };
  const { data } = await sb.from("site_config").select("data").eq("id", logId()).maybeSingle();
  const sent = (data?.data as { sent?: Log } | undefined)?.sent;
  return sent && typeof sent === "object" ? { ...sent } : {};
}

async function saveLog(log: Log, today: string) {
  // เก็บแค่ 120 วันล่าสุดพอ — นัดเก่ากว่านั้นไม่มีทางถูกส่งซ้ำอยู่แล้ว
  const cut = new Date(`${today}T00:00:00Z`);
  cut.setUTCDate(cut.getUTCDate() - 120);
  const min = cut.toISOString().slice(0, 10);
  const kept: Log = {};
  for (const [k, d] of Object.entries(log)) if (d >= min) kept[k] = d;
  const sb = getSupabase();
  if (!sb) {
    memLog.set(logId(), kept);
    return;
  }
  await sb.from("site_config").upsert({
    id: logId(),
    tenant_id: requireTenantId(),
    data: { sent: kept },
    updated_at: new Date().toISOString(),
  });
}

function addDays(dateStr: string, n: number) {
  const dt = new Date(`${dateStr}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}

/** นัดนี้ตรงวันที่ต้องส่งการ์ดใบนี้ไหม */
function anchorDate(b: StoredBooking, anchor: "start" | "end") {
  if (b.service === "room") return (anchor === "end" ? b.checkout : b.checkin || b.date) || "";
  return b.date || "";
}

/**
 * ส่งการ์ดอัตโนมัติ — วนทุกการ์ดที่เปิดส่งอัตโนมัติและถึงเวลาส่งของวันนี้แล้ว (ชั่วโมงที่ตั้ง ≤ ตอนนี้)
 * รอบไหนพลาดไป รอบถัดไปของวันเดียวกันส่งตามให้ · ส่งแล้วจดไว้ ไม่ส่งซ้ำ
 * dry = นับอย่างเดียว ไม่ส่งจริง (ทดสอบ)
 */
export async function runCustomCardSchedule(today: string, hour: number, opts: { dry?: boolean } = {}) {
  const cfg = await getSiteConfig();
  if (!customCardsOn(cfg)) return { cards: 0, sent: 0, failed: 0, skipped: true };
  const cards = readCustomCards(cfg.customCards).filter(
    (c) => c.active && c.schedule?.enabled && c.schedule.hour <= hour && !customCardProblem(c)
  );
  if (!cards.length) return { cards: 0, sent: 0, failed: 0 };

  const all = (await listBookings()).filter(
    (b) => b.lineUserId && b.status !== "cancelled" && b.status !== "no_show"
  );
  const log = await loadLog();
  let sent = 0;
  let failed = 0;
  const details: { card: string; to: string; cats: string }[] = [];

  for (const card of cards) {
    const s = card.schedule!;
    // วันนัดที่ต้องส่งวันนี้ = วันนี้ − offset (เช่น 1 วันก่อน → นัดพรุ่งนี้)
    const target = addDays(today, -s.offsetDays);
    const topic = customAutoTopic(card.id);
    const match = all.filter((b) => {
      if (s.service !== "all" && b.service !== s.service) return false;
      if (anchorDate(b, s.anchor).slice(0, 10) !== target) return false;
      if (autoMuted(b, topic)) return false;
      // อาบน้ำก่อนกลับบ้าน = ส่วนหนึ่งของการเข้าพัก ไม่นับเป็นนัดอาบน้ำแยก (กันได้การ์ดซ้ำ)
      if (b.service === "groom" && stayForGroom(b, all)) return false;
      return true;
    });
    for (const group of groupBookings(match)) {
      const to = group[0].lineUserId;
      if (!to) continue;
      const key = `${card.id}|${bookingGroupKey(group[0])}`;
      if (log[key]) continue;
      const vars = varsFromBookings(group, cfg.business.name);
      details.push({ card: card.name, to: group[0].customerName, cats: vars.cat || "" });
      if (opts.dry) continue;
      try {
        await pushAutoLine(to, [await buildCustomCardMessage(card, vars)], {
          label: card.name,
          customerName: group[0].customerName,
          catName: vars.cat || "",
          bookingIds: group.map((x) => x.id),
          date: target,
        });
        log[key] = today;
        sent++;
      } catch {
        failed++;
      }
    }
  }
  if (!opts.dry && sent > 0) await saveLog(log, today);
  return { cards: cards.length, sent, failed, details };
}

/** เรียกจาก cron ที่รันอยู่แล้ว (รายชั่วโมง/หลายรอบต่อวัน) — ห้ามทำให้งานเดิมของ cron ล้ม */
export async function runCustomCardsSafe(today: string, hour: number) {
  try {
    return await runCustomCardSchedule(today, hour);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}
