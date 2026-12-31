import { otherKey } from "./groom-form";

/**
 * "การดูแลเหมือนน้องอีกตัวในบ้าน" — ฟอร์มข้อมูลน้องก่อนเข้าพัก (รวมส่วนอาบก่อนกลับของฟอร์มรวม)
 * ลูกค้าแตะชื่อน้องอีกตัวในบ้าน → คัดลอกคำตอบหมวดการดูแลให้ ไม่ต้องกรอกซ้ำ (แก้รายตัวต่อได้)
 *
 * เปิด/ปิด: ฟีเจอร์ "sameCare" — ไม่ได้ตั้ง = เปิด (ร้าน bootstrap = ปิดไว้ก่อน) ร้านปิด/เปิดเองที่ ตั้งค่า › เปิด/ปิดฟีเจอร์ หรือหน้า การ์ด LINE › ฟอร์มก่อนเข้าพัก
 * ข้อไหนคัดลอกได้: config.sameCare.keys / bathKeys (ร้านติ๊กเองในหลังบ้าน) — ไม่ตั้ง = ค่าเริ่มต้นด้านล่าง
 */
export type SameCareConfig = {
  /** key คำถามฟอร์มก่อนเข้าพักที่คัดลอกได้ */
  keys?: string[];
  /** key คำถามส่วนอาบน้ำของฟอร์มรวม (เข้าพัก + อาบก่อนกลับ) ที่คัดลอกได้ */
  bathKeys?: string[];
};

/**
 * ค่าเริ่มต้น — เรื่องกิน/นิสัย/ของใช้ ที่บ้านเดียวกันมักเหมือนกัน
 * ไม่คัดลอก: วัคซีน, โรคประจำตัว/ยา (เฉพาะตัว ต้องให้ลูกค้าตอบเองทุกตัว)
 */
export const SAME_CARE_DEFAULT_KEYS = ["food", "meals", "snacks", "likes", "dislikes", "withOthers", "litter", "note"];

/** ส่วนอาบน้ำ: ค่าเริ่มต้นไม่คัดลอกเลย (นิสัยตอนอาบ น้ำหนัก โรคหัวใจ การไถขน เป็นเรื่องรายตัว) — ร้านติ๊กเพิ่มเองได้ */
export const SAME_CARE_DEFAULT_BATH_KEYS: string[] = [];

/** ห้ามคัดลอกเด็ดขาด ไม่ว่าร้านจะติ๊กหรือไม่ — น้ำหนักคนละตัวไม่เท่ากัน */
// น้ำหนัก / ติดสัด = เรื่องเฉพาะตัว ไม่คัดลอกจากน้องตัวอื่น
export const SAME_CARE_NEVER = ["weight", "heat"];

export function sameCareKeys(cfg?: SameCareConfig | null): string[] {
  return (cfg?.keys ?? SAME_CARE_DEFAULT_KEYS).filter((k) => !SAME_CARE_NEVER.includes(k));
}

export function sameCareBathKeys(cfg?: SameCareConfig | null): string[] {
  return (cfg?.bathKeys ?? SAME_CARE_DEFAULT_BATH_KEYS).filter((k) => !SAME_CARE_NEVER.includes(k));
}

/** มีคำตอบจริงไหม (ว่าง/เลือกไม่มี = ไม่มี) */
export function hasAnswer(v: unknown): boolean {
  return Array.isArray(v) ? v.length > 0 : String(v ?? "").trim() !== "";
}

/**
 * เลือกเฉพาะคำตอบที่คัดลอกได้จากคำตอบเดิมของน้องอีกตัว (รวมช่องพิมพ์เอง "อื่นๆ" ของข้อนั้น)
 * keys = ข้อที่ร้านอนุญาตให้คัดลอก · ฟอร์มปลายทางใส่เฉพาะข้อที่มีในฟอร์มของตัวนั้น (หมา/แมวคนละชุด)
 */
export function pickSameCare(
  keys: string[],
  answers: Record<string, unknown> | null | undefined
): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  if (!answers) return out;
  for (const key of keys) {
    if (SAME_CARE_NEVER.includes(key)) continue;
    const v = answers[key];
    if (!hasAnswer(v)) continue;
    out[key] = Array.isArray(v) ? v.map(String) : String(v);
    const ok = otherKey(key);
    if (typeof answers[ok] === "string") out[ok] = answers[ok] as string;
  }
  return out;
}

/** น้องอีกตัวในบ้านที่เคยกรอกไว้แล้ว (ส่งให้ฟอร์มเลือก "เหมือนน้อง…") — เฉพาะข้อที่คัดลอกได้ */
export type SameCareSibling = {
  id: string;
  name: string;
  /** คำตอบฟอร์มก่อนเข้าพัก */
  answers: Record<string, string | string[]>;
  /** คำตอบส่วนอาบน้ำ (จากประวัติอาบน้ำ) — key ไม่มี prefix */
  bath: Record<string, string | string[]>;
};

function parseJson(s?: string | null): Record<string, unknown> | null {
  if (!s) return null;
  try {
    const v = JSON.parse(s);
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function householdSameCare(
  cats: { id: string; name: string; stayInfo?: string; groomHealthInfo?: string }[],
  exceptCatId: string | undefined,
  cfg?: SameCareConfig | null
): SameCareSibling[] {
  const keys = sameCareKeys(cfg);
  const bathKeys = sameCareBathKeys(cfg);
  return cats
    .filter((c) => c.id !== exceptCatId)
    .map((c) => ({
      id: c.id,
      name: c.name,
      answers: pickSameCare(keys, parseJson(c.stayInfo)),
      bath: pickSameCare(bathKeys, parseJson(c.groomHealthInfo)),
    }))
    .filter((s) => Object.keys(s.answers).length > 0 || Object.keys(s.bath).length > 0);
}
