/**
 * การ์ด LINE อัตโนมัติที่ส่งไม่ถึงลูกค้า (เช่นโควตาข้อความ LINE ของเดือนเต็ม) — เก็บการ์ดชุดเดิมไว้ให้ร้าน
 * ก๊อปข้อความเต็ม (มีลิงก์กรอกข้อมูล/เลือกเวลา/แนบสลิป) ไปวางในแชทลูกค้าเอง หรือกดส่งอีกครั้งตอนโควตากลับมา
 *
 * ไม่เพิ่มตาราง/คอลัมน์: ใช้ตาราง site_config แถว id = "missed-line:<ร้าน>" (แบบเดียวกับ stay-notes)
 * เปิดรายร้านที่ /admin/cards › ข้อความก๊อปส่งเอง (cards.copyText.show.keepMissed === true · ไม่ตั้ง = ปิด)
 */
import { getSupabase } from "./supabase/server";
import { pushLineMessage } from "./line";
import { getSiteConfig } from "./config-store";
import { requireTenantId } from "./tenant-context";

export type MissedLineEntry = {
  id: string;
  /** เวลาที่ส่งไม่ผ่าน (ISO) */
  at: string;
  /** LINE user id ลูกค้า */
  to: string;
  customerName?: string;
  catName?: string;
  /** การ์ดอะไร เช่น "เตรียมตัวก่อนเข้าพัก" */
  label: string;
  bookingIds?: string[];
  /** วันนัดที่เกี่ยวข้อง (YYYY-MM-DD) ไว้เรียงลำดับ */
  date?: string;
  messages: Record<string, unknown>[];
  error: string;
  /** โควตาข้อความเต็ม (LINE ตอบ monthly limit) */
  quota?: boolean;
};

const rowId = () => `missed-line:${requireTenantId()}`;
/** เก็บไม่เกินกี่ใบ / กี่วัน — เกินนั้นลบทิ้งเอง (การ์ดเก่าใช้ไม่ได้แล้ว) */
const KEEP = 80;
const KEEP_DAYS = 14;

const mem = new Map<string, MissedLineEntry[]>();

export function isQuotaError(msg: string): boolean {
  return /monthly limit|reached.*limit|quota/i.test(msg);
}

function prune(list: MissedLineEntry[]): MissedLineEntry[] {
  const cutoff = Date.now() - KEEP_DAYS * 86_400_000;
  return list.filter((e) => Date.parse(e.at) >= cutoff).slice(-KEEP);
}

export async function listMissedLine(): Promise<MissedLineEntry[]> {
  const sb = getSupabase();
  if (!sb) return prune(mem.get(rowId()) || []);
  const { data } = await sb.from("site_config").select("data").eq("id", rowId()).maybeSingle();
  const entries = (data?.data as { entries?: MissedLineEntry[] } | undefined)?.entries;
  return Array.isArray(entries) ? prune(entries) : [];
}

async function saveAll(list: MissedLineEntry[]) {
  const kept = prune(list);
  const sb = getSupabase();
  if (!sb) {
    mem.set(rowId(), kept);
    return kept;
  }
  const { error } = await sb
    .from("site_config")
    .upsert({ id: rowId(), tenant_id: requireTenantId(), data: { entries: kept }, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
  return kept;
}

/** ร้านเปิดเก็บไว้ไหม — ไม่ตั้ง = ปิด (ของใหม่ ร้านเปิดเอง) */
export async function keepMissedOn(): Promise<boolean> {
  const cfg = await getSiteConfig();
  return cfg.cards?.copyText?.show?.keepMissed === true;
}

/** เก็บการ์ดที่ส่งไม่ถึง — การ์ดเดิมของนัดเดิมที่ยังค้าง แทนที่ด้วยอันใหม่ (ไม่ซ้อนกัน) */
export async function recordMissedLine(entry: Omit<MissedLineEntry, "id" | "at" | "quota">) {
  try {
    if (!(await keepMissedOn())) return;
    const list = await listMissedLine();
    const key = (e: Pick<MissedLineEntry, "to" | "label" | "bookingIds">) =>
      `${e.to}|${e.label}|${(e.bookingIds || []).slice().sort().join(",")}`;
    const k = key(entry);
    const rest = list.filter((e) => key(e) !== k);
    rest.push({
      ...entry,
      id: `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      at: new Date().toISOString(),
      quota: isQuotaError(entry.error),
      error: entry.error.slice(0, 300),
    });
    await saveAll(rest);
  } catch (e) {
    // เก็บไม่ได้ก็ไม่ให้ cron ล้มทั้งรอบ
    console.error("[missed-line] record failed", e);
  }
}

/**
 * ส่งการ์ดอัตโนมัติ (สูงสุด 5 ใบต่อ push — เกินนั้นแบ่งส่ง) · ส่งไม่ผ่าน → เก็บการ์ดชุดที่ยังไม่ถึงไว้ แล้วโยน error ต่อ
 * ให้คนเรียกนับ "พลาด" เหมือนเดิม
 */
export async function pushAutoLine(
  to: string,
  messages: object[],
  meta: Omit<MissedLineEntry, "id" | "at" | "quota" | "to" | "messages" | "error">
) {
  for (let i = 0; i < messages.length; i += 5) {
    try {
      await pushLineMessage(to, messages.slice(i, i + 5));
    } catch (e) {
      await recordMissedLine({
        ...meta,
        to,
        messages: messages.slice(i) as Record<string, unknown>[],
        error: e instanceof Error ? e.message : String(e),
      });
      throw e;
    }
  }
}

export async function removeMissedLine(id: string) {
  const list = await listMissedLine();
  return saveAll(list.filter((e) => e.id !== id));
}

/** ส่งอีกครั้ง (เช่นโควตากลับมาแล้ว) — ส่งผ่าน = เอาออกจากรายการ */
export async function resendMissedLine(id: string) {
  const list = await listMissedLine();
  const hit = list.find((e) => e.id === id);
  if (!hit) throw new Error("ไม่พบการ์ดนี้แล้ว");
  for (let i = 0; i < hit.messages.length; i += 5) {
    await pushLineMessage(hit.to, hit.messages.slice(i, i + 5));
  }
  return saveAll(list.filter((e) => e.id !== id));
}
