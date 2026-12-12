/**
 * แถมเครดิต Member ตามขั้นโปร (ยกจาก Catcha #344) — ซื้อเครดิตยอดเท่าไหร่ก็ได้ แล้วแถมตามขั้นที่ถึง
 * ขั้นโปร = รายการ "เติมเครดิต" ที่ร้านตั้งเองในขายคอร์ส (ราคา → เครดิตที่ได้) ไม่มีตัวเลขฝังในโค้ด
 * เช่น ร้านตั้ง "จ่าย 10,000 ได้ 11,000" → ลูกค้าจ่าย 13,000 ได้แถม 1,000 = เครดิต 14,000
 * เปิดรายร้านที่ automation.creditAnyAmount (ไม่มีค่า = ปิด เหมือนเดิม)
 */
export type CreditTierOffer = {
  id?: string;
  name?: string;
  kind?: string;
  price?: number;
  /** เครดิตที่ลูกค้าได้ทั้งหมด (ราคา + แถม) */
  creditAmount?: number;
  /** false = โปรลับ — ไม่ใช้เป็นขั้นอัตโนมัติ */
  active?: boolean;
};

export const tierBonus = (o: CreditTierOffer) =>
  Math.max(0, Math.round((o.creditAmount ?? o.price ?? 0) - (o.price || 0)));

/** ขั้นโปรเครดิต เรียงราคาน้อย → มาก (ไม่รวมโปรลับ เว้นแต่ขอ) */
export function creditTiers<T extends CreditTierOffer>(offers: T[], includeSecret = false): T[] {
  return offers
    .filter((o) => o.kind === "credit" && (o.price || 0) > 0 && (includeSecret || o.active !== false))
    .sort((a, b) => (a.price || 0) - (b.price || 0));
}

/** ยอดแถมของเงินที่จ่าย = แถมของขั้นสูงสุดที่ยอดจ่ายถึง (ไม่ถึงขั้นไหน = 0) */
export function creditBonusFor<T extends CreditTierOffer>(paid: number, offers: T[]): { bonus: number; tier?: T } {
  const amount = Math.max(0, Number(paid) || 0);
  let tier: T | undefined;
  for (const o of creditTiers(offers)) {
    if (amount >= (o.price || 0)) tier = o;
  }
  return { bonus: tier ? tierBonus(tier) : 0, tier };
}
