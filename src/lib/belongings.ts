/**
 * เก็บของฝากลูกค้า — ไม่เพิ่มตาราง/คอลัมน์: ตาราง site_config แถว id = "belongings:<ร้าน>"
 * รูปอยู่ใน bucket ส่วนตัวของร้าน (เปิดผ่าน /api/files) · ดูความหมายใน belongings-shared.ts
 * เปิด/ปิดรายร้านที่ automation.belongings (ไม่มีค่า = ปิด)
 */
import { getSupabase } from "./supabase/server";
import { requireTenantId } from "./tenant-context";
import type { BelongingsEntry } from "./belongings-shared";

const rowId = () => `belongings:${requireTenantId()}`;
/** เก็บย้อนหลังพอประมาณ — ของที่คืนแล้วนานเกิน 60 วันตัดทิ้ง */
const KEEP = 400;
const RETURNED_KEEP_MS = 60 * 24 * 3600 * 1000;

const mem = new Map<string, BelongingsEntry[]>();

export async function loadBelongings(): Promise<BelongingsEntry[]> {
  const sb = getSupabase();
  if (!sb) return mem.get(rowId()) || [];
  const { data } = await sb.from("site_config").select("data").eq("id", rowId()).maybeSingle();
  const entries = (data?.data as { entries?: BelongingsEntry[] } | undefined)?.entries;
  return Array.isArray(entries) ? entries : [];
}

export async function saveBelongings(entries: BelongingsEntry[]) {
  const now = Date.now();
  const kept = entries
    .filter((e) => !e.returnedAt || now - Date.parse(e.returnedAt) < RETURNED_KEEP_MS)
    .sort((a, b) => a.from.localeCompare(b.from))
    .slice(-KEEP);
  const sb = getSupabase();
  if (sb) {
    const { error } = await sb.from("site_config").upsert({
      id: rowId(),
      tenant_id: requireTenantId(),
      data: { entries: kept },
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
  } else {
    mem.set(rowId(), kept);
  }
  return kept;
}
