/**
 * เลื่อนวัน / ต่อคืน ของนัด "ทั้งบ้าน" ในครั้งเดียว + ปรับบิลให้ตรงกับจำนวนคืนจริง
 *
 * หลักคิด: 1 การเข้าพัก = บิลหลักใบเดียว
 * - บิลยังไม่ปิด → แก้จำนวนคืนในบิลเดิม (ยอดรวมคำนวณใหม่ ส่วนลดเดิมยังอยู่)
 * - บิลปิดจ่ายไปแล้ว แล้วลูกค้าอยู่ต่อ → ออก "บิลส่วนต่อคืน" เฉพาะคืนที่เพิ่ม ผูกกับนัดเดิม
 *   (บิลที่ปิดแล้วแก้ยอดไม่ได้ เพราะรายรับ/แต้ม/ประวัติบริการลงไปแล้ว)
 * - ไม่คิดเงินซ้ำ: นับคืนที่อยู่ในบิลที่ปิดแล้วก่อน บิลค้างหรือบิลใหม่จะคิดเฉพาะคืนที่ยังไม่ได้เก็บ
 */
import {
  getBooking,
  listBookingsByCustomerName,
  updateBooking,
  type StoredBooking,
} from "./bookings-store";
import { bookingGroupKey } from "./booking-group";
import {
  createInvoice,
  listInvoicesForBookings,
  markInvoicePaid,
  updateInvoice,
  type InvoiceItem,
  type InvoiceRecord,
} from "./invoices-store";
import { addDaysIso, extensionNote, isRoomLine, roomLineLabel, splitRoomLabel } from "./stay-line";
import { splitSeasonTag } from "./room-seasons";
import { normalizeLineDiscount, stripDiscountTag } from "./line-discount";
import { shiftRoomSegments, staySegments } from "./room-segments";
import { getSiteConfig } from "./config-store";

export type DatePatch = {
  date?: string;
  time?: string;
  checkin?: string;
  checkout?: string;
};

export type InvoiceSyncResult =
  | { kind: "none" }
  | { kind: "updated"; invoiceId: string; nights: number; total: number }
  | { kind: "created_extra"; invoiceId: string; nights: number; total: number }
  | { kind: "warn"; message: string };

const DAY = 86_400_000;

export function nightsBetween(checkin?: string, checkout?: string): number {
  if (!checkin || !checkout) return 0;
  const a = Date.parse(`${checkin.slice(0, 10)}T12:00:00Z`);
  const b = Date.parse(`${checkout.slice(0, 10)}T12:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(0, Math.round((b - a) / DAY));
}

/** น้องตัวอื่นในบ้านที่มา "นัดเดียวกัน" (ลูกค้าเดียวกัน บริการเดียวกัน วันเวลาเดียวกันทุกช่อง) */
export async function findGroupSiblings(b: StoredBooking): Promise<StoredBooking[]> {
  const key = bookingGroupKey(b);
  const all = await listBookingsByCustomerName(b.customerName);
  return all.filter(
    (x) => x.id !== b.id && x.status !== "cancelled" && bookingGroupKey(x) === key
  );
}

/** บิลมีบรรทัดห้องคนละฤดูปนกันไหม */
function hasMixedSeasons(inv: InvoiceRecord): boolean {
  const seasons = new Set(
    (inv.items || [])
      .filter(isRoomLine)
      .map((it) => splitSeasonTag(splitRoomLabel(stripDiscountTag(it.label)).base).season || "")
  );
  return seasons.size > 1;
}

/** จำนวนคืนที่บิลนี้คิดไว้ — บิลบ้านหลายตัวมีบรรทัดห้องต่อตัว ใช้บรรทัดที่คืนมากสุด */
function billedNights(inv: InvoiceRecord): number {
  return (inv.items || [])
    .filter(isRoomLine)
    .reduce((m, it) => Math.max(m, Math.round(Number(it.qty) || 1)), 0);
}

/**
 * เปลี่ยนจำนวนคืนของบรรทัดห้องพัก — ราคาต่อคืนเดิม แก้ "× N คืน" ในชื่อรายการให้ตรง
 * note = ช่วงวันที่ของบิลนี้ (บิลพักต่อ) — ไม่ใส่ = ไม่มีหมายเหตุ
 */
function withNights(
  items: InvoiceItem[],
  nights: number,
  note?: string,
  /** บิลใหม่สำหรับคืนที่เพิ่ม — ไม่ยกส่วนลดแบบบาทของบิลเดิมมา (ส่วนลด % ยังคิดต่อ) */
  newBill = false
): InvoiceItem[] {
  return items.map((it) => {
    if (!isRoomLine(it)) return it;
    const qty = Math.max(1, Math.round(Number(it.qty) || 1));
    // บรรทัดที่มีส่วนลด: unitAmount = ราคาก่อนลดอยู่แล้ว (บิลเก่าไม่มี unitAmount ถึงจะถอดจากยอด)
    const unit = Math.round(Number(it.unitAmount ?? it.amount / qty) || 0);
    const { base } = splitRoomLabel(stripDiscountTag(it.label));
    // ส่วนลดเฉพาะบรรทัดติดไปด้วย — เมื่อก่อนคิดใหม่เป็นราคาเต็ม ส่วนลดหายตอนเลื่อนวัน/ต่อคืน
    const discount = newBill ? undefined : (it.discount ?? (it.discountPercent ? undefined : unit * qty - it.amount));
    return normalizeLineDiscount({
      ...it,
      kind: "room" as const,
      qty: nights,
      unitAmount: unit,
      amount: unit * nights,
      discount: discount && discount > 0 ? discount : undefined,
      label: roomLineLabel(base, nights, note),
    });
  });
}

/**
 * นัดที่ย้ายห้องกลางทาง: บิลมีบรรทัดห้องหลายห้อง (ห้องละช่วง) คิดคืนรวมแบบนัดปกติไม่ได้
 * ทำให้อัตโนมัติเฉพาะ "ต่อคืน" (คืนที่เพิ่มอยู่ห้องสุดท้าย) กับ "เลื่อนทั้งช่วง" (คืนเท่าเดิม)
 * นอกนั้นเตือนให้ร้านเช็กบิลเอง
 */
export type SegmentedStay = {
  /** ชื่อรายการห้องของช่วงสุดท้าย เช่น "ห้อง Mid Cozy" */
  lastRoomLabel: string;
  /** เลื่อนทั้งช่วง จำนวนคืนแต่ละห้องเท่าเดิม */
  shifted: boolean;
};

async function syncSegmentedInvoice(
  paid: InvoiceRecord[],
  pending: InvoiceRecord[],
  checkout: string,
  extendFrom: string | undefined,
  seg: SegmentedStay
): Promise<InvoiceSyncResult> {
  if (seg.shifted) return { kind: "none" };
  const extra = extendFrom ? nightsBetween(extendFrom, checkout) : 0;
  const isLast = (it: InvoiceItem) =>
    isRoomLine(it) && splitRoomLabel(stripDiscountTag(it.label)).base === seg.lastRoomLabel;
  const manual = {
    kind: "warn" as const,
    message: "นัดนี้ย้ายห้องกลางทาง — เช็กจำนวนคืนของแต่ละห้องในบิลเองนะ",
  };
  if (extra <= 0 || pending.length > 1) return manual;
  const open = pending[0];
  if (open?.packageId) {
    return { kind: "warn", message: "บิลนี้ใช้คอร์สหักคืน — แก้จำนวนคืนในบิลเองนะ (ระบบไม่เปลี่ยนการหักคอร์สให้)" };
  }
  if (open) {
    const lines = open.items.filter(isLast);
    if (lines.length === 0) return manual;
    // บิลพักต่อรอบก่อน (มีแต่ห้องสุดท้าย) หรือบิลหลักที่ยังไม่จ่าย → ต่อคืนเฉพาะห้องสุดท้าย
    const total = Math.round(Number(lines[0].qty) || 1) + extra;
    const onlyLast = open.items.filter(isRoomLine).every(isLast);
    const note = onlyLast && paid.length > 0 ? extensionNote(addDaysIso(checkout, -total), checkout) : undefined;
    const items = open.items.map((it) => (isLast(it) ? withNights([it], total, note)[0] : it));
    const res = await updateInvoice(open.id, { items });
    if (!res.ok) return { kind: "warn", message: "แก้บิลไม่สำเร็จ" };
    return { kind: "updated", invoiceId: open.id, nights: total, total: res.invoice.total };
  }
  const last = paid[paid.length - 1];
  const roomItems = last?.items.filter(isLast) || [];
  if (roomItems.length === 0) return manual;
  const created = await createExtraNightsInvoice(last, withNights(roomItems, extra, extensionNote(extendFrom!, checkout), true));
  return { kind: "created_extra", invoiceId: created.id, nights: extra, total: created.total };
}

/**
 * ออกบิลคืนที่ต่อ (หลังบิลก่อนหน้าปิดแล้ว) — ถ้าบิลก่อนหน้าหักคอร์สคืนไว้ ให้หักคืนที่ต่อจากคอร์สเดิมต่อเลย
 * (ลูกค้ามีคอร์สอยู่แล้ว ไม่ควรต้องจ่ายเงิน/ไปแก้บิลเอง) · คอร์สเหลือไม่พอ = หักเท่าที่เหลือ ส่วนเกินคิดเงินปกติ
 * หักครบจนยอด 0 → ปิดบิลแบบ "หักจากคอร์ส" ให้เลย
 */
async function createExtraNightsInvoice(last: InvoiceRecord, items: InvoiceItem[]) {
  let packageId: string | undefined;
  let units = 0;
  let cover = 0;
  if (last.packageId) {
    const { getPackage, consumePackage } = await import("./packages-store");
    const pk = await getPackage(last.packageId).catch(() => undefined);
    const left = pk && pk.status === "active" && pk.unit === "night" ? pk.totalUses - pk.usedUses : 0;
    if (pk && left > 0) {
      // คอร์สผูกห้อง — หักได้แค่คืนของห้องนั้น
      const lines = items.filter(
        (it) => isRoomLine(it) && (!pk.roomLabel || String(it.label).includes(pk.roomLabel))
      );
      for (const it of lines) {
        const qty = Math.max(1, Math.round(Number(it.qty) || 1));
        const take = Math.min(qty, left - units);
        if (take <= 0) break;
        units += take;
        cover += Math.round((it.amount / qty) * take);
      }
      if (units > 0) {
        const used = await consumePackage(pk.id, units).catch(() => null);
        if (used?.ok) packageId = pk.id;
      }
    }
  }
  const created = await createInvoice({
    customerId: last.customerId,
    lineUserId: last.lineUserId,
    customerName: last.customerName,
    catName: last.catName,
    items,
    bookingId: last.bookingId,
    ...(packageId ? { packageId, packageUnits: units, extraDiscount: cover } : {}),
  });
  if (packageId && created.total <= 0) {
    await markInvoicePaid(created.id, "package").catch(() => undefined);
  }
  return created;
}

/** ปรับบิลของนัดนี้ให้ตรงกับจำนวนคืนจริงหลังเลื่อนวัน/ต่อคืน */
export async function syncStayInvoice(
  bookingIds: string[],
  checkin: string,
  checkout: string,
  /** วันออกเดิม เมื่อเป็นการ "ต่อคืน" (วันเข้าเท่าเดิม วันออกเลื่อนออกไป) */
  extendFrom?: string,
  /** นัดนี้ย้ายห้องกลางทาง */
  segmented?: SegmentedStay,
  /** วันเข้าเดิม เมื่อเป็นการ "ต่อคืนก่อนวันเข้า" (ลูกค้ามาก่อน วันออกเท่าเดิม) */
  extendBefore?: string
): Promise<InvoiceSyncResult> {
  const nights = nightsBetween(checkin, checkout);
  if (nights <= 0) return { kind: "none" };

  const invoices = (await listInvoicesForBookings(bookingIds)).filter(
    (inv) => billedNights(inv) > 0
  );
  if (invoices.length === 0) return { kind: "none" }; // ยังไม่ออกบิล — ออกทีหลังจะดึงคืนใหม่เอง

  const paid = invoices.filter((i) => i.status === "paid");
  const pending = invoices.filter((i) => i.status !== "paid");
  if (segmented) return syncSegmentedInvoice(paid, pending, checkout, extendFrom, segmented);
  // บิลที่แยกค่าห้องตาม Low/High season (พักคร่อมสองฤดู) — คืนที่เปลี่ยนอยู่ฤดูไหน ระบบเดาไม่ได้
  if (invoices.some(hasMixedSeasons)) {
    return {
      kind: "warn",
      message: "บิลนี้แยกค่าห้องตาม Low/High season — แก้จำนวนคืนของแต่ละฤดูในบิลเองนะ",
    };
  }

  // ลูกค้ามาก่อนวันเข้าเดิม หลังจ่ายบิลแล้ว → ออกบิลใหม่เฉพาะ "วันเข้าใหม่ → วันเข้าเดิม"
  // (บิลยังไม่จ่าย → ไปทางปกติด้านล่าง แก้บิลเดิมเป็นจำนวนคืนทั้งหมด)
  const before = extendBefore ? nightsBetween(checkin, extendBefore) : 0;
  if (before > 0 && paid.length > 0) {
    const last = paid[paid.length - 1];
    const roomItems = last.items.filter(isRoomLine);
    const created = await createExtraNightsInvoice(
      last,
      withNights(roomItems, before, extensionNote(checkin, extendBefore!), true)
    );
    return { kind: "created_extra", invoiceId: created.id, nights: before, total: created.total };
  }

  // ต่อคืนหลังจ่ายรอบแรกแล้ว → คิดเฉพาะ "วันออกเดิม → วันออกใหม่" ตรงๆ
  // ไม่ย้อนนับจากวันเข้าพักแรกแล้วหักคืนที่จ่าย (นับคืนจากบิลเก่าพลาดได้ เช่นบิลที่เคยเปิดแก้
  // หรือบิลที่ผูกกับน้องอีกตัว แล้วบิลใหม่จะเบิ้ลคืนที่จ่ายไปแล้ว)
  const extra = extendFrom ? nightsBetween(extendFrom, checkout) : 0;
  if (extra > 0 && paid.length > 0 && pending.length <= 1) {
    const open = pending[0];
    if (open?.packageId) {
      return {
        kind: "warn",
        message: "บิลนี้ใช้คอร์สหักคืน — แก้จำนวนคืนในบิลเองนะ (ระบบไม่เปลี่ยนการหักคอร์สให้)",
      };
    }
    if (open) {
      // บิลพักต่อรอบก่อนยังไม่จ่าย → ต่อช่วงเดิมออกไปอีก
      const total = billedNights(open) + extra;
      const res = await updateInvoice(open.id, {
        items: withNights(open.items, total, extensionNote(addDaysIso(checkout, -total), checkout)),
      });
      if (!res.ok) return { kind: "warn", message: "แก้บิลไม่สำเร็จ" };
      return { kind: "updated", invoiceId: open.id, nights: total, total: res.invoice.total };
    }
    const last = paid[paid.length - 1];
    const created = await createExtraNightsInvoice(last, withNights(last.items.filter(isRoomLine), extra, extensionNote(extendFrom!, checkout), true));
    return { kind: "created_extra", invoiceId: created.id, nights: extra, total: created.total };
  }
  const paidNights = paid.reduce((s, i) => s + billedNights(i), 0);
  const stillDue = nights - paidNights;
  // คืนที่ยังไม่ได้เก็บ = ตั้งแต่ "วันออกของรอบที่จ่ายแล้ว" ถึงวันออกใหม่ — ไม่ใช่ตั้งแต่วันเข้าพักแรก
  const dueFrom = addDaysIso(checkin, paidNights);
  const note = paidNights > 0 ? extensionNote(dueFrom, checkout) : undefined;

  if (pending.length > 1) {
    return {
      kind: "warn",
      message: `นัดนี้มีบิลค้าง ${pending.length} ใบ ระบบไม่แก้ให้อัตโนมัติ — เช็กแล้วรวมให้เหลือใบเดียวก่อน`,
    };
  }

  const open = pending[0];
  if (open) {
    if (open.packageId) {
      return {
        kind: "warn",
        message: "บิลนี้ใช้คอร์สหักคืน — แก้จำนวนคืนในบิลเองนะ (ระบบไม่เปลี่ยนการหักคอร์สให้)",
      };
    }
    if (stillDue <= 0) {
      return {
        kind: "warn",
        message: `บิลที่ปิดแล้วคิดไปครบ ${paidNights} คืนแล้ว แต่ยังมีบิลค้างอีกใบ — เช็กว่าควรลบบิลค้างไหม`,
      };
    }
    const sameLabel = open.items.filter(isRoomLine).every((it) => !note || stripDiscountTag(it.label).endsWith(note));
    if (billedNights(open) === stillDue && sameLabel) return { kind: "none" };
    const res = await updateInvoice(open.id, {
      items: withNights(open.items, stillDue, note),
    });
    if (!res.ok) return { kind: "warn", message: "แก้บิลไม่สำเร็จ" };
    return { kind: "updated", invoiceId: open.id, nights: stillDue, total: res.invoice.total };
  }

  // บิลปิดหมดแล้ว
  if (stillDue < 0) {
    return {
      kind: "warn",
      message: `บิลที่ปิดแล้วคิดไป ${paidNights} คืน แต่พักจริง ${nights} คืน — เก็บเกิน ${-stillDue} คืน ต้องคืนเงิน/ทำเครดิตให้ลูกค้าเอง`,
    };
  }
  if (stillDue === 0) return { kind: "none" };

  // ลูกค้าอยู่ต่อหลังปิดบิลแล้ว → ออกบิลเฉพาะคืนที่เพิ่ม ราคาต่อคืนตามบิลล่าสุด
  const last = paid[paid.length - 1];
  const roomItems = last.items.filter(isRoomLine);
  const created = await createExtraNightsInvoice(last, withNights(roomItems, stillDue, note, true));
  return { kind: "created_extra", invoiceId: created.id, nights: stillDue, total: created.total };
}

/**
 * เลื่อนวัน/ต่อคืนให้ทุกตัวในบ้านที่มานัดเดียวกัน แล้วปรับบิลครั้งเดียว
 * (เมื่อก่อนหน้าเว็บยิงแก้ทีละตัว — ถ้าตัวไหนพลาดวันจะไม่ตรงกัน และหน้าลูกค้าไม่มีให้เลือกทั้งบ้านเลย)
 */
export async function rescheduleGroup(
  bookingId: string,
  patch: DatePatch,
  applyToGroup: boolean
) {
  const host = await getBooking(bookingId);
  if (!host) return { ok: false as const, error: "not_found" };

  // หาน้องในบ้านจากข้อมูล "ก่อนแก้" — แก้แล้วกุญแจกลุ่มจะเปลี่ยน หาไม่เจอ
  const siblings = applyToGroup ? await findGroupSiblings(host) : [];
  const ids = [host.id, ...siblings.map((s) => s.id)];

  const updated: StoredBooking[] = [];
  const before = [host, ...siblings];
  for (const id of ids) {
    const old = before.find((x) => x.id === id);
    // ย้ายห้องกลางทาง: วันย้ายขยับตามการเลื่อนวัน (ต่อคืน = ห้องสุดท้ายยาวขึ้น)
    const segs = old?.roomSegments?.length
      ? { roomSegments: shiftRoomSegments(old.roomSegments, old, { ...old, ...patch }) }
      : {};
    const u = await updateBooking(id, { ...patch, ...segs });
    if (u) updated.push(u);
  }

  let invoice: InvoiceSyncResult = { kind: "none" };
  const h = updated[0];
  if (h && h.service === "room" && h.checkin && h.checkout) {
    // วันเข้าเท่าเดิม แต่วันออกเลื่อนออกไป = ต่อคืน → บิลพักต่อคิดจากวันออกเดิม
    const oldOut = host.checkout?.slice(0, 10);
    const extendFrom =
      host.checkin?.slice(0, 10) === h.checkin.slice(0, 10) && oldOut && oldOut < h.checkout.slice(0, 10)
        ? oldOut
        : undefined;
    let segmented: SegmentedStay | undefined;
    if (host.roomSegments?.length) {
      const pieces = staySegments(h);
      const lastRoom = pieces[pieces.length - 1]?.room;
      const name = ((await getSiteConfig()).rooms || []).find((r) => r.id === lastRoom)?.name || lastRoom;
      const nightsOf = (b: StoredBooking) => staySegments(b).map((p) => nightsBetween(p.checkin, p.checkout)).join(",");
      segmented = {
        lastRoomLabel: `ห้อง ${name}`,
        shifted: !extendFrom && nightsOf(host) === nightsOf(h) && staySegments(host).length === pieces.length,
      };
    }
    // วันออกเท่าเดิม แต่วันเข้าเร็วขึ้น = ลูกค้ามาก่อน → บิลเพิ่มคิดจากวันเข้าใหม่ถึงวันเข้าเดิม
    const oldIn = host.checkin?.slice(0, 10);
    const extendBefore =
      !extendFrom && oldOut === h.checkout.slice(0, 10) && oldIn && h.checkin.slice(0, 10) < oldIn
        ? oldIn
        : undefined;
    invoice = await syncStayInvoice(ids, h.checkin, h.checkout, extendFrom, segmented, extendBefore);
  }
  return { ok: true as const, updated, invoice, movedCount: updated.length };
}
