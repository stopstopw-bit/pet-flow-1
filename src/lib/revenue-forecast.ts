import { bangkokDateOf } from "./bangkok-date";
import { guessBookingForBill, unbilledBookingGroups } from "./bill-booking-match";
import { isDayCareStay, dayCarePrice } from "./day-care";
import { groomProgram, type GroomProgram } from "./grooming-prices";
import { roomNightPrice } from "./room-board";
import { expandBySegments, type RoomSegment } from "./room-segments";
import { nightsBetweenIso } from "./stay-line";

/**
 * คาดการณ์รายได้เดือนนี้ = เงินเข้าแล้ว + บิลรอชำระ + นัดที่ยังไม่ออกบิล (ราคาประมาณ)
 * ฟังก์ชันล้วน ไม่แตะฐานข้อมูล — หน้าการเงินส่งข้อมูลที่โหลดมาแล้วเข้ามาคำนวณ
 */

export type ForecastInvoice = {
  id: string;
  status: string;
  total: number;
  /** เงินที่เข้าร้านแล้วของบิลนี้ (มัดจำ/จ่ายบางส่วน) จาก /api/invoices */
  moneyIn?: number;
  /** 🔁 ยกเลิกนัดแล้วโยกมัดจำเป็นเครดิต — ไม่ใช่ยอดค้างแล้ว */
  creditClosed?: boolean;
  customerId?: string;
  customerName: string;
  catName: string;
  bookingId?: string;
  createdAt?: string;
  items?: { catName?: string }[];
};

export type ForecastBooking = {
  id: string;
  customerId?: string;
  customerName: string;
  catName: string;
  service: "room" | "groom";
  status: string;
  date?: string;
  time?: string;
  checkin?: string;
  checkout?: string;
  room?: string;
  roomUnit?: number;
  roomSegments?: RoomSegment[];
  groomProgram?: string;
};

export type ForecastRoom = {
  id: string;
  name: string;
  price: number;
  pricing: { cap: number; base: number; extraPrice: number };
};

export type PendingBillRow = {
  id: string;
  customerName: string;
  catName: string;
  /** วันที่ใช้บริการ (วันออกของการพัก / วันอาบน้ำ) หรือวันออกบิลถ้าไม่ได้ผูกนัด */
  due: string;
  /** ยอดที่ยังต้องเก็บ = ยอดบิล − เงินที่เข้าแล้ว */
  outstanding: number;
  /** ค้างมาจากเดือนก่อน */
  carried: boolean;
  /** เงินที่ลูกค้าจ่ายเข้ามาแล้ว (มัดจำ/บางส่วน) — มากกว่า 0 = รอเก็บส่วนที่เหลือ */
  paid: number;
};

export type UnbilledRow = {
  /** id นัดตัวแรกของบ้าน — กดแล้วไปออกบิลจากนัดนี้ */
  bookingId: string;
  customerName: string;
  catNames: string;
  service: "room" | "groom";
  start: string;
  end: string;
  estimate: number;
};

export type RevenueForecast = {
  month: string;
  received: number;
  pending: number;
  pendingBills: PendingBillRow[];
  /** ส่วนที่เหลือของบิลที่จ่ายมัดจำ/บางส่วนแล้ว */
  balanceDue: number;
  /** บิลที่ยังไม่ได้จ่ายเลย (รวมบิลที่รอมัดจำ) */
  unpaidDue: number;
  unbilled: number;
  unbilledRows: UnbilledRow[];
  total: number;
};

const ACTIVE = new Set(["pending", "confirmed", "ready"]);

export function monthBounds(today: string) {
  const [y, m] = today.slice(0, 7).split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const month = today.slice(0, 7);
  return { month, from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}

/** ราคาประมาณของนัดบ้านหนึ่งกลุ่ม — คิดแบบเดียวกับตอนกด "ดึงจากนัด" ในหน้าออกบิล (ไม่รวมค่ารับ-ส่ง) */
export function estimateGroup(
  group: ForecastBooking[],
  rooms: ForecastRoom[],
  programs: GroomProgram[],
  /** % ราคา Day Care ที่ร้านตั้ง (ไม่ใส่ = ครึ่งราคา) */
  dayCarePct?: number
): number {
  let sum = 0;
  const stays = group.filter((g) => g.service === "room");
  if (stays.length) {
    // น้องที่อยู่ห้องเดียวกันรวมเป็นบรรทัดเดียว · ไม่ได้ล็อกเลขห้อง = จัดเต็มห้องละ cap ตัว
    const units = new Map<string, ForecastBooking[]>();
    for (const g of expandBySegments(stays)) {
      const k = `${g.checkin || ""}|${g.checkout || ""}|${g.room || ""}#${g.roomUnit ?? "auto"}`;
      units.set(k, [...(units.get(k) || []), g]);
    }
    for (const [k, cats] of units) {
      const g = cats[0];
      const room = rooms.find((r) => g.room && (r.id === g.room || r.name === g.room)) || rooms[0];
      if (!room) continue;
      const cap = k.endsWith("#auto") ? room.pricing.cap || 1 : cats.length;
      const day = isDayCareStay(g);
      for (let i = 0; i < cats.length; i += cap) {
        const n = Math.min(cap, cats.length - i);
        const night = roomNightPrice(room.price, room.pricing, n);
        sum += day ? dayCarePrice(night, dayCarePct) : night * Math.max(1, nightsBetweenIso(g.checkin || "", g.checkout || ""));
      }
    }
  }
  for (const g of group.filter((x) => x.service === "groom")) {
    const prog = (g.groomProgram && groomProgram(g.groomProgram, programs)) || programs[0];
    // ไม่รู้ขน/ไซส์ล่วงหน้า → ใช้ราคาไซส์ M ของหมวดแรกในโปรแกรม (ราคาจริงอาจต่างได้)
    sum += prog?.breeds[0]?.prices.m || 0;
  }
  return sum;
}

export function forecastMonth(input: {
  today: string;
  /** รายรับที่นับแล้วในเดือนนี้ (หน้าการเงินคิดมาแล้ว ไม่รวมที่ติ๊กไม่นับ) */
  received: number;
  invoices: ForecastInvoice[];
  bookings: ForecastBooking[];
  rooms: ForecastRoom[];
  programs: GroomProgram[];
  dayCarePct?: number;
}): RevenueForecast {
  const { month, from, to } = monthBounds(input.today);
  const byId = new Map(input.bookings.map((b) => [b.id, b]));

  // ── บิลรอชำระ: ใช้บริการภายในเดือนนี้ (หรือค้างมาก่อนหน้า) ──
  const pendingBills: PendingBillRow[] = [];
  for (const inv of input.invoices) {
    if (inv.status === "paid" || inv.creditClosed) continue;
    const paid = Math.max(0, inv.moneyIn || 0);
    const outstanding = Math.max(0, (Number(inv.total) || 0) - paid);
    if (outstanding <= 0) continue;
    const bk = (inv.bookingId && byId.get(inv.bookingId)) || guessBookingForBill(inv, input.bookings);
    const due = (bk ? bk.checkout || bk.date || bk.checkin : "") || (inv.createdAt ? bangkokDateOf(inv.createdAt) : "") || input.today;
    if (due.slice(0, 10) > to) continue; // บิลล่วงหน้าเดือนหน้า ไม่นับในเดือนนี้
    pendingBills.push({
      id: inv.id,
      customerName: inv.customerName,
      catName: inv.catName,
      due: due.slice(0, 10),
      outstanding,
      carried: due.slice(0, 10) < from,
      paid,
    });
  }
  pendingBills.sort((a, b) => a.due.localeCompare(b.due));

  // ── นัดที่ยังไม่ออกบิล ที่จบ (เช็คเอาท์/อาบน้ำ) ภายในเดือนนี้ ──
  const active = input.bookings.filter((b) => ACTIVE.has(b.status));
  const unbilledRows: UnbilledRow[] = [];
  for (const group of unbilledBookingGroups(active, input.invoices)) {
    const g = group[0];
    const start = (g.checkin || g.date || "").slice(0, 10);
    const end = (group.map((x) => x.checkout || x.date || "").sort().pop() || start).slice(0, 10);
    // นับตามวันเช็คเอาท์/วันอาบน้ำ เหมือนบิลรอชำระ — พักข้ามเดือนไปเก็บเงินเดือนหน้า
    if (!start || end < from || end > to) continue;
    const estimate = estimateGroup(group, input.rooms, input.programs, input.dayCarePct);
    if (estimate <= 0) continue;
    unbilledRows.push({
      bookingId: g.id,
      customerName: g.customerName,
      catNames: Array.from(new Set(group.map((x) => x.catName))).join(", "),
      service: group.some((x) => x.service === "room") ? "room" : "groom",
      start,
      end,
      estimate,
    });
  }
  unbilledRows.sort((a, b) => a.start.localeCompare(b.start));

  const pending = pendingBills.reduce((s, r) => s + r.outstanding, 0);
  const unbilled = unbilledRows.reduce((s, r) => s + r.estimate, 0);
  return {
    month,
    received: input.received,
    pending,
    pendingBills,
    balanceDue: pendingBills.filter((b) => b.paid > 0).reduce((s, r) => s + r.outstanding, 0),
    unpaidDue: pendingBills.filter((b) => b.paid <= 0).reduce((s, r) => s + r.outstanding, 0),
    unbilled,
    unbilledRows,
    total: input.received + pending + unbilled,
  };
}
