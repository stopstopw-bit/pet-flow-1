/**
 * รูปที่ส่งไปพร้อมการ์ดขอแบบสอบถามทาง LINE (ยกจาก Catcha #305) — ร้านตั้งเองใน การ์ด & ฟอร์ม › การ์ดรวมขอข้อมูล
 * - stay: เมื่อการ์ดขอ "ข้อมูลก่อนเข้าพัก"
 * - stayBath: แทน stay เมื่อนัดเข้าพักนั้นมีอาบน้ำก่อนกลับบ้าน (ไม่ส่งรูปอาบน้ำซ้ำ)
 * - groom: เมื่อการ์ดขอ "ประวัติก่อนอาบน้ำ"
 * ร้านไม่ตั้ง = ไม่ส่งรูป (ร้านเดิมทำงานเหมือนเดิม) · ลูกค้าที่ตอบแล้วไม่ถูกขอซ้ำ จึงไม่ได้รูปซ้ำ
 */
import type { CardStyleConfig } from "@/lib/config-types";

export type IntakeImageKey = "stay" | "stayBath" | "groom";

/** LINE ส่งได้ 5 ข้อความต่อครั้ง — รูปไม่ควรแย่งที่การ์ด (ต่อแบบสอบถาม) */
export const MAX_INTAKE_CARD_IMAGES = 2;

function images(style: CardStyleConfig | undefined, key: IntakeImageKey): object[] {
  const list = style?.images?.[key];
  if (!Array.isArray(list)) return [];
  return list
    .filter((u): u is string => typeof u === "string" && /^https:\/\//i.test(u.trim())) // LINE รับเฉพาะ https
    .slice(0, MAX_INTAKE_CARD_IMAGES)
    .map((u) => ({ type: "image", originalContentUrl: u.trim(), previewImageUrl: u.trim() }));
}

/** ข้อความรูปภาพ LINE ที่ต้องส่งก่อนการ์ดขอข้อมูล (ว่าง = ไม่ต้องส่งรูป) */
export function intakeImageMessages(
  cfg: { cards?: Record<string, CardStyleConfig> } | undefined,
  entries: { kind: string }[],
  /** นัดเข้าพักนี้มีอาบน้ำก่อนกลับบ้าน (ดู inStayBathText) */
  opts?: { withBath?: boolean }
): object[] {
  const style = cfg?.cards?.intake;
  const stay = entries.some((e) => e.kind === "stayInfo");
  const bath = entries.some((e) => e.kind === "info");
  return [
    ...(stay ? images(style, opts?.withBath ? "stayBath" : "stay") : []),
    ...(bath && !(opts?.withBath && stay) ? images(style, "groom") : []),
  ];
}
