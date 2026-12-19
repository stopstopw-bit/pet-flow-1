import { getDirectoryDb } from "./supabase/server";
import { ensureMigration } from "./migrations";

/**
 * ทะเบียนร้าน (เฉพาะผู้ดูแลระบบ) — ข้อมูลออกเอกสาร/ภาษีที่ร้านกรอก, LINE รับบิล, ผู้ติดต่อ, บันทึกภายใน
 * อ่านแยกจากรายชื่อร้านหลัก: ฐานที่ยังไม่มีคอลัมน์เหล่านี้ต้องไม่ทำให้รายชื่อร้านพัง
 */
export type RegistryEntry = {
  tenantId: string;
  buyer: { name?: string; taxId?: string; branch?: string; address?: string; phone?: string } | null;
  lineLinked: boolean;
  lineName: string;
  ownerContact: string;
  note: string;
};

function db() {
  const sb = getDirectoryDb();
  if (!sb) throw new Error("ยังไม่ได้เชื่อมฐานข้อมูล");
  return sb;
}

const missing = (m: string) => /(does not exist|could not find|schema cache|PGRST204|42703)/i.test(m);

async function ensureAll() {
  await ensureMigration("tenants.billing_line");
  await ensureMigration("platform_docs.setup");
  await ensureMigration("tenants.platform_note");
}

export async function listRegistry(): Promise<RegistryEntry[]> {
  const q = () =>
    db().from("tenants").select("id, billing_buyer, billing_line_user_id, billing_line_name, owner_contact, platform_note");
  let { data, error } = await q();
  if (error && missing(error.message)) {
    await ensureAll();
    ({ data, error } = await q());
  }
  if (error) return [];
  type Row = {
    id: string;
    billing_buyer: RegistryEntry["buyer"];
    billing_line_user_id: string | null;
    billing_line_name: string | null;
    owner_contact: string | null;
    platform_note: string | null;
  };
  return ((data || []) as Row[]).map((r) => ({
    tenantId: r.id,
    buyer: r.billing_buyer,
    lineLinked: !!r.billing_line_user_id,
    lineName: r.billing_line_name || "",
    ownerContact: r.owner_contact || "",
    note: r.platform_note || "",
  }));
}

export async function saveRegistryNote(tenantId: string, input: { ownerContact?: string; note?: string }) {
  const update = {
    owner_contact: String(input.ownerContact || "").slice(0, 300),
    platform_note: String(input.note || "").slice(0, 2000),
  };
  const run = () => db().from("tenants").update(update).eq("id", tenantId);
  let { error } = await run();
  if (error && missing(error.message)) {
    await ensureMigration("tenants.platform_note");
    ({ error } = await run());
  }
  if (error) throw new Error(error.message);
}

/* ------------------------------------------------------------------ */
/* ไฟล์เอกสารของร้านที่ผู้ดูแลระบบแนบเอง (สัญญา เอกสารที่ออกนอกระบบ ฯลฯ)  */
/* ------------------------------------------------------------------ */

export type ShopFile = { id: string; title: string; mime: string; createdAt: string };

const missingFiles = (m: string) =>
  /platform_shop_files/i.test(m) && /(does not exist|could not find|schema cache|42P01|PGRST205)/i.test(m);

async function withFiles<T extends { error: { message: string } | null }>(run: () => PromiseLike<T>): Promise<T> {
  let res = await run();
  if (res.error && missingFiles(res.error.message)) {
    await ensureMigration("tenants.platform_note");
    res = await run();
  }
  return res;
}

export async function listShopFiles(tenantId: string): Promise<ShopFile[]> {
  const { data, error } = await withFiles(() =>
    db().from("platform_shop_files").select("id, title, mime, created_at").eq("tenant_id", tenantId).order("created_at", { ascending: false })
  );
  if (error) return [];
  return ((data || []) as { id: string; title: string; mime: string | null; created_at: string }[]).map((r) => ({
    id: r.id,
    title: r.title,
    mime: r.mime || "",
    createdAt: r.created_at,
  }));
}

export async function addShopFile(input: { id: string; tenantId: string; title: string; fileUrl: string; mime: string }) {
  const { error } = await withFiles(() =>
    db().from("platform_shop_files").insert({
      id: input.id,
      tenant_id: input.tenantId,
      title: input.title.slice(0, 200),
      file_url: input.fileUrl,
      mime: input.mime,
    })
  );
  if (error) throw new Error(error.message);
}

export async function getShopFile(id: string): Promise<{ tenantId: string; fileUrl: string } | null> {
  const { data } = await withFiles(() => db().from("platform_shop_files").select("tenant_id, file_url").eq("id", id).maybeSingle());
  const r = data as { tenant_id: string; file_url: string } | null;
  return r ? { tenantId: r.tenant_id, fileUrl: r.file_url } : null;
}

export async function deleteShopFile(id: string) {
  const { error } = await db().from("platform_shop_files").delete().eq("id", id);
  if (error) throw new Error(error.message);
}
