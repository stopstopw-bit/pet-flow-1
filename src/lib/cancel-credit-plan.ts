/**
 * 🔁 เก็บยอดเป็นเครดิต "บางรายการ" — คิดยอดเครดิตจากรายการที่ติ๊ก (ใช้ได้ทั้งหน้าเว็บและฝั่งเซิร์ฟเวอร์)
 *
 * ลูกค้าบางคนยกเลิกแค่ฝาก หรือแค่อาบน้ำ อีกอย่างยังมาตามเดิม → ร้านติ๊กเฉพาะรายการที่ยกเลิก
 *
 * ยอดเครดิต = ยอดที่ลูกค้าจ่ายจริงของบิล × (ยอดรายการที่ติ๊ก ÷ ยอดรายการทั้งหมด)
 * ส่วนลดทั้งบิล (โปร/คูปอง/แต้ม) จึงถูกหักตามสัดส่วนเอง — ส่วนลดเฉพาะรายการหักอยู่ใน amount แล้ว
 * รอบที่เก็บรายการสุดท้ายที่เหลือ = ยอดจ่ายจริง − ยอดที่เก็บไปแล้ว (รวมทุกรอบตรงกับยอดบิลพอดี ไม่มีเศษหาย)
 *
 * รายการที่เก็บไปแล้วจด creditedAt / creditedAmount ไว้ในบรรทัดของบิล (items เป็น jsonb ไม่ต้องแก้ schema)
 */

export type CreditPlanItem = {
  label: string;
  amount: number;
  creditedAt?: string;
  creditedAmount?: number;
};

/** รายการที่ยังไม่ได้เก็บเป็นเครดิต (ตำแหน่งในบิล) */
export function remainingCreditIndexes(items: CreditPlanItem[] | undefined): number[] {
  return (items || []).map((it, i) => (it.creditedAt ? -1 : i)).filter((i) => i >= 0);
}

/** ยอดที่เก็บเป็นเครดิตไปแล้วจากบิลนี้ (รวมทุกรอบที่เก็บแบบเลือกรายการ) */
export function creditedSoFar(items: CreditPlanItem[] | undefined): number {
  return (items || []).reduce((s, it) => s + (it.creditedAt ? Math.round(it.creditedAmount || 0) : 0), 0);
}

export type CreditPlan = {
  /** ยอดที่จะเข้าเครดิตรอบนี้ */
  amount: number;
  /** ยอดเครดิตที่แบ่งให้แต่ละรายการที่ติ๊ก (index → บาท) */
  perItem: Map<number, number>;
  /** รอบนี้เก็บครบทุกรายการที่เหลือ = ยกเลิกทั้งบิล */
  complete: boolean;
  /** ตำแหน่งรายการที่ติ๊ก (กรองตัวที่เก็บไปแล้ว/ไม่มีอยู่ออกแล้ว) */
  picked: number[];
};

/**
 * คิดยอดเครดิตจากรายการที่ติ๊ก
 * paidTotal = ยอดที่ลูกค้าจ่ายจริงของบิล (บิลปิดแล้ว = total)
 */
export function planCancelCredit(
  items: CreditPlanItem[] | undefined,
  paidTotal: number,
  pickedRaw: number[]
): CreditPlan {
  const list = items || [];
  const remaining = remainingCreditIndexes(list);
  const picked = Array.from(new Set(pickedRaw)).filter((i) => remaining.includes(i)).sort((a, b) => a - b);
  const complete = picked.length > 0 && picked.length === remaining.length;
  const total = Math.max(0, Math.round(paidTotal || 0));
  const already = creditedSoFar(list);
  const gross = list.reduce((s, it) => s + Math.max(0, Number(it.amount) || 0), 0);
  const pickedGross = picked.reduce((s, i) => s + Math.max(0, Number(list[i].amount) || 0), 0);

  let amount: number;
  if (complete) amount = Math.max(0, total - already);
  else if (gross <= 0) amount = 0;
  else amount = Math.min(Math.max(0, total - already), Math.round((total * pickedGross) / gross));

  // แบ่งยอดให้รายการตามสัดส่วน — ตัวสุดท้ายรับเศษ ให้รวมกันเท่ายอดพอดี
  const perItem = new Map<number, number>();
  let left = amount;
  picked.forEach((i, k) => {
    const share =
      k === picked.length - 1
        ? left
        : pickedGross > 0
          ? Math.round((amount * Math.max(0, Number(list[i].amount) || 0)) / pickedGross)
          : 0;
    perItem.set(i, share);
    left -= share;
  });
  return { amount, perItem, complete, picked };
}
