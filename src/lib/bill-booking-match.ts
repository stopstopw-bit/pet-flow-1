import { bangkokDateOf } from "./bangkok-date";
import { groupForBilling } from "./booking-group";

/**
 * จับคู่ "บิล" กับ "นัด" — ใช้ร่วมกันระหว่างหน้าออกบิล (ดึงจากนัด) กับการ์ดคาดการณ์รายได้
 * ให้ทั้งสองที่นับว่านัดไหน "ออกบิลแล้ว" ตรงกันเสมอ
 */

/**
 * เทียบชื่อน้องแบบไม่แคร์ช่องว่าง/อักขระล่องหน — ชื่อไทยที่พิมพ์คนละครั้ง
 * อาจมี zero-width หรือสระเรียงคนละแบบ ทำให้ === ไม่ตรงทั้งที่ตาเห็นเหมือนกัน
 * (เป็นเหตุให้ติ๊กชื่อออกไม่ได้ แล้วชื่อน้องตัวอื่นติดมาในบรรทัดบิล)
 */
export function catKey(name: string): string {
  return name.normalize("NFC").replace(/[\u200B-\u200D\uFEFF\s]/g, "").toLowerCase();
}
export function parseCatNames(v?: string): string[] {
  return (v || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}
const SALE_KINDS = new Set(["package", "product", "freebie"]);
/** บิลที่มีแต่รายการขาย (คอร์ส/เครดิต/สินค้า/ของแถม) ไม่มีค่าบริการเลย */
export function isSaleOnlyBill(inv: { items?: { kind?: string }[] }): boolean {
  const items = inv.items || [];
  return items.length > 0 && items.every((it) => !!it.kind && SALE_KINDS.has(it.kind));
}

/**
 * บิลที่ไม่ได้ผูกนัดไว้ (ออกบิลเอง / ผูกกับนัดที่ปิดไปแล้ว) — เดาว่าเป็นของนัดไหน
 * ลูกค้าคนเดียวกัน + มีชื่อน้องในบิล + วันนัดใกล้วันออกบิลที่สุด (ห่างไม่เกิน 7 วัน)
 * ใช้ทั้งตอนโชว์ "นัดอาบน้ำ …" บนบิล และตอนตัดนัดออกจาก "ดึงจากนัด" ให้สองที่ตรงกันเสมอ
 * (เดิมบิลโชว์ว่าเป็นของนัดนั้น แต่ดึงจากนัดยังขึ้นว่าค้างออกบิล)
 */
export function guessBookingForBill<B extends {
  id: string;
  customerId?: string;
  customerName: string;
  catName: string;
  status: string;
  date?: string;
  checkin?: string;
  checkout?: string;
}>(
  inv: { customerId?: string; customerName: string; catName: string; createdAt?: string; items?: { catName?: string; kind?: string }[] },
  bookings: B[]
): B | undefined {
  // บิลขายของอย่างเดียว (คอร์ส/เครดิต Member/สินค้า/ของแถม) ไม่ใช่ค่าบริการของนัดไหน — ไม่เดาผูกนัด
  if (isSaleOnlyBill(inv)) return undefined;
  const billDay = inv.createdAt ? bangkokDateOf(inv.createdAt) : "";
  if (!billDay) return undefined;
  const cats = new Set(
    [
      ...parseCatNames(inv.catName),
      ...(inv.items || []).flatMap((it) => parseCatNames(it.catName)),
    ].map(catKey)
  );
  if (cats.size === 0) return undefined;
  const dayNum = (d: string) => new Date(`${d}T12:00:00Z`).getTime() / 86400000;
  let best: B | undefined;
  let bestGap = Infinity;
  for (const b of bookings) {
    if (b.status === "cancelled") continue;
    const sameCustomer = inv.customerId
      ? b.customerId === inv.customerId
      : !!inv.customerName && b.customerName === inv.customerName;
    if (!sameCustomer || !cats.has(catKey(b.catName))) continue;
    const start = b.checkin || b.date || "";
    const end = b.checkout || start;
    if (!start) continue;
    const gap =
      billDay < start
        ? dayNum(start) - dayNum(billDay)
        : billDay > end
          ? dayNum(billDay) - dayNum(end)
          : 0;
    if (gap <= 7 && gap < bestGap) {
      best = b;
      bestGap = gap;
    }
  }
  return best;
}

type MatchBooking = {
  id: string;
  customerId?: string;
  customerName: string;
  catName: string;
  status: string;
  service?: string;
  date?: string;
  time?: string;
  checkin?: string;
  checkout?: string;
  room?: string;
};
type MatchInvoice = {
  customerId?: string;
  customerName: string;
  catName: string;
  bookingId?: string;
  createdAt?: string;
  items?: { catName?: string; kind?: string }[];
};

const roomKey = (b: { room?: string; checkin?: string; checkout?: string; date?: string }) =>
  `${b.room || ""}|${(b.checkin || b.date || "").slice(0, 10)}|${(b.checkout || "").slice(0, 10)}`;

/**
 * นัดที่ยังไม่ได้ออกบิล จัดเป็นกลุ่มบ้าน (บ้านเดียวกัน + นัดเดียวกัน = บิลใบเดียว)
 *
 * บิลของบ้านรวมผูกกับ "นัดตัวแรก" ตัวเดียว ถ้าตัดทั้งกลุ่มเมื่อเจอบิลที่จ่ายแล้ว
 * บ้านที่ออกบิลไปแค่บางตัว (พนักงานลบบางแถวออก) จะหายทั้งกลุ่ม อีกหลายตัวออกบิลไม่ได้เลย
 * จึงดูจาก "ชื่อน้องที่ถูกออกบิลไปแล้ว" แทน แล้วเหลือเฉพาะตัวที่ยังไม่ได้ออกบิล
 */
export function unbilledBookingGroups<B extends MatchBooking>(
  bookings: B[],
  invoices: MatchInvoice[],
  /** อาบก่อนกลับที่ออกบิลแยก (บิลค่าห้องปิดไปแล้ว) — ดู separateBathIds */
  separateBaths?: Set<string>
): B[][] {
  const bookingIdSet = new Set(bookings.map((b) => b.id));
  return groupForBilling(bookings, separateBaths)
    .map((group) => {
      const groupIds = new Set(group.map((b) => b.id));
      // ทั้งบิลที่จ่ายแล้วและบิลที่แค่ร่างไว้ (pending) ถือว่า "ออกบิลแล้ว" —
      // ไม่งั้นกดออกบิลจากนัดเดิมซ้ำได้ก่อนบิลแรกจะถูกจ่ายหรือลบทิ้ง
      const billedForGroup = invoices.filter((i) => {
        if (i.bookingId && groupIds.has(i.bookingId)) return true;
        // บิลไม่มีนัดผูก หรือผูกกับนัดที่ไม่อยู่ในลิสต์แล้ว → เดาจากลูกค้า/ชื่อน้อง/วันนัด
        if (i.bookingId && bookingIdSet.has(i.bookingId)) return false;
        const guess = guessBookingForBill(i, bookings);
        return !!guess && groupIds.has(guess.id);
      });
      if (billedForGroup.length === 0) return group;
      // บิลเก่าที่ยังไม่มีชื่อน้องรายรายการ → ถือว่าคุมแค่น้องหลักของบิลนั้น (ปลอดภัยกว่าซ่อนเกิน)
      const billedCats = new Set(
        billedForGroup.flatMap((i) => {
          // 1 รายการใส่ชื่อน้องได้หลายตัว (คั่นด้วย ",") → ต้องแตกออกให้ครบ
          const perItem = (i.items || []).flatMap((it) => parseCatNames(it.catName));
          return (perItem.length ? perItem : parseCatNames(i.catName)).map(catKey);
        })
      );
      // นัดที่บิลผูกไว้ตรงๆ ก็ถือว่าออกบิลแล้ว ไม่ว่าชื่อน้องบนบิลจะเป็นใคร
      const billedIds = new Set(billedForGroup.map((i) => i.bookingId));
      const isBilled = (b: B) => billedCats.has(catKey(b.catName)) || billedIds.has(b.id);
      // ค่าห้องคิดเป็นรายห้อง ไม่ใช่รายตัว — น้องที่นอนห้องเดียวกัน วันเข้า-ออกเดียวกัน กับตัวที่ออกบิลแล้ว
      // ถือว่าออกบิลแล้วด้วย (บิลมักลงชื่อแค่บางตัวในห้อง แล้วตัวที่เหลือค้างอยู่ใน "ดึงจากนัด"/คาดการณ์)
      const billedRooms = new Set(
        group.filter((b) => b.service === "room" && isBilled(b)).map(roomKey)
      );
      return group.filter((b) => !isBilled(b) && !(b.service === "room" && billedRooms.has(roomKey(b))));
    })
    .filter((group) => group.length > 0);
}
