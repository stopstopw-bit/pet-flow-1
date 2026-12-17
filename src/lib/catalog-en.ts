/**
 * ชื่อภาษาอังกฤษของข้อความที่ร้านพิมพ์เอง (ชื่อโปร คอร์ส แพ็กเกจ) สำหรับลูกค้าที่เลือก English (ยกจาก Catcha #252)
 * เก็บใน site_config.textEn (key = ข้อความไทย) — ไม่ต้องเพิ่มคอลัมน์ในฐานข้อมูล
 * petflow: ร้านพิมพ์ชื่ออังกฤษเอง (ไม่มี AI แปล) · ไม่ใส่ = ลูกค้า English เห็นชื่อไทยเหมือนเดิม
 */
import { getSiteConfig, updateSiteConfig } from "./config-store";
import { listPackageOffers } from "./package-shop-store";
import { listPromos } from "./promos-store";
import { addNameVariants } from "./names-en";

const THAI = /[ก-ฺเ-๛]/;

export type CatalogEntry = { th: string; en: string; kind: string };

/** ข้อความที่ลูกค้าเห็นในแอป — ชื่อ/รายละเอียดโปร คอร์ส แพ็กเกจ */
async function catalogTexts(): Promise<{ text: string; kind: string; presetEn?: string }[]> {
  const [offers, promos] = await Promise.all([listPackageOffers().catch(() => []), listPromos().catch(() => [])]);
  const out: { text: string; kind: string; presetEn?: string }[] = [];
  const add = (text: string | undefined, kind: string, presetEn?: string) => {
    const t = (text || "").trim();
    if (t && THAI.test(t)) out.push({ text: t, kind, presetEn: presetEn?.trim() || undefined });
  };
  for (const o of offers) {
    add(o.name, "คอร์ส/แพ็กเกจ");
    add(o.description, "รายละเอียดคอร์ส");
    o.itemLabels?.forEach((l) => add(l, "รายการในคอร์ส"));
  }
  for (const p of promos) {
    // ร้านใส่ชื่ออังกฤษในโปรไว้แล้ว (ไม่ใช่ก๊อปไทย) → ใช้เป็นค่าตั้งต้น
    const ten = p.title.en && p.title.en !== p.title.th && !THAI.test(p.title.en) ? p.title.en : undefined;
    const ben = p.body.en && p.body.en !== p.body.th && !THAI.test(p.body.en) ? p.body.en : undefined;
    add(p.title.th, "ชื่อโปร", ten);
    add(p.body.th, "รายละเอียดโปร", ben);
  }
  const seen = new Set<string>();
  return out.filter((x) => (seen.has(x.text) ? false : (seen.add(x.text), true)));
}

/**
 * แผนที่ ไทย→อังกฤษ ของชื่อโปร/คอร์สที่ร้านตั้งชื่ออังกฤษไว้ (ใช้ตอนส่งการ์ด LINE อังกฤษ / ทำเอกสาร)
 * รวมคีย์แบบไม่มีวงเล็บ (ชื่อโปรในบรรทัดบิล) · ไม่มีชื่ออังกฤษ = ไม่อยู่ในแผนที่ (คงไทย)
 */
export async function catalogEnStored(): Promise<Record<string, string>> {
  try {
    const [cfg, texts] = await Promise.all([getSiteConfig(), catalogTexts()]);
    const stored = cfg.textEn || {};
    const map: Record<string, string> = {};
    for (const t of texts) {
      const en = stored[t.text]?.en?.trim() || t.presetEn || "";
      if (en) map[t.text] = en;
    }
    return addNameVariants(map);
  } catch {
    return {};
  }
}

/** หลังบ้าน: รายการทั้งหมดพร้อมชื่ออังกฤษ ให้ร้านกรอก/แก้ */
export async function listCatalogEn(): Promise<CatalogEntry[]> {
  const [cfg, texts] = await Promise.all([getSiteConfig(), catalogTexts()]);
  const stored = cfg.textEn || {};
  return texts.map((t) => ({ th: t.text, en: stored[t.text]?.en || t.presetEn || "", kind: t.kind }));
}

/** หลังบ้าน: บันทึกชื่ออังกฤษที่ร้านแก้ (ว่าง = ลูกค้า English เห็นชื่อไทย) */
export async function saveCatalogEn(edits: { th: string; en: string }[]) {
  const patch: Record<string, { en: string; manual?: boolean }> = {};
  for (const e of edits) {
    const th = String(e?.th || "").trim();
    if (!th) continue;
    patch[th.slice(0, 2000)] = { en: String(e?.en || "").trim().slice(0, 2000), manual: true };
  }
  if (Object.keys(patch).length) await updateSiteConfig({ textEn: patch });
}
