/**
 * 🔁 ยกเลิกนัด เก็บยอดเป็นเครดิต — กดครั้งเดียวจบ
 *
 * ลูกค้าจ่ายบิลไปแล้วแต่มาไม่ได้ → ไม่คืนเงินสด แต่เก็บยอดไว้เป็นเครดิต Member ใช้ครั้งหน้า
 * เมื่อก่อนพนักงานต้องทำ 3 ขั้น (ยกเลิกนัด → ไปหน้าลูกค้า → เติมเครดิตเองแล้วเลือกประเภท)
 * ลืมเลือกประเภทหรือกรอกยอดผิดได้ และถ้าเติมแบบปกติ รายรับ + แต้มจะเบิ้ลจากเงินก้อนเดียว
 *
 * เงินก้อนเดียวไหลแบบนี้:
 *   จ่ายบิล 5,000        → รายได้ +5,000 · แต้ม +50 · เครดิต 0
 *   ยกเลิกนัด → 🔁        → รายได้ไม่เพิ่ม · แต้มไม่เพิ่ม · เครดิต +5,000
 *   ใช้เครดิตจ่ายบิลใหม่   → รายได้ไม่เพิ่ม · แต้มไม่เพิ่ม · เครดิต −5,000
 *
 * บิลเดิมคงสถานะ "จ่ายแล้ว" ไว้ (รายรับเดือนนั้นยังถูกต้อง) — "ยกเลิกการชำระ" ใช้เฉพาะคืนเงินสดจริง
 *
 * บิลที่ยังไม่ปิดแต่รับมัดจำ/จ่ายบางส่วนมาแล้ว ก็โยกได้ — เก็บเป็นเครดิตเท่ายอดที่รับมาจริง
 * แล้วบิลนั้นห้ามรับเงินเพิ่มอีก (กันเก็บเงินซ้ำจากนัดที่ยกเลิกไปแล้ว)
 */
import {
  cancelBooking,
  getBooking,
  listBookingsByCustomerName,
  type StoredBooking,
} from "./bookings-store";
import { bookingCalendarPayload, deleteCalendarEvent, updateCalendarEvent } from "./calendar";
import { findCancelCreditTopup, getCustomer, topupMemberCredit } from "./customers-store";
import {
  getInvoice,
  listInvoicesForBookings,
  setInvoiceItemsCredited,
  type InvoiceItem,
  type InvoiceRecord,
} from "./invoices-store";
import { findGroupSiblings } from "./stay-sync";
import { isRoomLine } from "./stay-line";
import { stayForGroom } from "./booking-group";
import { planCancelCredit, remainingCreditIndexes } from "./cancel-credit-plan";

export type CancelToCreditResult =
  | {
      ok: true;
      amount: number;
      balance: number;
      cancelledCats: string[];
      customerName: string;
      lineUserId?: string;
      /** รายการที่เก็บเป็นเครดิตรอบนี้ (ชื่อรายการ) */
      creditedLabels: string[];
      /** ยังมีรายการในบิลที่ไม่ได้เก็บ (เก็บบางรายการ) */
      partial: boolean;
    }
  | { ok: false; error: string };

/** ยอดที่ลูกค้าจ่ายมาแล้วจริงของบิลนี้ = ยอดที่โยกเป็นเครดิตได้ */
export function creditableAmount(
  inv: Pick<InvoiceRecord, "status" | "total" | "deposit" | "depositReceivedAt">
): number {
  if (inv.status === "paid") return Math.round(inv.total || 0);
  return inv.depositReceivedAt ? Math.round(inv.deposit || 0) : 0;
}

/**
 * แผนเก็บเครดิตของบิลนี้ — บิลปิดแล้วเลือกรายการได้ (ไม่ส่ง itemIdx = ทุกรายการที่เหลือ)
 * บิลที่รับแค่มัดจำ/บางส่วน = ทั้งบิลเหมือนเดิม (ยอดที่รับมายังไม่ได้ผูกกับรายการไหน)
 */
export function cancelCreditPlan(
  inv: InvoiceRecord,
  itemIdx?: number[],
  /** เปิดรายร้าน automation.cancelCreditPerItem — ปิด = ทั้งบิลเหมือนเดิม */
  perItem = false
) {
  if (!perItem || inv.status !== "paid" || !(inv.items || []).length) {
    return { amount: creditableAmount(inv), itemMode: false as const, plan: undefined };
  }
  const idx = itemIdx && itemIdx.length ? itemIdx : remainingCreditIndexes(inv.items);
  const plan = planCancelCredit(inv.items, inv.total, idx);
  return { amount: plan.amount, itemMode: true as const, plan };
}

/** บิลนี้เก็บเป็นเครดิตครบแล้วหรือยัง (บิลเก่าที่เก็บทั้งบิลไม่มีเครื่องหมายในรายการ = ครบแล้ว) */
async function fullyConverted(inv: InvoiceRecord, perItem: boolean) {
  if (!(await findCancelCreditTopup(inv.id))) return false;
  if (!perItem) return true;
  const items = inv.items || [];
  const marked = items.filter((it) => it.creditedAt).length;
  return marked === 0 || marked === items.length;
}

const isGroomItem = (it: InvoiceItem) =>
  it.kind === "grooming" || (!it.kind && /^อาบน้ำ/.test((it.label || "").trim()));

/** ชื่อน้องของรายการ — ไม่ระบุ = ทุกตัวในบิล */
function itemCats(it: InvoiceItem): string[] | "all" {
  const names = (it.catName || "")
    .split(",")
    .map((n) => n.trim())
    .filter(Boolean);
  return names.length ? names : "all";
}

/** กันกดซ้ำพร้อมกัน (ดับเบิลคลิก / สองเครื่อง) ระหว่างที่กำลังเติมเครดิต */
const convertingNow = new Set<string>();

async function cancelOne(b: StoredBooking) {
  if (b.status === "cancelled") return false;
  const updated = await cancelBooking(b.id);
  if (!updated) return false;
  if (b.calendarEventId) {
    const del = await deleteCalendarEvent(b.calendarEventId);
    if (!del.ok) {
      await updateCalendarEvent(b.calendarEventId, bookingCalendarPayload(b), {
        cancelled: true,
      });
    }
  }
  return true;
}

export async function cancelAppointmentToCredit(
  invoiceId: string,
  /** ตำแหน่งรายการที่จะเก็บเป็นเครดิต (บิลปิดแล้ว) — ไม่ส่ง = ทุกรายการที่เหลือ */
  itemIdx?: number[],
  /** เปิดรายร้าน automation.cancelCreditPerItem — ปิด = ทำงานเหมือนเดิมทุกอย่าง */
  perItem = false
): Promise<CancelToCreditResult> {
  if (convertingNow.has(invoiceId)) return { ok: false, error: "busy" };
  convertingNow.add(invoiceId);
  try {
    const inv = await getInvoice(invoiceId);
    if (!inv) return { ok: false, error: "ไม่พบบิล" };
    if (!inv.customerId) return { ok: false, error: "บิลนี้ไม่ได้ผูกลูกค้า — เติมเครดิตให้ไม่ได้" };
    if (await fullyConverted(inv, perItem)) {
      return { ok: false, error: "บิลนี้เก็บเป็นเครดิตไปแล้ว" };
    }
    const { amount, itemMode, plan } = cancelCreditPlan(inv, itemIdx, perItem);
    if (itemMode && plan && plan.picked.length === 0) {
      return { ok: false, error: "ยังไม่ได้เลือกรายการ" };
    }
    if (amount <= 0) {
      return {
        ok: false,
        error: itemMode
          ? "รายการที่เลือกไม่มียอดเงิน — ยกเลิกนัดตามปกติได้เลย"
          : "บิลนี้ยังไม่ได้รับเงินเลย — ยกเลิกนัดตามปกติได้เลย ไม่ต้องเก็บเป็นเครดิต",
      };
    }
    const complete = !itemMode || !!plan?.complete;
    const pickedItems = plan ? plan.picked.map((i) => inv.items[i]) : inv.items || [];
    const creditedLabels = pickedItems.map((it) => it.label);

    // เติมเครดิตก่อน (เรื่องเงินสำคัญสุด) แล้วค่อยยกเลิกนัด
    const result = await topupMemberCredit(inv.customerId, {
      paidAmount: amount,
      isCancelCredit: true,
      sourceInvoiceId: inv.id,
      note: complete
        ? `ยกเลิกนัด · บิล ${inv.id}`
        : `ยกเลิกบางรายการ · บิล ${inv.id}: ${creditedLabels.join(", ")}`,
    });
    if (!result) return { ok: false, error: "เติมเครดิตไม่สำเร็จ" };

    // จดในบิลว่ารายการไหนเก็บไปแล้ว — รอบหน้าเลือกได้เฉพาะที่เหลือ
    if (itemMode && plan) {
      const now = new Date().toISOString();
      await setInvoiceItemsCredited(
        inv.id,
        inv.items.map((it, i) =>
          plan.perItem.has(i) ? { ...it, creditedAt: now, creditedAmount: plan.perItem.get(i) } : it
        )
      );
    }

    // ยกเลิกนัดของบิลนี้ + น้องตัวอื่นในบ้านที่มานัดเดียวกัน (บ้านหลายตัวออกบิลใบเดียว)
    // ยกเว้นตัวที่มีบิลแยกของตัวเอง — ยอดตัวนั้นไม่ได้อยู่ในเครดิตที่เพิ่งเติม
    const cancelledCats: string[] = [];
    const booking = inv.bookingId ? await getBooking(inv.bookingId) : undefined;
    if (booking) {
      const siblings = await findGroupSiblings(booking);
      // อาบน้ำระหว่างพัก (อาบก่อนกลับ) ที่อยู่บิลเดียวกับค่าห้อง — เป็นนัดของตัวเองแยกจากนัดเข้าพัก
      const all = perItem && booking.service === "room" ? await listBookingsByCustomerName(booking.customerName) : [];
      const stays = [booking, ...siblings];
      const inStayBaths = all.filter(
        (x) => x.service === "groom" && x.status !== "cancelled" && stays.some((s) => stayForGroom(x, all)?.id === s.id)
      );
      const candidates = [...stays, ...inStayBaths];
      const ownBilled = new Set(
        (await listInvoicesForBookings(candidates.map((x) => x.id)))
          .filter((i) => i.id !== inv.id)
          .map((i) => i.bookingId)
      );
      const live = [booking, ...candidates.slice(1).filter((x) => !ownBilled.has(x.id))];

      let toCancel: StoredBooking[];
      if (complete) {
        // ยกเลิกทั้งบิล — เมื่อก่อนยกเลิกเฉพาะนัดบริการเดียวกัน (อาบก่อนกลับค้างอยู่) ตอนนี้ยกเลิกด้วย
        toCancel = live;
      } else {
        // เลือกบางรายการ → ยกเลิกเฉพาะนัดของบริการ/น้องตัวที่ติ๊ก ที่เหลือคงนัดเดิม
        const want = { room: new Set<string>(), groom: new Set<string>() };
        let allRoom = false;
        let allGroom = false;
        for (const it of pickedItems) {
          const kind = isRoomLine(it) ? "room" : isGroomItem(it) ? "groom" : null;
          if (!kind) continue; // ค่าบริการอื่น/สินค้า ไม่มีนัดให้ยกเลิก
          const cats = itemCats(it);
          if (cats === "all") {
            if (kind === "room") allRoom = true;
            else allGroom = true;
          } else cats.forEach((c) => want[kind].add(c));
        }
        // นัดที่ยังมีรายการไม่ได้เก็บเหลืออยู่ (บริการเดียวกัน น้องตัวเดียวกัน) = ยังใช้บริการอยู่ ไม่ยกเลิก
        const leftItems = (inv.items || []).filter((it, i) => !it.creditedAt && !plan?.perItem.has(i));
        const stillUsed = (b: StoredBooking) =>
          leftItems.some((it) => {
            const kind = isRoomLine(it) ? "room" : isGroomItem(it) ? "groom" : null;
            if (kind !== b.service) return false;
            const cats = itemCats(it);
            return cats === "all" || cats.includes(b.catName);
          });
        toCancel = live.filter((b) => {
          if (b.service !== "room" && b.service !== "groom") return false;
          const picked =
            b.service === "room" ? allRoom || want.room.has(b.catName) : allGroom || want.groom.has(b.catName);
          return picked && !stillUsed(b);
        });
      }
      for (const b of toCancel) {
        if (await cancelOne(b)) cancelledCats.push(b.catName);
      }
    }

    const customer = (await getCustomer(inv.customerId)) || result.customer;
    return {
      ok: true,
      amount,
      balance: customer.memberCredit,
      cancelledCats: Array.from(new Set(cancelledCats)),
      customerName: customer.name,
      lineUserId: customer.lineUserId,
      creditedLabels,
      partial: !complete,
    };
  } finally {
    convertingNow.delete(invoiceId);
  }
}
