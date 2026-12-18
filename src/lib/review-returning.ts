/**
 * การ์ดขอรีวิว แยกข้อความลูกค้าเก่า (เคยมาใช้บริการแล้ว) กับลูกค้าใหม่
 * ร้านตั้งข้อความลูกค้าเก่าเองที่ ปรับแต่งการ์ด LINE › ขอรีวิว ("หัวข้อ/เนื้อความ — ลูกค้าเก่า")
 * ไม่ตั้ง = ทุกคนได้ข้อความขอรีวิวแบบเดิม
 */
import type { InvoiceRecord } from "@/lib/invoices-store";
import type { CardStyleConfig } from "@/lib/config-types";

/** ลูกค้าเคยมีบิลที่จ่ายแล้วก่อนรอบนี้ไหม (ไม่นับบิล/นัดของรอบนี้เอง) */
export function hasEarlierPaidVisit(
  invoices: InvoiceRecord[],
  customerId: string | undefined,
  current: { invoiceId?: string; bookingIds?: string[]; before: string }
): boolean {
  if (!customerId || !current.before) return false;
  const skipBookings = new Set(current.bookingIds || []);
  return invoices.some(
    (i) =>
      i.customerId === customerId &&
      i.status === "paid" &&
      !i.deletedAt &&
      i.id !== current.invoiceId &&
      !(i.bookingId && skipBookings.has(i.bookingId)) &&
      (i.createdAt || "") < current.before
  );
}

/** ข้อความลูกค้าเก่าที่ร้านตั้งไว้ — null = ร้านไม่ได้ตั้ง (ใช้ข้อความขอรีวิวเดิม) */
export function returningReviewText(style?: CardStyleConfig): { title: string; body: string } | null {
  const body = style?.texts?.bodyReturning?.trim();
  if (!body) return null;
  return {
    title: style?.texts?.titleReturning?.trim() || "🧡 ขอบคุณที่กลับมาใช้บริการนะคะ",
    body,
  };
}

/** ลูกค้าเก่าแสดงปุ่มรีวิวไหม — ค่าเริ่มต้นไม่แสดง (เขารีวิวไปแล้ว) */
export function returningShowsButton(style?: CardStyleConfig): boolean {
  return style?.show?.returningButton === true;
}
