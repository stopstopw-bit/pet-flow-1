/**
 * รูปโปสเตอร์ของฟอร์มลูกค้า (ยกจาก Catcha #212) — ร้านอัปเอง/ลบ/เรียงได้ในหลังบ้าน (การ์ด & ฟอร์ม)
 * groom/stay: โชว์เป็นหน้าแรกก่อนเริ่มตอบคำถาม (มีปุ่ม "อ่านแล้ว เริ่มกรอกข้อมูลน้อง")
 * register: โชว์ด้านบนฟอร์มสมัครสมาชิก
 * ร้านไม่ตั้ง = ไม่มีรูป เข้าคำถามเลย (ร้านเดิมเหมือนเดิม)
 * groomEn/stayEn/registerEn = ชุดรูปของลูกค้าภาษาอังกฤษ · ไม่ตั้ง = ใช้ชุดไทย
 */
export type FormPosterBaseKey = "groom" | "stay" | "register";
export type FormPosterKey = FormPosterBaseKey | "groomEn" | "stayEn" | "registerEn";

export type FormPostersConfig = Partial<Record<FormPosterKey, string[] | null>>;

function clean(list: unknown): string[] {
  return Array.isArray(list) ? list.filter((s): s is string => typeof s === "string" && !!s.trim()) : [];
}

export function resolveFormPosters(cfg: FormPostersConfig | undefined, key: FormPosterKey): string[] {
  return clean(cfg?.[key]);
}

/** รูปตามภาษาลูกค้า: อังกฤษใช้ชุดอังกฤษถ้าร้านตั้งไว้ ไม่งั้นใช้ชุดไทย */
export function resolveFormPostersFor(
  cfg: FormPostersConfig | undefined,
  key: FormPosterBaseKey,
  locale: string | undefined
): string[] {
  if (locale === "en") {
    const en = clean(cfg?.[`${key}En` as FormPosterKey]);
    if (en.length > 0) return en;
  }
  return resolveFormPosters(cfg, key);
}
