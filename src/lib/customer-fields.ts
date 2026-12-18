/**
 * ข้อมูลลูกค้าเพิ่มเติมที่ร้านตั้งช่องเอง (ตั้งค่า › การ์ด & ฟอร์ม › ฟอร์มสมัครสมาชิก › ช่องเพิ่มเติมของร้าน)
 * เช่น "เลขไอดีกล้องวงจรปิด" — ร้านไหนอยากเก็บอะไรเพิ่มก็เพิ่มช่องเองได้ ไม่ต้องเขียนโค้ดใหม่ทีละร้าน
 * ค่าเก็บที่ตัวลูกค้า customers.extra_fields = { [id ช่อง]: ข้อความ } · ลบช่องทิ้ง ค่าเดิมยังอยู่ในฐานข้อมูล (แค่ไม่โชว์)
 */

export type CustomerField = {
  /** ห้ามเปลี่ยนหลังสร้าง (ค่าของลูกค้าอ้างอิงด้วย id นี้) */
  id: string;
  label: string;
  /** ชื่อช่องภาษาอังกฤษ (ลูกค้าที่เลือก EN เห็น) — ไม่ตั้ง = ใช้ชื่อไทย */
  labelEn?: string;
  /** ถามลูกค้าในฟอร์มสมัครสมาชิก / หน้าข้อมูลของฉัน — ปิด = ร้านกรอกเองในหลังบ้านอย่างเดียว */
  askCustomer?: boolean;
  /** ลูกค้าต้องกรอก (เฉพาะช่องที่ถามลูกค้า) */
  required?: boolean;
  /** ข้อความตัวอย่างในช่อง */
  placeholder?: string;
};

export type CustomerFieldValues = Record<string, string>;

const MAX_FIELDS = 20;
const MAX_VALUE = 300;

/** ช่องที่ร้านตั้งไว้ (ตัดช่องที่ไม่มีชื่อ/ซ้ำทิ้ง) */
export function customerFieldsOf(cfg: { customerFields?: CustomerField[] } | null | undefined): CustomerField[] {
  const seen = new Set<string>();
  return (cfg?.customerFields || [])
    .filter((f) => f && typeof f.id === "string" && f.id && typeof f.label === "string" && f.label.trim())
    .filter((f) => (seen.has(f.id) ? false : (seen.add(f.id), true)))
    .slice(0, MAX_FIELDS);
}

/** ช่องที่ถามลูกค้าในฟอร์มสมัคร / หน้าข้อมูลของฉัน */
export function customerAskedFields(cfg: { customerFields?: CustomerField[] } | null | undefined) {
  return customerFieldsOf(cfg).filter((f) => f.askCustomer);
}

export function fieldLabel(f: CustomerField, locale: "th" | "en" = "th") {
  return (locale === "en" && f.labelEn?.trim()) || f.label.trim();
}

/** อ่านค่าจากแถว DB / body — เก็บเฉพาะข้อความ */
export function parseCustomerFieldValues(v: unknown): CustomerFieldValues | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const out: CustomerFieldValues = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (typeof val !== "string") continue;
    const t = val.trim().slice(0, MAX_VALUE);
    if (t) out[k.slice(0, 60)] = t;
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * รวมค่าที่ส่งมากับค่าเดิม — รับเฉพาะช่องที่ร้านตั้งไว้ (และถ้าเป็นลูกค้าส่งเอง เฉพาะช่องที่ถามลูกค้า)
 * ส่งค่าว่าง = ลบค่าช่องนั้น · ช่องที่ไม่ได้ส่งมา = คงค่าเดิม
 */
export function mergeCustomerFieldValues(
  current: CustomerFieldValues | undefined,
  incoming: unknown,
  fields: CustomerField[]
): CustomerFieldValues | undefined {
  if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) return current;
  const out: CustomerFieldValues = { ...(current || {}) };
  const allowed = new Set(fields.map((f) => f.id));
  for (const [k, val] of Object.entries(incoming as Record<string, unknown>)) {
    if (!allowed.has(k) || typeof val !== "string") continue;
    const t = val.trim().slice(0, MAX_VALUE);
    if (t) out[k] = t;
    else delete out[k];
  }
  return Object.keys(out).length ? out : undefined;
}

/** id ช่องใหม่ — สั้น ไม่ซ้ำ */
export function newCustomerFieldId() {
  return `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

/** บรรทัด "ชื่อช่อง: ค่า" สำหรับแจ้งเตือน Telegram (เฉพาะช่องที่มีค่า) */
export function customerFieldLines(
  fields: CustomerField[],
  values: CustomerFieldValues | undefined
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of fields) {
    const v = values?.[f.id];
    if (v) out[f.label.trim()] = v;
  }
  return out;
}
