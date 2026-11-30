/**
 * โน้ตของบ้านต่อ "รอบเข้าพัก" (ไม่ใช่โน้ตรายตัว และไม่ใช่โน้ตลับร้านของน้องแต่ละตัว)
 * เช่น "รอบนี้เจ้าของขอให้ส่งรูปทุกเย็น" "รอบนี้ฝากของเล่นมา 2 ชิ้น"
 * รอบใหม่ของบ้านเดียวกันจะเห็นโน้ตของรอบที่แล้วเป็นป้ายเตือน
 *
 * ไฟล์นี้ใช้ได้ทั้งฝั่งหน้าเว็บและเซิร์ฟเวอร์ (ไม่มีการเรียกฐานข้อมูล)
 */

export type StayNoteEntry = {
  /** id นัด (1 แถวต่อ 1 ตัว) ของรอบนี้ — โน้ตผูกกับทุกตัว จะลบ/เพิ่มน้องในรอบเดิมก็ยังเจอ */
  ids: string[];
  /** วันเริ่มรอบ (เช็คอิน หรือวันอาบน้ำ) YYYY-MM-DD */
  from: string;
  to?: string;
  service?: string;
  text: string;
  updatedAt: string;
};

export type HouseLike = {
  id: string;
  customerId?: string;
  lineUserId?: string;
  customerName: string;
  service?: string;
  date?: string;
  checkin?: string;
  checkout?: string;
};

/** กุญแจบ้าน — ใช้ id ลูกค้าก่อน ไม่มีค่อยใช้ LINE แล้วค่อยชื่อ */
export function houseKeyOf(b: { customerId?: string; lineUserId?: string; customerName: string }) {
  if (b.customerId) return `c:${b.customerId}`;
  if (b.lineUserId) return `l:${b.lineUserId}`;
  return `n:${(b.customerName || "").trim()}`;
}

/** ช่วงวันของรอบ (เช็คอินแรกสุด → เช็คเอาท์ช้าสุด หรือวันอาบน้ำ) */
export function stayRange(group: HouseLike[]) {
  const day = (s?: string) => (s || "").slice(0, 10);
  const starts = group.map((b) => day(b.checkin || b.date)).filter(Boolean).sort();
  const ends = group.map((b) => day(b.checkout)).filter(Boolean).sort();
  return { from: starts[0] || "", to: ends[ends.length - 1] || undefined };
}

/** โน้ตของรอบนี้ + โน้ตล่าสุดของรอบก่อนหน้า (รอบที่เริ่มก่อนรอบนี้ และมีข้อความ) */
export function pickStayNotes(entries: StayNoteEntry[], group: HouseLike[]) {
  const ids = new Set(group.map((b) => b.id));
  const { from } = stayRange(group);
  const current = entries.find((e) => e.ids.some((id) => ids.has(id)));
  const previous = entries
    .filter((e) => e !== current && e.text.trim() && !e.ids.some((id) => ids.has(id)) && e.from && e.from < from)
    .sort((a, b) => b.from.localeCompare(a.from))[0];
  return { current, previous };
}

export function stayNoteWhen(e: Pick<StayNoteEntry, "from" | "to" | "service">) {
  const short = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    if (!y || !m || !d) return iso;
    const months = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
    return `${d} ${months[m - 1]} ${String((y + 543) % 100).padStart(2, "0")}`;
  };
  const range = e.to && e.to !== e.from ? `${short(e.from)} – ${short(e.to)}` : short(e.from);
  return `${e.service === "groom" ? "อาบน้ำ" : "เข้าพัก"} ${range}`;
}
