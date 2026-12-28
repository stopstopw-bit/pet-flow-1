import { getSiteConfig } from "./config-store";
import { healWrite } from "./heal-write";
import {
  deductMemberCredit,
  restoreMemberCredit,
  findCancelCreditTopup,
  listCancelCreditInvoiceIds,
  addServiceRecord,
  deleteServiceRecordByInvoice,
  getCustomer,
  adjustDepositCredit,
  recalculateCustomerTier,
} from "./customers-store";
import {
  addFinanceEntry,
  incomeForInvoice,
  deleteFinanceByInvoice,
  deleteInvoicePaymentIncome,
  listFinance,
  attachAdvanceIncomeToInvoice,
  alignInvoiceIncomeDates,
} from "./finance-store";
import { calcPromoDiscount, recordAdminPromoClaim } from "./promos-store";
import { getCoupon, redeemCoupon, unredeemCoupon, findCouponsByInvoice } from "./coupons-store";
import { addPoints } from "./points-store";
import { getSupabase, selectAllRows } from "./supabase/server";
import { requireTenantId } from "./tenant-context";
import { summarizeInvoiceItems } from "./invoice-item-label";
import { bangkokToday, bangkokDateOf, dateStamp, isValidDay } from "./bangkok-date";
import { normalizeLineDiscount } from "./line-discount";

export type InvoiceItem = {
  label: string;
  /** ยอดรวมของรายการนี้แล้ว (คูณจำนวนแล้ว) */
  amount: number;
  /**
   * ประเภทรายการ — ใช้เช็คว่าบิลนี้มีอาบน้ำ/กรูมรวมอยู่ไหม (แม่นกว่าเดารูปแบบข้อความ)
   * "package" = ขายคอร์ส/เติมเครดิต Member — ไม่ให้แต้ม เพราะยังไม่ใช่การใช้บริการ
   * (ถ้าให้ตรงนี้ ลูกค้าจะได้แต้มสองรอบ: รอบซื้อ กับรอบเอาคอร์สมาใช้)
   */
  kind?: "grooming" | "room" | "service" | "custom" | "freebie" | "package" | "product";
  /** สินค้าหน้าร้าน (kind==="product") — ใช้ตัด/คืนสต็อกตอนออก/แก้/ลบบิล */
  productId?: string;
  /** คอร์สที่ขาย (kind==="package") — จ่ายบิลแล้วเพิ่มคอร์สให้ลูกค้าเอง */
  offerId?: string;
  /** คอร์สลูกค้าที่สร้างจากบรรทัดนี้แล้ว — ยกเลิกการชำระแล้วรับเงินใหม่ จะไม่เพิ่มซ้ำ */
  packageIds?: string[];
  /** เติมเครดิต Member ยอดเท่าไหร่ก็ได้ (kind==="package" ไม่มี offerId) — จ่ายบิลแล้วเติม amount + creditBonus */
  customCredit?: boolean;
  /** ยอดแถมของบรรทัดเติมเครดิตยอดเอง (บาท ทั้งบรรทัด) */
  creditBonus?: number;
  /** id โปรแกรมอาบน้ำ (kind==="grooming") — ใช้เช็คคอร์สที่ผูกโปรแกรม */
  program?: string;
  /** ขน/พันธุ์ และไซส์ที่เลือก (kind==="grooming") — ไว้เลือกให้เองครั้งหน้าของน้องตัวเดิม */
  breed?: string;
  size?: string;
  /** น้องแมวตัวไหน — บิลบ้านที่มีหลายตัวจะได้รู้ว่าตัวไหนอาบโปรแกรมอะไร */
  catName?: string;
  /** จำนวนชิ้น (ไม่ใส่ = 1) — ซื้อหลายชิ้นไม่ต้องเพิ่มทีละบรรทัด */
  qty?: number;
  /** ราคาต่อหน่วย (ไม่ใส่ = เท่ากับ amount) — เก็บไว้ให้บิลย้อนหลังอ่านออก */
  unitAmount?: number;
  /** ส่วนลดเฉพาะรายการนี้ (บาท) — amount หักแล้ว, unitAmount ยังเป็นราคาก่อนลด */
  discount?: number;
  /** ส่วนลดเฉพาะรายการนี้แบบ % — ใช้แทน discount */
  discountPercent?: number;
  /** ชื่อโปรลดเฉพาะรายการที่ให้ส่วนลดบรรทัดนี้ */
  discountName?: string;
  /** 🔁 รายการนี้ยกเลิกแล้วเก็บยอดเป็นเครดิตไปแล้ว (เก็บบางรายการได้ — ดู cancel-credit-plan.ts) */
  creditedAt?: string;
  /** ยอดเครดิตที่แบ่งให้รายการนี้ตอนเก็บ (หักส่วนลดทั้งบิลตามสัดส่วนแล้ว) */
  creditedAmount?: number;
};

/**
 * ชื่อน้องทุกตัวในบิล — ฟิลด์ catName ของบิลเก็บได้ตัวเดียว (ตัวแรกของบ้าน)
 * แต่บ้านที่มาหลายตัวออกบิลใบเดียว ชื่อจริงอยู่รายบรรทัดในรายการ
 * ใช้กับใบเสร็จ/การ์ด เพื่อไม่ให้ขึ้นชื่อน้องแค่ตัวเดียวทั้งที่มากันหลายตัว
 */
export function invoiceCatNames(inv: {
  catName?: string;
  items?: { catName?: string }[];
}): string {
  // ชื่อในรายการคือตัวที่มาจริง — ถือเป็นข้อมูลหลักเสมอเมื่อมี
  //
  // ห้ามรวมกับ inv.catName เพราะฟิลด์นั้นเก็บ "แมวตัวแรกของบ้าน" ไม่ใช่ตัวที่มา
  // (บ้านมี 3 ตัว มาแค่ 2 ตัว — ถ้ารวมเข้าไปจะมีชื่อตัวที่ไม่ได้มาโผล่ในใบเสร็จ)
  // ใช้ inv.catName เฉพาะบิลที่ไม่ได้ระบุตัวไว้ในรายการเลย
  const itemNames = (inv.items || []).flatMap((it) => (it.catName || "").split(","));
  const source = itemNames.some((n) => n.trim())
    ? itemNames
    : (inv.catName || "").split(",");

  const seen = new Set<string>();
  const names: string[] = [];
  for (const raw of source) {
    const name = raw.trim();
    if (!name) continue;
    const key = name.normalize("NFC").replace(/[​-‍﻿\s]/g, "").toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(name);
  }
  return names.join(", ") || inv.catName || "";
}

export type InvoiceRecord = {
  id: string;
  customerId: string;
  lineUserId?: string;
  customerName: string;
  catName: string;
  items: InvoiceItem[];
  subtotal: number;
  discount: number;
  /** มัดจำที่รับแล้ว (ยอดคงเหลือ = total - deposit) */
  deposit: number;
  promoId?: string;
  promoLabel?: string;
  total: number;
  status: "pending" | "paid";
  paymentMethod?: "transfer" | "member_credit" | "cash" | "package";
  paidAt?: string;
  pointsEarned?: number;
  bookingId?: string;
  /** คอร์สที่บิลนี้หักไป — ไว้โชว์ประวัติการใช้ + คืนให้ตอนยกเลิกบิล */
  packageId?: string;
  /** หักไปกี่หน่วย (คอร์สแบบคืน = จำนวนคืนที่พัก) ไม่ระบุ = 1 */
  packageUnits?: number;
  sentAt?: string;
  createdAt: string;
  /** เวลาที่กด "รับมัดจำแล้ว" (ต้องรัน migration ก่อน) */
  depositReceivedAt?: string;
  /** ยอดมัดจำส่วนที่หักมาจาก "เครดิตมัดจำล่วงหน้า" ของลูกค้า (ไม่ใช่เงินที่รับเข้าบิลนี้ตรงๆ) */
  depositFromCredit?: number;
  /** ลบแบบกู้คืนได้ (soft delete) — ต้องรัน migration ก่อน */
  deletedAt?: string;
  /**
   * 🔁 บิลที่ยังไม่ปิด (รับแค่มัดจำ/บางส่วน) แต่กด "ยกเลิกนัด เก็บยอดเป็นเครดิต" ไปแล้ว
   * = จบแล้ว ไม่ต้องเก็บเงินเพิ่ม (คำนวณตอนโหลดรายการบิล ไม่ได้เก็บในฐานข้อมูล)
   */
  creditClosed?: boolean;
  /** สาขาที่ออกบิล (ร้านหลายสาขา) — ว่าง = ตามนัดที่ผูก หรือสาขาแรก ดู branches.ts */
  branchId?: string;
};

type InvoiceRow = {
  id: string;
  customer_id: string;
  line_user_id: string | null;
  customer_name: string;
  cat_name: string;
  items: InvoiceItem[];
  subtotal: number;
  discount: number;
  deposit: number | null;
  promo_id: string | null;
  promo_label: string | null;
  total: number;
  status: string;
  payment_method: string | null;
  paid_at: string | null;
  points_earned: number | null;
  booking_id: string | null;
  package_id?: string | null;
  package_units?: number | null;
  sent_at: string | null;
  created_at: string;
  deposit_received_at?: string | null;
  deposit_from_credit?: number | null;
  deleted_at?: string | null;
  branch_id?: string | null;
};

const mem: InvoiceRecord[] = [];

function rowToInvoice(r: InvoiceRow): InvoiceRecord {
  return {
    id: r.id,
    customerId: r.customer_id,
    lineUserId: r.line_user_id || undefined,
    customerName: r.customer_name,
    catName: r.cat_name,
    items: r.items,
    subtotal: Number(r.subtotal),
    discount: Number(r.discount),
    deposit: Number(r.deposit) || 0,
    promoId: r.promo_id || undefined,
    promoLabel: r.promo_label || undefined,
    total: Number(r.total),
    status: r.status as "pending" | "paid",
    paymentMethod: (r.payment_method as InvoiceRecord["paymentMethod"]) || undefined,
    paidAt: r.paid_at || undefined,
    pointsEarned: r.points_earned ?? undefined,
    bookingId: r.booking_id || undefined,
    packageId: r.package_id || undefined,
    packageUnits: r.package_units ?? undefined,
    sentAt: r.sent_at || undefined,
    createdAt: r.created_at,
    depositReceivedAt: r.deposit_received_at ?? undefined,
    depositFromCredit: Number(r.deposit_from_credit) || undefined,
    deletedAt: r.deleted_at ?? undefined,
    branchId: r.branch_id || undefined,
  };
}

function invoiceToRow(inv: InvoiceRecord) {
  return {
    id: inv.id,
    tenant_id: requireTenantId(),
    customer_id: inv.customerId,
    line_user_id: inv.lineUserId || null,
    customer_name: inv.customerName,
    cat_name: inv.catName,
    items: inv.items,
    subtotal: inv.subtotal,
    discount: inv.discount,
    deposit: inv.deposit || 0,
    promo_id: inv.promoId || null,
    promo_label: inv.promoLabel || null,
    total: inv.total,
    status: inv.status,
    payment_method: inv.paymentMethod || null,
    paid_at: inv.paidAt || null,
    points_earned: inv.pointsEarned ?? null,
    booking_id: inv.bookingId || null,
    sent_at: inv.sentAt || null,
    created_at: inv.createdAt,
  };
}

export async function listInvoices(customerId?: string) {
  const sb = getSupabase();
  let list: InvoiceRecord[];
  if (sb) {
    const tenantId = requireTenantId();
    const data = await selectAllRows<InvoiceRow>((from, to) => {
      let q = sb.from("invoices").select("*").eq("tenant_id", tenantId).order("created_at", { ascending: false })
        .order("id");
      if (customerId) q = q.eq("customer_id", customerId);
      return q.range(from, to);
    });
    list = data.map(rowToInvoice);
  } else {
    list = customerId ? mem.filter((i) => i.customerId === customerId) : [...mem];
    list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  list = list.filter((i) => !i.deletedAt);
  // บิลรอชำระที่โยกมัดจำเป็นเครดิตไปแล้ว ไม่ต้องค้างอยู่ในรอชำระอีก (เดิมค้างตลอด ลบก็ไม่ได้)
  if (list.some((i) => i.status !== "paid")) {
    try {
      const credited = await listCancelCreditInvoiceIds();
      for (const i of list) if (i.status !== "paid" && credited.has(i.id)) i.creditClosed = true;
    } catch {
      /* อ่านประวัติเครดิตไม่ได้ — แสดงตามสถานะเดิม */
    }
  }
  return list;
}

/** บิลที่ถูกลบ (อยู่ในถังขยะ) — กู้คืนได้ */
export async function listTrashedInvoices() {
  const sb = getSupabase();
  let list: InvoiceRecord[];
  if (sb) {
    const { data } = await sb
      .from("invoices")
      .select("*")
      .eq("tenant_id", requireTenantId())
      .order("created_at", { ascending: false });
    list = ((data as InvoiceRow[] | null) || []).map(rowToInvoice);
  } else {
    list = [...mem];
  }
  return list.filter((i) => i.deletedAt);
}

export async function getInvoice(id: string) {
  const sb = getSupabase();
  if (sb) {
    const { data } = await sb
      .from("invoices")
      .select("*")
      .eq("id", id)
      .eq("tenant_id", requireTenantId())
      .maybeSingle();
    return data ? rowToInvoice(data as InvoiceRow) : undefined;
  }
  return mem.find((i) => i.id === id);
}

/**
 * รับ "มัดจำล่วงหน้า" ของลูกค้า (ยังไม่ต้องมีบิล เช่น มัดจำคิวอาบน้ำ).
 * บันทึกเป็นรายรับทันที (cash basis) + เพิ่มเครดิตมัดจำให้ลูกค้า เพื่อหักบิลถัดไป.
 */
export async function receiveDepositCredit(
  customerId: string,
  amount: number,
  note?: string,
  method: "transfer" | "cash" = "transfer"
) {
  const amt = Math.max(0, Math.round(amount || 0));
  if (amt <= 0) return { ok: false as const, error: "bad_amount", balance: 0 };
  const c = await getCustomer(customerId);
  if (!c) return { ok: false as const, error: "not_found", balance: 0 };

  await addFinanceEntry({
    type: "income",
    amount: amt,
    category: "มัดจำ",
    description: `${c.name} — รับมัดจำล่วงหน้า${note ? ` (${note})` : ""}`,
    date: bangkokToday(),
    customerId,
  });

  const res = await adjustDepositCredit(customerId, amt);
  return {
    ok: true as const,
    balance: res.balance,
    needSql: !res.ok && res.error === "need_sql",
    method,
    amount: amt,
  };
}

/** รวม couponId + couponIds เป็นรายการไม่ซ้ำ — บิลเดียวใช้คูปองได้หลายใบ */
function couponIdList(one?: string, many?: string[]): string[] {
  return [...new Set([one, ...(many || [])].map((x) => String(x || "").trim()).filter(Boolean))];
}

/** ตรวจคูปองทุกใบ (ยังใช้ได้ + เป็นของลูกค้าคนนี้) แล้วคืนยอดรวม — ใบไหนใช้ไม่ได้ = ล้มทั้งหมด */
async function couponsTotal(ids: string[], customerId?: string): Promise<number | null> {
  let sum = 0;
  for (const cid of ids) {
    const coupon = await getCoupon(cid);
    if (!coupon || coupon.status !== "active" || (coupon.customerId && coupon.customerId !== customerId)) {
      return null;
    }
    sum += Math.max(0, Math.round(coupon.amount || 0));
  }
  return sum;
}

/** จองคูปองทุกใบเข้าบิล — ใบไหนแพ้ race ให้คืนใบที่จองไปแล้วทั้งหมด */
async function redeemCoupons(ids: string[], invoiceId: string): Promise<boolean> {
  const done: string[] = [];
  for (const cid of ids) {
    const r = await redeemCoupon(cid, invoiceId);
    if (!r.ok) {
      for (const d of done) await unredeemCoupon(d);
      return false;
    }
    done.push(cid);
  }
  return true;
}

/**
 * ป้ายส่วนลด = ชื่อโปร + บอกว่าแลกแต้มมา (ถ้าบิลนี้มีคูปองที่ได้จากการแลกแต้ม)
 * ร้านเปิดเองที่ ตั้งค่า › แต้ม (ค่าเริ่มต้น = ว่าง = ปิด ไม่เปลี่ยนบิลของร้านไหนเลย)
 */
async function withPointsLabel(
  invoiceId: string,
  promoLabel?: string,
  customerId?: string
): Promise<string | undefined> {
  try {
    const cfg = await getSiteConfig();
    const tpl = (cfg.pointsDiscountLabel || "").trim();
    if (!tpl) return promoLabel;
    const coupons = (await findCouponsByInvoice(invoiceId)).filter((c) =>
      (c.reason || "").startsWith("แลกจากแต้ม")
    );
    if (!coupons.length) return promoLabel;
    let points = 0;
    let known = true;
    let baht = 0;
    for (const c of coupons) {
      baht += Math.max(0, Math.round(c.amount || 0));
      const name = (c.reason || "").replace(/^แลกจากแต้ม:\s*/, "").trim();
      const tier = cfg.pointsRewards.find((r) => r.reward.th.trim() === name);
      if (tier) points += tier.points;
      else known = false;
    }
    // แต้มคงเหลือของลูกค้า ณ ตอนบันทึกบิล (หักแต้มที่แลกไปแล้ว)
    let tplUse = tpl;
    if (/\{left\}/.test(tplUse)) {
      let left: number | null = null;
      if (customerId) {
        try {
          const { getAccount } = await import("./points-store");
          left = (await getAccount("", "", customerId)).points;
        } catch {
          left = null;
        }
      }
      tplUse =
        left === null
          ? tplUse.replace(/\s*[·,(]?\s*เหลือ\s*\{left\}\s*แต้ม\)?/g, "").replace(/\{left\}/g, "")
          : tplUse.replace(/\{left\}/g, left.toLocaleString());
    }
    const part = (known && points > 0 ? tplUse : tplUse.replace(/\s*\{points\}\s*แต้ม/g, "").replace(/\{points\}/g, ""))
      .replace(/\{points\}/g, points.toLocaleString())
      .replace(/\{baht\}/g, baht.toLocaleString())
      .trim();
    if (!part) return promoLabel;
    return [promoLabel, part].filter(Boolean).join(" + ");
  } catch {
    return promoLabel;
  }
}

export async function createInvoice(data: {
  customerId: string;
  lineUserId?: string;
  customerName: string;
  catName: string;
  items: InvoiceItem[];
  promoId?: string;
  extraDiscount?: number;
  deposit?: number;
  bookingId?: string;
  /** คอร์สที่บิลนี้หัก 1 ครั้ง — เก็บไว้เพื่อโชว์ประวัติการใช้ + คืนครั้งตอนยกเลิกบิล */
  packageId?: string;
  /** หักคอร์สกี่หน่วย (คอร์สแบบคืน = จำนวนคืนที่พัก) ไม่ระบุ = 1 */
  packageUnits?: number;
  /** คูปองที่เลือกใช้ — ยอดส่วนลดคิดจากคูปองจริงในระบบเสมอ ไม่เชื่อยอดที่ฝั่งหน้าเว็บส่งมา */
  couponId?: string;
  /** คูปองหลายใบในบิลเดียว (รวมกับ couponId) */
  couponIds?: string[];
  /** วันที่ออกบิล (YYYY-MM-DD) ที่ร้านเลือก — ไม่ส่งมา = วันนี้ */
  issueDate?: string;
}) {
  // ตรวจ + จองสิทธิ์คูปองก่อนเริ่มคิดเงินเลย — ถ้าใช้ไม่ได้ (หมด/ใช้ไปแล้ว/ของคนอื่น)
  // ให้ล้มทั้งการออกบิล ดีกว่าปล่อยให้ออกบิลไปแล้วค่อยพบว่าไม่ได้ลดจริง
  // (เมื่อก่อนคิดส่วนลดจากยอดที่ฝั่งหน้าเว็บส่งมาเฉยๆ แล้วค่อยลองมาร์คคูปองว่าใช้แล้วทีหลัง
  //  ถ้ามาร์คไม่ผ่านก็แค่กลืน error ทิ้ง บิลยังได้ส่วนลดอยู่ดี — คูปองใบเดียวเลยใช้ซ้ำได้ไม่จำกัด)
  // สินค้าหน้าร้านในบิล — เช็คสต็อกก่อนเริ่มอะไรเลย (ยังไม่ได้จองคูปอง/เขียนบิล)
  const { checkBillStock, syncBillStock } = await import("./pos-store");
  const stockCheck = await checkBillStock([], data.items);
  if (!stockCheck.ok) throw new Error(`out_of_stock:${stockCheck.name}:${stockCheck.stock}`);

  const couponIds = couponIdList(data.couponId, data.couponIds);
  const couponAmount = await couponsTotal(couponIds, data.customerId);
  if (couponAmount === null) throw new Error("coupon_invalid");
  // บังคับให้ทุกยอดเป็นตัวเลขจำนวนเต็มก่อนคิด — กันค่าที่ไม่ใช่ตัวเลขทำบิลพัง
  // (เมื่อก่อน amount ที่เป็น string จะถูกต่อสตริง เช่น 0 + "abc" = "0abc" แล้ว total กลายเป็น null
  //  ส่วนทศนิยมก็โผล่เป็น 0.30000000000000004 บนบิลลูกค้า)
  // ราคาต่อหน่วย: ถ้าไม่ได้ส่งมา ให้ถอดจากยอดรวม เพื่อให้บิลเก่า (ที่ไม่มี qty) ยังถูกต้อง
  // ส่วนลดเฉพาะรายการคิดจากฟิลด์ discount/discountPercent — เมื่อก่อนคิดแค่ unitAmount × จำนวน
  // ส่วนลดรายการเลยหายตอนออกบิลครั้งแรก ต้องไปแก้บิลอีกรอบ
  const items = (data.items || []).map((i) => normalizeLineDiscount(i));
  const subtotal = items.reduce((s, i) => s + i.amount, 0);
  const { discount: promoDiscount, label } = await calcPromoDiscount(
    data.promoId,
    subtotal
  );
  const extra = Math.max(0, Math.round(data.extraDiscount || 0)) + couponAmount;
  const discount = Math.min(subtotal, promoDiscount + extra);
  const total = subtotal - discount;

  const invoiceId = `INV${Date.now()}${Math.random().toString(36).slice(2, 6)}`;

  // จองสิทธิ์คูปองตอนนี้เลย (mark used) ก่อนเขียนบิลลงจริง — WHERE status='active' ของ
  // redeemCoupon กันสองคำขอพร้อมกันแย่งใช้คูปองใบเดียวกันสำเร็จทั้งคู่ ถ้าแพ้ race ก็ยังไม่มี
  // บิลถูกสร้างขึ้นมาเลยสักใบ ไม่ต้องมาไล่ลบทีหลัง
  if (couponIds.length && !(await redeemCoupons(couponIds, invoiceId))) {
    throw new Error("coupon_race");
  }
  const fullLabel = couponIds.length ? await withPointsLabel(invoiceId, label, data.customerId) : label;
  let deposit = Math.min(total, Math.max(0, Math.round(data.deposit || 0)));

  // มัดจำที่เคยเรียกเก็บไว้ล่วงหน้า (ยังไม่ผูกบิลไหน — เช่น เรียกเก็บจากหน้าปฏิทินก่อนออกบิล)
  // หักเข้าบิลนี้ให้อัตโนมัติ กันลืมว่าเคยรับมัดจำไปแล้ว
  let autoAppliedCredit = 0;
  if (data.customerId && deposit < total) {
    const customer = await getCustomer(data.customerId);
    const available = customer?.depositCredit || 0;
    if (available > 0) {
      autoAppliedCredit = Math.min(available, total - deposit);
      if (autoAppliedCredit > 0) {
        deposit += autoAppliedCredit;
        await adjustDepositCredit(data.customerId, -autoAppliedCredit);
        // ผูกรายรับมัดจำเดิมที่เคยลงบัญชีไว้แล้วเข้ากับบิลนี้ — กันตอนปิดบิลคิดว่ายังไม่เคย
        // ได้รับส่วนนี้เลย แล้วบันทึกรายรับซ้ำเต็มจำนวนอีกรอบ (เงินไม่ได้เข้าซ้ำ แค่ป้ายเดิมไม่ได้ผูก)
        await attachAdvanceIncomeToInvoice(data.customerId, invoiceId, autoAppliedCredit);
      }
    }
  }

  const invoice: InvoiceRecord = {
    id: invoiceId,
    customerId: data.customerId,
    lineUserId: data.lineUserId,
    customerName: data.customerName,
    catName: data.catName,
    items,
    subtotal,
    discount,
    deposit,
    promoId: data.promoId,
    promoLabel: fullLabel,
    total,
    status: "pending",
    bookingId: data.bookingId,
    packageId: data.packageId,
    packageUnits: data.packageUnits && data.packageUnits > 1 ? Math.round(data.packageUnits) : undefined,
    // วันที่บนบิล = วันที่ออกบิล (ร้านเลือกได้ ค่าเริ่มต้นวันนี้) ไม่ใช่วันเข้าพัก/วันนัด
    createdAt: dateStamp(isValidDay(data.issueDate) ? data.issueDate : bangkokToday()),
  };

  try {
    const sb = getSupabase();
    if (sb) {
      const { error } = await sb.from("invoices").insert(invoiceToRow(invoice));
      if (error) throw new Error(error.message);
      // package_id เพิ่งเพิ่มมาทีหลัง — เขียนแยกและกลืน error ไว้
      // เครื่องที่ยังไม่ได้อัปเดตฐานข้อมูลจะได้ไม่พังทั้งการออกบิล
      if (invoice.packageId) {
        try {
          // package_units ก็เพิ่งเพิ่มเหมือนกัน — ลองเขียนคู่กันก่อน
          // ถ้าคอลัมน์ยังไม่มีให้ตกไปเขียนแค่ package_id (บิลยังหักคอร์สได้ปกติ
          // แค่ตอนยกเลิกจะคืนให้ 1 หน่วยตามค่าเริ่มต้น)
          const both = await sb
            .from("invoices")
            .update({ package_id: invoice.packageId, package_units: invoice.packageUnits ?? null })
            .eq("id", invoice.id)
            .eq("tenant_id", requireTenantId());
          if (both.error) {
            // ยังไม่มีคอลัมน์ — ซ่อมฐานข้อมูลเองแล้วเขียนใหม่ (เดิมกลืน error ประวัติใช้คอร์สเลยหาย)
            await healWrite("invoices", ["package_id", "package_units"], () =>
              sb
                .from("invoices")
                .update({ package_id: invoice.packageId, package_units: invoice.packageUnits ?? null })
                .eq("id", invoice.id)
                .eq("tenant_id", requireTenantId())
            );
          }
        } catch {
          /* ยังไม่มีคอลัมน์ — ประวัติการใช้คอร์สจะยังไม่ขึ้นจนกว่าจะอัปเดตฐานข้อมูล */
        }
      }
    } else {
      mem.unshift(invoice);
    }
  } catch (e) {
    // เขียนบิลไม่สำเร็จ — คืนสิทธิ์คูปองที่เพิ่งจองไว้ ไม่งั้นคูปองจะถูกเผาทิ้งฟรีๆ
    for (const cid of couponIds) await unredeemCoupon(cid);
    throw e;
  }

  await syncBillStock(invoice.id, [], invoice.items);
  if (autoAppliedCredit > 0) await markDepositFromCredit(invoice, autoAppliedCredit);

  // เลือกโปรจาก dropdown ตอนออกบิล → บันทึกว่าลูกค้าใช้สิทธิ์แล้ว กันเห็นเป็นใช้ได้อีกในแอป
  if (data.promoId && data.customerId) {
    await recordAdminPromoClaim(
      data.promoId,
      data.customerId,
      data.customerName,
      data.lineUserId
    );
  }

  return { ...invoice, autoAppliedCredit };
}

/**
 * รับ "มัดจำ" ของบิลนี้ → บันทึกเป็นรายรับก้อนแรก (ไม่ปิดบิล).
 * ใช้ยอดรายรับที่ลงบัญชีแล้วของบิลเป็นตัวกันบันทึกซ้ำ (ledger-based).
 */
/** บิลที่ยกเลิกนัดแล้วโยกยอดที่รับมาเป็นเครดิตไปแล้ว — ห้ามรับเงินเพิ่มจากนัดที่ยกเลิกไปแล้ว */
const CONVERTED_MSG = "บิลนี้ยกเลิกนัดแล้วเก็บยอดเป็นเครดิตไปแล้ว — รับเงินเพิ่มไม่ได้";

export async function receiveInvoiceDeposit(id: string) {
  const inv = await getInvoice(id);
  if (!inv || inv.status === "paid") return { ok: false as const, error: "invalid" };
  if (await findCancelCreditTopup(id)) return { ok: false as const, error: CONVERTED_MSG };
  const deposit = inv.deposit || 0;
  if (deposit <= 0) return { ok: false as const, error: "no_deposit" };

  const already = await incomeForInvoice(id);
  const toRecord = Math.max(0, deposit - already);
  if (toRecord <= 0) return { ok: false as const, error: "already_received" };

  await addFinanceEntry({
    type: "income",
    amount: toRecord,
    category: "มัดจำ",
    description: `${inv.catName} · ${inv.customerName} — มัดจำ (บิล ${inv.id})`,
    date: bangkokToday(),
    customerId: inv.customerId,
    invoiceId: inv.id,
  });

  // บันทึกสถานะ "รับมัดจำแล้ว" ไว้ที่บิล (ถ้ายังไม่มีคอลัมน์ ก็ไม่พัง)
  const receivedAt = new Date().toISOString();
  const sb = getSupabase();
  if (sb) {
    await healWrite("invoices", ["deposit_received_at"], () => sb.from("invoices").update({ deposit_received_at: receivedAt }).eq("id", id).eq("tenant_id", requireTenantId()));
  } else {
    const m = mem.find((x) => x.id === id);
    if (m) m.depositReceivedAt = receivedAt;
  }

  return {
    ok: true as const,
    deposit,
    remaining: Math.max(0, inv.total - deposit),
    receivedAt,
  };
}

/**
 * จดว่ารายการไหนเก็บเป็นเครดิตไปแล้ว — แก้แค่ items (ยอดบิล/สถานะจ่ายแล้วคงเดิม รายรับเดือนนั้นยังถูก)
 * ใช้กับบิลที่ปิดแล้วได้ ต่างจาก updateInvoice
 */
export async function setInvoiceItemsCredited(id: string, items: InvoiceItem[]) {
  const sb = getSupabase();
  if (sb) {
    const { error } = await sb.from("invoices").update({ items }).eq("id", id);
    return !error;
  }
  const inv = mem.find((x) => x.id === id);
  if (inv) inv.items = items;
  return !!inv;
}

/** แก้ไขบิล (รายการ/มัดจำ/ส่วนลด) — ได้เฉพาะบิลที่ยังไม่ปิด */
/** วันที่ออกบิล (YYYY-MM-DD ตามเวลาไทย) */
export function invoiceIssueDate(inv: Pick<InvoiceRecord, "createdAt">): string {
  return bangkokDateOf(inv.createdAt);
}

/**
 * เปลี่ยนวันที่ออกบิล — ใช้ได้ทั้งบิลค้างและบิลปิดแล้ว
 * บิลปิดแล้ว: วันรับเงิน (ใบเสร็จ) + รายรับทุกก้อนของบิล (รวมมัดจำ) + ประวัติบริการขยับตามด้วย
 * (ยกเว้นงวด "รับเงินบางส่วน" ที่ลงตามวันรับเงินจริงแต่ละงวด)
 */
export async function setInvoiceIssueDate(id: string, issueDate: string) {
  if (!isValidDay(issueDate)) return { ok: false as const, error: "bad_date" };
  const inv = await getInvoice(id);
  if (!inv) return { ok: false as const, error: "not_found" };
  const oldPaidDay = inv.paidAt ? inv.paidAt.slice(0, 10) : "";
  inv.createdAt = dateStamp(issueDate);
  if (inv.status === "paid") inv.paidAt = dateStamp(issueDate);
  const sb = getSupabase();
  if (sb) {
    const tenantId = requireTenantId();
    const { error } = await sb
      .from("invoices")
      .update({ created_at: inv.createdAt, ...(inv.status === "paid" ? { paid_at: inv.paidAt } : {}) })
      .eq("id", id)
      .eq("tenant_id", tenantId);
    if (error) return { ok: false as const, error: "save_failed", message: error.message };
    // รายรับทุกก้อนของบิล (รวมมัดจำที่รับไว้คนละวัน) ย้ายไปวันที่บิลใหม่ — ยอดหน้าการเงินตรงกับหน้าบิล
    if (inv.status === "paid") await alignInvoiceIncomeDates(inv);
    if (inv.status === "paid" && oldPaidDay && oldPaidDay !== issueDate) {
      await sb
        .from("service_records")
        .update({ date: issueDate })
        .eq("tenant_id", tenantId)
        .eq("invoice_id", id)
        .eq("date", oldPaidDay);
    }
  }
  return { ok: true as const, invoice: inv };
}

export async function updateInvoice(
  id: string,
  patch: {
    items?: InvoiceItem[];
    /** ชื่อน้องหัวบิล (ตามรายการที่เหลือหลังแก้) */
    catName?: string;
    deposit?: number;
    extraDiscount?: number;
    promoId?: string;
    /** เลือกคอร์สมาหักตอนแก้บิล (หักคอร์สไปแล้วที่ API) — ส่วนที่คอร์สคลุมอยู่ใน extraDiscount */
    packageId?: string;
    packageUnits?: number;
    /** คูปองที่เลือกเพิ่มตอนแก้บิล (เช่น เพิ่งแลกแต้มแทนลูกค้า) — ยอดคิดจากคูปองจริง บวกเข้าส่วนลด */
    couponId?: string;
    couponIds?: string[];
    /** เปลี่ยนวันที่ออกบิล (YYYY-MM-DD) */
    issueDate?: string;
  }
) {
  const inv = await getInvoice(id);
  if (!inv) return { ok: false as const, error: "not_found" };
  if (inv.status === "paid") return { ok: false as const, error: "already_paid" };

  // คูปองที่ใช้กับบิลนี้ไปแล้ว (เช่น แลกแต้มเข้าบิลจากเมนู ⋯) ส่วนลดอยู่ในบิลแล้ว — ข้ามไป
  // ไม่นับซ้ำ และไม่ล้มทั้งการแก้บิล (เมื่อก่อนขึ้น "แก้ไขไม่สำเร็จ")
  const couponIds: string[] = [];
  for (const cid of couponIdList(patch.couponId, patch.couponIds)) {
    const c = await getCoupon(cid);
    if (c && c.status === "used" && c.usedInvoiceId === id) continue;
    couponIds.push(cid);
  }
  const couponAmount = await couponsTotal(couponIds, inv.customerId);
  if (couponAmount === null) return { ok: false as const, error: "coupon_invalid" };

  const items = patch.items ? patch.items.map((i) => normalizeLineDiscount(i)) : inv.items;
  const before = inv.items || [];
  const { checkBillStock, syncBillStock } = await import("./pos-store");
  const stockCheck = await checkBillStock(before, items);
  if (!stockCheck.ok) {
    return {
      ok: false as const,
      error: "out_of_stock",
      message: `${stockCheck.name} เหลือ ${stockCheck.stock} ชิ้น`,
    };
  }
  const subtotal = items.reduce((s, i) => s + i.amount, 0);
  const promoId = patch.promoId !== undefined ? patch.promoId : inv.promoId;
  const { discount: promoDiscount, label } = await calcPromoDiscount(promoId, subtotal);
  // ไม่ได้ส่งส่วนลดเพิ่มมา = คงส่วนลดเดิมไว้ (ส่วนลดพิเศษ/คูปอง) — เมื่อก่อนตกเป็น 0
  // ทำให้แก้แค่จำนวนคืน (ต่อคืน) แล้วส่วนลดที่ให้ลูกค้าไว้หายไปเงียบๆ
  let keptExtra = 0;
  if (patch.extraDiscount === undefined) {
    const { discount: oldPromo } = await calcPromoDiscount(inv.promoId, inv.subtotal);
    keptExtra = Math.max(0, (inv.discount || 0) - oldPromo);
  }
  const extra = Math.max(0, Math.round(patch.extraDiscount ?? keptExtra)) + couponAmount;
  const discount = Math.min(subtotal, promoDiscount + extra);
  const total = subtotal - discount;
  const deposit = Math.min(
    total,
    Math.max(0, Math.round(patch.deposit ?? inv.deposit ?? 0))
  );
  // จองคูปองก่อนเขียนบิล — แพ้ race (มีบิลอื่นใช้ไปก่อน) ก็ยังไม่แตะบิลนี้
  if (couponIds.length && !(await redeemCoupons(couponIds, id))) {
    return { ok: false as const, error: "coupon_invalid" };
  }

  inv.items = items;
  if (patch.catName) inv.catName = patch.catName;
  if (isValidDay(patch.issueDate) && patch.issueDate !== invoiceIssueDate(inv)) {
    inv.createdAt = dateStamp(patch.issueDate);
  }
  inv.subtotal = subtotal;
  inv.discount = discount;
  inv.total = total;
  inv.deposit = deposit;
  inv.promoId = promoId || undefined; // "" = เอาโปรออก
  inv.promoLabel = await withPointsLabel(id, label, inv.customerId);
  if (patch.packageId) {
    inv.packageId = patch.packageId;
    inv.packageUnits = patch.packageUnits && patch.packageUnits > 1 ? Math.round(patch.packageUnits) : undefined;
  }

  const sb = getSupabase();
  if (sb) {
    // บันทึกไม่ลง ต้องบอกหน้าเว็บ — เมื่อก่อนเงียบแล้วขึ้น "แก้ไขบิลแล้ว" ทั้งที่บิลไม่เปลี่ยน
    const { error } = await sb
      .from("invoices")
      .update(invoiceToRow(inv))
      .eq("id", id)
      .eq("tenant_id", requireTenantId());
    if (error) {
      for (const cid of couponIds) await unredeemCoupon(cid);
      return { ok: false as const, error: "save_failed", message: error.message };
    }
    if (patch.packageId) {
      const { error: pkErr } = await sb
        .from("invoices")
        .update({ package_id: inv.packageId, package_units: inv.packageUnits ?? null })
        .eq("id", id)
        .eq("tenant_id", requireTenantId());
      if (pkErr) return { ok: false as const, error: "save_failed", message: pkErr.message };
    }
  }
  await syncBillStock(id, before, items);
  return { ok: true as const, invoice: inv };
}

/**
 * ใส่คูปองเป็นส่วนลดเข้าบิลที่ออกไปแล้วทันที (ใช้ตอนแอดมินแลกแต้มแทนลูกค้าจากเมนูบิล)
 * ไม่แตะรายการ/โปร/มัดจำ — แค่บวกส่วนลดเพิ่ม แล้วคิดยอดสุทธิใหม่
 * ส่วนลดเกินยอดที่ยังค้างไม่ได้ (เงินที่รับไปแล้วจะเกินยอดบิล)
 */
export async function applyCouponToInvoice(id: string, couponId: string) {
  const inv = await getInvoice(id);
  if (!inv) return { ok: false as const, error: "not_found" };
  if (inv.status === "paid") return { ok: false as const, error: "already_paid" };
  const coupon = await getCoupon(couponId);
  if (
    !coupon ||
    coupon.status !== "active" ||
    (coupon.customerId && coupon.customerId !== inv.customerId)
  ) {
    return { ok: false as const, error: "coupon_invalid" };
  }
  const amount = Math.max(0, Math.round(coupon.amount || 0));
  const received = inv.depositReceivedAt ? inv.deposit || 0 : 0;
  if (amount > Math.max(0, inv.total - received)) {
    return { ok: false as const, error: "exceeds_due" };
  }
  const redeemed = await redeemCoupon(couponId, id);
  if (!redeemed.ok) return { ok: false as const, error: "coupon_invalid" };

  const discount = Math.min(inv.subtotal, (inv.discount || 0) + amount);
  const total = inv.subtotal - discount;
  const { label: calcLabel } = await calcPromoDiscount(inv.promoId, inv.subtotal);
  // โปรถูกลบไปแล้ว = คงชื่อโปรเดิมไว้ (ตัดส่วน "แลกแต้ม" เดิมออกก่อน กันซ้ำ)
  const baseLabel = calcLabel ?? (inv.promoId ? inv.promoLabel?.split(" + ")[0] : undefined);
  const promoLabel = await withPointsLabel(id, baseLabel, inv.customerId);
  const next = { ...inv, discount, total, promoLabel, deposit: Math.min(total, inv.deposit || 0) };
  const sb = getSupabase();
  if (sb) {
    const { error } = await sb
      .from("invoices")
      .update(invoiceToRow(next))
      .eq("id", id)
      .eq("tenant_id", requireTenantId());
    if (error) {
      await unredeemCoupon(couponId);
      return { ok: false as const, error: "save_failed", message: error.message };
    }
  } else {
    Object.assign(inv, next);
  }
  return { ok: true as const, invoice: next, amount };
}

/**
 * ผูกบิลเข้ากับนัดด้วยมือ — ใช้ตอนบิลไม่มีนัดผูกอยู่ (เช่นบิลเก่าก่อนมีระบบผูกอัตโนมัติ
 * หรือพิมพ์บิลเองไม่ได้ดึงจากนัด) ทำให้ปุ่มส่งการ์ดที่ต้องอิงนัด (แจ้งเตือนนัด/ส่งชุดการ์ด)
 * กลับมาใช้ได้ ไม่แตะยอดเงิน จึงทำได้แม้บิลจะปิดจ่ายแล้วก็ตาม
 */
/**
 * เปลี่ยนชื่อน้องในบิล (หัวบิล + รายการ) — ใช้ตอนแก้ชื่อน้องที่หน้าลูกค้า (ดู cat-rename.ts)
 * แก้แค่ชื่อ ไม่แตะยอดเงิน/สถานะ บิลที่จ่ายแล้วก็แก้ได้ (เอกสารทางการไม่พิมพ์ชื่อน้อง)
 */
export async function setInvoiceCatNames(id: string, catName: string, items: InvoiceItem[]) {
  const sb = getSupabase();
  if (sb) {
    await sb
      .from("invoices")
      .update({ cat_name: catName, items })
      .eq("id", id)
      .eq("tenant_id", requireTenantId());
    return;
  }
  const inv = mem.find((i) => i.id === id);
  if (inv) {
    inv.catName = catName;
    inv.items = items;
  }
}

export async function linkInvoiceToBooking(id: string, bookingId: string) {
  const inv = await getInvoice(id);
  if (!inv) return { ok: false as const, error: "not_found" };
  inv.bookingId = bookingId;
  const sb = getSupabase();
  if (sb) {
    await sb
      .from("invoices")
      .update({ booking_id: bookingId })
      .eq("id", id)
      .eq("tenant_id", requireTenantId());
  }
  return { ok: true as const, invoice: inv };
}

/** ลบบิล + รายการบัญชีที่ผูกกับบิลนั้น (ไม่ให้ยอดค้าง) */
/** ลบบิล (ย้ายลงถังขยะ กู้คืนได้) + ลบรายการบัญชีที่ผูก (กู้คืนตอน restore) */
export async function deleteInvoice(id: string) {
  const inv = await getInvoice(id);
  if (!inv) return { ok: false as const, error: "not_found" };
  // บิลที่ยกเลิกนัดแล้วโอนยอดเป็นเครดิตไปแล้ว — ลบบิลจะถอนรายรับ/แต้ม แต่เครดิตยังอยู่ (ได้ฟรี)
  if (await findCancelCreditTopup(id)) {
    return { ok: false as const, error: "converted_to_credit" };
  }

  // ต้องอ่านยอดที่หักเครดิต Member ไปก่อน "ลบรายรับ" ข้างล่าง ไม่งั้นรายการที่ใช้คำนวณ
  // ยอดคืนจะหายไปก่อนอ่านทัน แล้วจะคำนวณได้ 0 เสมอ (คืนเครดิตให้ลูกค้าไม่ได้เลย)
  let memberDeducted = 0;
  if (inv.customerId && inv.status === "paid" && inv.paymentMethod === "member_credit") {
    const all = await listFinance();
    memberDeducted = all
      .filter((r) => r.invoiceId === id && r.category === "member" && r.type === "income")
      .reduce((s, r) => s + r.amount, 0);
  }

  await deleteFinanceByInvoice(id);
  // ลบบิลแล้วต้องหายจากประวัติใช้บริการด้วย — เดิมเหลือแถวค้าง (บิลซ้ำที่ลบไปยังโผล่ในประวัติ)
  await deleteServiceRecordByInvoice(id);

  // สินค้าหน้าร้านในบิล → คืนเข้าสต็อก
  const { syncBillStock } = await import("./pos-store");
  await syncBillStock(id, inv.items, []);

  // ลบบิลที่หักคอร์สไป → คืนสิทธิ์ให้ลูกค้าด้วย ไม่งั้นสิทธิ์หายไปเฉยๆ
  // ไม่เช็คว่าจ่ายแล้วหรือยัง เพราะคอร์สถูกหักตอน "ออกบิล" ไม่ใช่ตอนจ่าย
  // (เดิมเช็ค status==="paid" ทำให้ลบบิลที่ยังไม่จ่าย สิทธิ์ที่หักไปหายเลย)
  if (inv.packageId) {
    const { refundPackageUse } = await import("./packages-store");
    await refundPackageUse(inv.packageId, inv.packageUnits || 1);
  }

  // ลบบิลที่เคยใช้คูปอง → คืนคูปองให้ลูกค้าใช้ใหม่ได้ ไม่งั้นคูปองค้างสถานะ "ใช้แล้ว" ตลอดไป
  // ทั้งที่ส่วนลดของบิลนั้นหายไปพร้อมบิลแล้ว (ต่างจากยกเลิกการชำระ ซึ่งบิล+ส่วนลดยังอยู่
  // จึงห้ามคืนคูปองตรงนั้น ไม่งั้นคูปองเดียวจะเอาไปลดบิลอื่นซ้ำได้อีก)
  // (บิลเดียวมีคูปองได้หลายใบ เช่น แลกแต้มเพิ่มทีหลัง — คืนให้ครบทุกใบ)
  for (const used of await findCouponsByInvoice(id)) await unredeemCoupon(used.id);

  if (inv.customerId) {
    // ลบบิลที่จ่ายด้วยเครดิต Member ไปแล้ว → คืนเครดิตด้วย (revertInvoicePaid ทำแบบนี้
    // อยู่แล้ว แต่ "ลบ" ตรงๆ ไม่เคยคืนเครดิตเลย ทำให้เครดิตหายฟรีถ้าลบแทนยกเลิกการชำระ)
    if (memberDeducted > 0) await restoreMemberCredit(inv.customerId, memberDeducted);
    // ถอนแต้มที่เคยให้จากบิลนี้ (แบบเดียวกับ revertInvoicePaid) — ลบบิลแทนยกเลิกก็ไม่ควรมีแต้มค้าง
    if (inv.status === "paid" && inv.lineUserId && (inv.pointsEarned || 0) > 0) {
      const { addPoints } = await import("./points-store");
      await addPoints(
        inv.lineUserId,
        -(inv.pointsEarned || 0),
        `ลบบิล ${inv.id}`,
        `Deleted invoice ${inv.id}`,
        inv.customerName
      );
    }
  }
  const now = new Date().toISOString();
  const sb = getSupabase();
  if (sb) {
    try {
      const { error } = await sb
        .from("invoices")
        .update({ deleted_at: now })
        .eq("id", id)
        .eq("tenant_id", requireTenantId());
      if (error) throw new Error(error.message);
    } catch {
      // ยังไม่ได้รัน migration deleted_at → ลบจริงไปเลย (กู้ไม่ได้)
      await sb
        .from("invoices")
        .delete()
        .eq("id", id)
        .eq("tenant_id", requireTenantId());
    }
  } else {
    const i = mem.findIndex((x) => x.id === id);
    if (i >= 0) mem[i].deletedAt = now;
  }
  return { ok: true as const };
}

/** กู้บิลจากถังขยะ */
export async function restoreInvoice(id: string) {
  // กู้บิล → ตัดสต็อกสินค้าหน้าร้านกลับคืน (ตอนลบเคยคืนเข้าสต็อกไว้)
  const trashed = (await listTrashedInvoices()).find((x) => x.id === id);
  if (trashed) {
    const { syncBillStock } = await import("./pos-store");
    await syncBillStock(id, [], trashed.items);
  }
  const sb = getSupabase();
  if (sb) {
    await sb
      .from("invoices")
      .update({ deleted_at: null })
      .eq("id", id)
      .eq("tenant_id", requireTenantId());
  } else {
    const i = mem.findIndex((x) => x.id === id);
    if (i >= 0) mem[i].deletedAt = undefined;
  }
  return { ok: true as const };
}

export async function markInvoiceSent(id: string) {
  const inv = await getInvoice(id);
  if (!inv) return null;
  inv.sentAt = new Date().toISOString();

  const sb = getSupabase();
  if (sb) {
    await sb
      .from("invoices")
      .update({ sent_at: inv.sentAt })
      .eq("id", id)
      .eq("tenant_id", requireTenantId());
  }
  return inv;
}

/**
 * บิลที่กำลังปิดอยู่ในคำขอนี้ — กันกดรับเงินซ้อนกันหลายครั้งพร้อมกัน
 *
 * ระหว่างเช็ค "จ่ายหรือยัง" กับตอนเขียนจริง มี await คั่นอยู่หลายจุด สองคำขอที่เข้ามา
 * พร้อมกันจึงผ่านด่านเช็คไปได้ทั้งคู่ ฝั่ง Supabase มี conditional update กันไว้อีกชั้น
 * แต่โหมดหน่วยความจำ (dev / ต่อฐานข้อมูลไม่ได้) ไม่มีอะไรกัน — กดรัวสามที
 * ก็ลงรายรับสามรอบและแจกแต้มสามรอบ
 */
const payingNow = new Set<string>();

/** บิลทั้งหมดที่ผูกกับนัดเหล่านี้ (ไม่รวมบิลในถังขยะ) */
/**
 * บิลที่ยังเปิดอยู่ของนัดนี้ — นับรวมบิลของ "บ้านเดียวกัน นัดเดียวกัน" ด้วย
 *
 * บิลรวมทั้งบ้านผูก bookingId ไว้แค่ตัวเดียว ถ้าเรียกเก็บมัดจำจากการ์ดของน้องอีกตัว
 * เดิมหาบิลไม่เจอ → มัดจำไปตกเป็นเครดิตล่วงหน้าแทน บิลจริงเลยไม่มีมัดจำ
 * ตอนรับเงินต้องมานั่งกรอกยอดมัดจำซ้ำ
 */
export async function findOpenInvoiceForBooking(bookingId: string) {
  const list = await listInvoices();
  const direct = list.filter((i) => i.bookingId === bookingId);
  const open = direct.find((i) => i.status !== "paid");
  if (open) return open;
  try {
    const { getBooking, listBookingsByCustomerName } = await import("./bookings-store");
    const { bookingGroupKey } = await import("./booking-group");
    const bk = await getBooking(bookingId);
    if (bk) {
      const key = bookingGroupKey(bk);
      const ids = new Set(
        (await listBookingsByCustomerName(bk.customerName))
          .filter((b) => bookingGroupKey(b) === key)
          .map((b) => b.id)
      );
      const groupOpen = list.find(
        (i) => i.status !== "paid" && !!i.bookingId && ids.has(i.bookingId)
      );
      if (groupOpen) return groupOpen;
      // บ้านเดียวกันจ่ายจบไปแล้ว แต่บิลผูกไว้กับนัดของน้องอีกตัว → ยังนับว่านัดนี้มีบิลแล้ว
      // (เมื่อก่อนคืนว่าไม่มีบิล การ์ดอาบก่อนกลับเลยขึ้น "ยังไม่ออกบิล" + ปุ่มออกบิล เสี่ยงออกบิลซ้ำ)
      if (!direct[0]) {
        const groupAny = list.find((i) => !!i.bookingId && ids.has(i.bookingId));
        if (groupAny) return groupAny;
      }
    }
  } catch {
    /* หานัดไม่เจอ — ใช้เฉพาะบิลที่ผูกตรง */
  }
  return direct[0];
}

/**
 * ย้ายมัดจำที่เรียกเก็บไว้ก่อนมีบิล (เครดิตมัดจำล่วงหน้าของลูกค้า) เข้าบิลนี้ แล้วนับว่า "รับมัดจำแล้ว"
 * ใช้กับบิลที่ออกไปก่อนแล้วแต่มัดจำไปค้างเป็นเครดิต — ไม่ต้องกรอกยอดเอง
 * รายรับ: ถ้าเคยกดรับมัดจำล่วงหน้า (มีรายรับอยู่แล้ว) แค่ผูกเข้าบิล ไม่ลงซ้ำ ไม่งั้นลงรายรับก้อนมัดจำให้
 */
export async function applyDepositCreditToInvoice(id: string) {
  const inv = await getInvoice(id);
  if (!inv || inv.status === "paid") return { ok: false as const, error: "invalid" };
  if ((inv.deposit || 0) > 0) return { ok: false as const, error: "has_deposit" };
  const customer = await getCustomer(inv.customerId);
  const amount = Math.min(inv.total, Math.round(customer?.depositCredit || 0));
  if (amount <= 0) return { ok: false as const, error: "no_credit" };

  await adjustDepositCredit(inv.customerId, -amount);
  await attachAdvanceIncomeToInvoice(inv.customerId, id, amount);
  await updateInvoice(id, { deposit: amount });
  await markDepositFromCredit(inv, amount);

  const already = await incomeForInvoice(id);
  if (already < amount) {
    const res = await receiveInvoiceDeposit(id);
    if (!res.ok) return res;
  } else {
    const receivedAt = new Date().toISOString();
    const sb = getSupabase();
    if (sb) {
      try {
        await sb.from("invoices").update({ deposit_received_at: receivedAt }).eq("id", id).eq("tenant_id", requireTenantId());
      } catch {
        /* ยังไม่ได้รัน migration — ข้าม */
      }
    } else {
      const m = mem.find((x) => x.id === id);
      if (m) m.depositReceivedAt = receivedAt;
    }
  }
  return {
    ok: true as const,
    deposit: amount,
    remaining: Math.max(0, inv.total - amount),
  };
}

/** จดไว้ที่บิลว่ามัดจำส่วนนี้หักมาจากเครดิตมัดจำล่วงหน้า — การ์ดบิลจะได้บอกที่มาของมัดจำได้ */
async function markDepositFromCredit(inv: InvoiceRecord, amount: number) {
  inv.depositFromCredit = amount;
  const sb = getSupabase();
  if (sb) {
    await healWrite("invoices", ["deposit_from_credit"], () =>
      sb.from("invoices").update({ deposit_from_credit: amount }).eq("id", inv.id).eq("tenant_id", requireTenantId())
    );
  } else {
    const m = mem.find((x) => x.id === inv.id);
    if (m) m.depositFromCredit = amount;
  }
}

export async function listInvoicesForBookings(bookingIds: string[]) {
  if (bookingIds.length === 0) return [];
  const sb = getSupabase();
  let list: InvoiceRecord[];
  if (sb) {
    const { data } = await sb.from("invoices").select("*").eq("tenant_id", requireTenantId()).in("booking_id", bookingIds);
    list = ((data as InvoiceRow[] | null) || []).map(rowToInvoice);
  } else {
    list = mem.filter((i) => i.bookingId && bookingIds.includes(i.bookingId));
  }
  return list
    .filter((i) => !i.deletedAt)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** หมวดของรายรับ "รับเงินบางส่วน" — ไม่ถูกลบตอนกด "ยกเลิกการชำระ" เพราะเป็นเงินที่รับมาจริงแล้ว */
export const PARTIAL_PAYMENT_CATEGORY = "รับเงินบางส่วน";

/**
 * รับเงินบางส่วนของบิล (เช่น ลูกค้าพักยาว จ่ายเป็นงวด) — ลงรายรับตามวันที่รับเงินจริง แต่ยังไม่ปิดบิล
 *
 * ไม่คิดเงินซ้ำ: ทุกงวดผูก invoiceId ไว้ ตอนปิดบิล markInvoicePaid จะคิดเฉพาะ
 * "ยอดบิล − เงินที่รับไปแล้วของบิลนี้" และงวดนี้รับได้ไม่เกินยอดที่ยังค้างอยู่
 * ถ้างวดนี้ทำให้จ่ายครบพอดี จะปิดบิลให้เลย (ปิดแล้วไม่ลงรายรับเพิ่ม เพราะไม่มียอดค้าง)
 */
export async function receiveInvoicePayment(
  id: string,
  amount: number,
  paymentMethod: "transfer" | "cash" = "transfer"
) {
  const inv = await getInvoice(id);
  if (!inv || inv.status === "paid") return { ok: false as const, error: "invalid" };
  if (await findCancelCreditTopup(id)) return { ok: false as const, error: CONVERTED_MSG };
  if (payingNow.has(id)) return { ok: false as const, error: "busy" };
  payingNow.add(id);
  try {
    const already = await incomeForInvoice(id);
    const due = Math.max(0, inv.total - already);
    const amt = Math.round(Number(amount) || 0);
    if (amt <= 0) return { ok: false as const, error: "bad_amount" };
    if (due <= 0) return { ok: false as const, error: "nothing_due" };
    if (amt > due) return { ok: false as const, error: "over_due", due };

    await addFinanceEntry({
      type: "income",
      amount: amt,
      category: PARTIAL_PAYMENT_CATEGORY,
      description: `${inv.catName} · ${inv.customerName} — รับเงินบางส่วน${
        paymentMethod === "cash" ? " (เงินสด)" : ""
      } (บิล ${inv.id})`,
      date: bangkokToday(),
      customerId: inv.customerId,
      invoiceId: inv.id,
    });

    // เก็บยอด "รับแล้ว" ไว้ในช่องมัดจำของบิล — หน้าบิลจะได้โชว์ยอดคงเหลือถูก
    const received = already + amt;
    inv.deposit = Math.min(inv.total, received);
    inv.depositReceivedAt = new Date().toISOString();
    const sb = getSupabase();
    if (sb) {
      await sb.from("invoices").update({ deposit: inv.deposit }).eq("tenant_id", requireTenantId()).eq("id", id);
      await healWrite("invoices", ["deposit_received_at"], () => sb.from("invoices").update({ deposit_received_at: inv.depositReceivedAt }).eq("tenant_id", requireTenantId()).eq("id", id));
    } else {
      const m = mem.find((x) => x.id === id);
      if (m) {
        m.deposit = inv.deposit;
        m.depositReceivedAt = inv.depositReceivedAt;
      }
    }
    return {
      ok: true as const,
      received,
      remaining: Math.max(0, inv.total - received),
      fullyPaid: received >= inv.total,
    };
  } finally {
    payingNow.delete(id);
  }
}



export async function markInvoicePaid(
  id: string,
  paymentMethod: "transfer" | "member_credit" | "cash" | "package" = "transfer",
  /** ช่องทางที่ร้านเพิ่มเอง (ตั้งค่า › บัญชี) เช่น บัตรเครดิต — จดไว้ในรายการรายรับ */
  channel?: string
) {
  if (payingNow.has(id)) return { ok: false as const, error: "already_paid" };
  if (await findCancelCreditTopup(id)) return { ok: false as const, error: CONVERTED_MSG };
  payingNow.add(id);
  try {
    return await markInvoicePaidInner(id, paymentMethod, channel);
  } finally {
    payingNow.delete(id);
  }
}

async function markInvoicePaidInner(
  id: string,
  paymentMethod: "transfer" | "member_credit" | "cash" | "package" = "transfer",
  channel?: string
) {
  const inv = await getInvoice(id);
  if (!inv || inv.status === "paid") return { ok: false as const, error: "invalid" };

  // ยอดที่ลงบัญชีไปแล้วของบิลนี้ (เช่น มัดจำที่กดรับไปก่อน) → รอบนี้เก็บแค่ "ที่เหลือจริง"
  const alreadyReceived = await incomeForInvoice(id);
  const settleAmount = Math.max(0, inv.total - alreadyReceived);

  // ปิดบิลแบบ "หักจากคอร์ส" — ได้เฉพาะบิลที่หักคอร์สไว้และไม่มียอดต้องเก็บเพิ่ม (ไม่มีเงินเข้า)
  if (paymentMethod === "package" && (!inv.packageId || settleAmount > 0)) {
    return { ok: false as const, error: "package_not_covered" };
  }

  const customer = await getCustomer(inv.customerId);
  if (paymentMethod === "member_credit") {
    if (!customer || customer.memberCredit < settleAmount) {
      return { ok: false as const, error: "insufficient_credit" };
    }
    if (settleAmount > 0) await deductMemberCredit(inv.customerId, settleAmount);
  }

  inv.status = "paid";
  inv.paymentMethod = paymentMethod;
  // ลงวันที่ตาม "วันที่ออกบิล" ที่ร้านเลือกไว้ (ค่าเริ่มต้น = วันที่กดออกบิล)
  // เมื่อก่อนใช้วันเข้าพัก/วันนัด — ร้านแจ้งว่าใบเสร็จต้องเป็นวันที่ออกบิล ไม่ใช่วันเข้าพัก
  // เก็บเวลาจริงของการกดไว้ท้ายวันที่ จะได้เรียงลำดับในวันเดียวกันได้ถูก
  inv.paidAt = dateStamp(invoiceIssueDate(inv));
  // จ่ายด้วยเครดิต Member ไม่ให้แต้ม — ลูกค้าได้ของแถม/ส่วนลดตอนซื้อเครดิตไปแล้ว
  // ให้แต้มอีกจะเป็นการได้ประโยชน์ซ้ำสองรอบจากเงินก้อนเดียว (ปิดได้ในตั้งค่า)
  const bizCfg = (await getSiteConfig()).business;
  const skipPoints = paymentMethod === "member_credit" && bizCfg.noPointsOnMemberCredit !== false;
  // ยอดที่ขายคอร์ส/เครดิตไม่นับเป็นฐานแต้ม — ลูกค้าจะได้แต้มตอนเอาคอร์สมาใช้บริการแล้ว
  // (และคอร์สแบบเครดิตให้แต้มตอนเติมอยู่แล้ว) ไม่งั้นเงินก้อนเดียวได้แต้มสองรอบ
  const packageSales = (inv.items || [])
    .filter((it) => it.kind === "package")
    .reduce((sum, it) => sum + Math.max(0, it.amount || 0), 0);
  const pointsBase = Math.max(0, inv.total - packageSales);
  inv.pointsEarned = skipPoints ? 0 : Math.floor(pointsBase / bizCfg.pointsRate);

  const sb = getSupabase();
  if (sb) {
    // ปิดบิลแบบมีเงื่อนไข: อัปเดตได้เฉพาะตอนที่ยัง "ไม่ paid" เท่านั้น
    // ถ้าอีกคลิกหนึ่ง (หรืออีกเครื่อง) ปิดไปก่อนแล้ว จะไม่มีแถวถูกแก้ → หยุดตรงนี้
    // ไม่งั้นจะลงรายรับซ้ำ / ให้แต้มซ้ำ / หักเครดิต Member ซ้ำ
    const { data: claimed } = await sb
      .from("invoices")
      .update({
        status: inv.status,
        payment_method: inv.paymentMethod,
        paid_at: inv.paidAt,
        points_earned: inv.pointsEarned,
      })
      .eq("id", id)
      .eq("tenant_id", requireTenantId())
      .neq("status", "paid")
      .select("id");
    if (!claimed || claimed.length === 0) {
      // แพ้การแข่ง — คืนเครดิต Member ที่เพิ่งหักไป แล้วรายงานว่าปิดไปแล้ว
      // (ปรับยอดเฉยๆ ไม่ใช่เติมเงินใหม่ — ไม่งั้นจะขึ้นรายรับปลอมทั้งที่ไม่มีเงินเข้าจริง)
      if (paymentMethod === "member_credit" && settleAmount > 0) {
        await restoreMemberCredit(inv.customerId, settleAmount);
      }
      return { ok: false as const, error: "already_paid" };
    }
  }

  if (inv.lineUserId && inv.pointsEarned > 0) {
    await addPoints(
      inv.lineUserId,
      inv.pointsEarned,
      `ใช้บริการ ${inv.total} บาท`,
      `Service payment ${inv.total} THB`,
      inv.customerName
    );
  }

  // สรุปรายการแบบสั้นๆ ไม่ซ้ำ — ของเดิมต่อ label ดิบทุกรายการเข้าด้วยกัน (มีชื่อน้อง/พันธุ์/ไซส์/ตัวคูณ
  // ห้อยท้ายทุกอัน) พอบิลมีหลายตัว/หลายรายการ ยอดในหน้ารายรับ-รายจ่ายเลยยาวจนอ่านไม่ไหว
  const serviceSummary = summarizeInvoiceItems(inv.items);

  // บันทึกรายรับเฉพาะ "ยอดคงเหลือจริง" ที่เก็บรอบนี้ (มัดจำถูกบันทึกไปก่อนแล้ว)
  //
  // ตัดเครดิต Member ไม่ใช่รายรับ — เงินเข้าร้านไปแล้วตอนลูกค้าซื้อเครดิต
  // (topupMemberCredit ลงรายรับหมวด "member" ให้ตอนนั้น) ถ้าลงอีกรอบตอนใช้
  // ยอดขายจะบวมเป็นสองเท่าของเงินที่รับมาจริง ตอนใช้จึงแค่ตัดหนี้ที่รับล่วงหน้าไว้
  if (settleAmount > 0 && paymentMethod !== "member_credit") {
    const isRemainder = alreadyReceived > 0;
    await addFinanceEntry({
      type: "income",
      amount: settleAmount,
      category: serviceSummary,
      description: `${inv.catName} · ${inv.customerName} — ${serviceSummary}${
        isRemainder ? " (ยอดคงเหลือ)" : ""
      }${channel ? ` · จ่ายด้วย ${channel}` : ""}`,
      date: inv.paidAt.slice(0, 10),
      customerId: inv.customerId,
      invoiceId: inv.id,
    });
  }

  // มัดจำที่รับไว้ก่อน (คนละวัน/คนละเดือน) ย้ายมานับในวันที่บิลด้วย — ไม่งั้นบิลที่มัดจำครบยอด
  // ไม่มีรายรับในวันที่บิลเลย หน้าการเงินของเดือนนั้นขึ้น 0 ทั้งที่หน้าบิลบอกว่ารับครบแล้ว
  await alignInvoiceIncomeDates(inv);

  await addServiceRecord({
    customerId: inv.customerId,
    catName: inv.catName,
    service: inv.items.map((i) => i.label).join(", "),
    date: inv.paidAt.slice(0, 10),
    amount: inv.total,
    invoiceId: inv.id,
    bookingId: inv.bookingId,
  });

  await grantSoldCourses(inv);

  const updatedCustomer = await getCustomer(inv.customerId);
  return {
    ok: true as const,
    invoice: inv,
    customer: updatedCustomer,
    settleAmount,
    alreadyReceived,
  };
}

/**
 * 🎫 เปิดคอร์สให้ใช้ก่อน — เฉพาะบิลที่ร้านกดเอง (ลูกค้ามาใช้ก่อนจ่ายครบ)
 * ปกติคอร์สในบิลจะได้ตอนจ่ายครบ · ปุ่มนี้ให้คอร์สเลยตอนบิลยังค้าง
 * จำ packageIds ไว้ในบรรทัด — พอรับเงินที่เหลือครบ ระบบจะไม่ให้คอร์สซ้ำอีกชุด
 */
export async function grantSoldCoursesEarly(id: string) {
  const inv = await getInvoice(id);
  if (!inv) return { ok: false as const, error: "ไม่พบบิล" };
  if (inv.status === "paid") return { ok: false as const, error: "บิลนี้จ่ายครบแล้ว คอร์สได้ไปแล้ว" };
  const pending = (inv.items || []).filter(
    (it) => isSaleLine(it) && !it.packageIds?.length
  );
  if (!pending.length) {
    return { ok: false as const, error: "บิลนี้ไม่มีคอร์สที่เลือกจากรายการ หรือเปิดคอร์สไปแล้ว" };
  }
  await grantSoldCourses(inv);
  const granted = pending.filter((it) => it.packageIds?.length);
  if (!granted.length) return { ok: false as const, error: "เปิดคอร์สไม่สำเร็จ (คอร์สถูกลบไปแล้ว?)" };
  return { ok: true as const, invoice: inv, names: granted.map((it) => it.label) };
}

/**
 * บรรทัด "ขายคอร์ส" ที่เลือกคอร์สจากรายการ → จ่ายบิลแล้วเพิ่มคอร์สให้ลูกค้าเลย
 * (เหมือนกดยืนยันออร์เดอร์ในขายคอร์ส) ไม่ลงรายรับซ้ำ เพราะบิลลงรายรับไปแล้ว
 * จำ id คอร์สที่สร้างไว้ในบรรทัด — ยกเลิกการชำระแล้วรับเงินใหม่จะไม่ได้คอร์สเพิ่มอีกชุด
 */
/** บรรทัดขายที่จ่ายแล้วระบบให้ของเอง — คอร์สที่ตั้งไว้ หรือเติมเครดิตยอดเอง */
export function isSaleLine(it: Pick<InvoiceItem, "kind" | "offerId" | "customCredit">): boolean {
  return it.kind === "package" && (Boolean(it.offerId) || Boolean(it.customCredit));
}

async function grantSoldCourses(inv: InvoiceRecord) {
  const lines = (inv.items || []).filter(
    (it) => isSaleLine(it) && !it.packageIds?.length
  );
  if (!lines.length || !inv.customerId) return;
  const allGranted: { id: string; unit?: string; roomType?: string; totalUses: number }[] = [];
  try {
    const { listPackageOffers, sellOfferItems } = await import("./package-shop-store");
    const offers = await listPackageOffers();
    for (const it of lines) {
      // เติมเครดิตยอดเท่าไหร่ก็ได้ — เติม ยอดบรรทัด + แถม ครั้งเดียว ไม่ลงรายรับซ้ำ
      if (!it.offerId && it.customCredit) {
        const { topupMemberCredit, BILL_CREDIT_NOTE } = await import("./customers-store");
        const res = await topupMemberCredit(inv.customerId, {
          paidAmount: Math.max(0, Math.round(it.amount || 0)),
          bonusAmount: Math.max(0, Math.round(it.creditBonus || 0)),
          note: `${BILL_CREDIT_NOTE} ${inv.id}: ${it.label || "เติมเครดิต Member"}`,
          noIncome: true,
        });
        if (res) it.packageIds = [res.topup.id];
        continue;
      }
      const o = offers.find((x) => x.id === it.offerId);
      if (!o) continue;
      // เครดิต Member — เติมยอดให้ลูกค้า (ราคา + แถม) ไม่ลงรายรับซ้ำเพราะบิลลงไปแล้ว
      if (o.kind === "credit") {
        const { topupMemberCredit, BILL_CREDIT_NOTE } = await import("./customers-store");
        const bonus = Math.max(0, (o.creditAmount ?? o.price) - o.price);
        const qty = Math.max(1, it.qty || 1);
        const ids: string[] = [];
        for (let n = 0; n < qty; n++) {
          const res = await topupMemberCredit(inv.customerId, {
            paidAmount: Math.round((it.amount || 0) / qty),
            bonusAmount: bonus,
            note: `${BILL_CREDIT_NOTE} ${inv.id}: ${o.name}`,
            noIncome: true,
          });
          if (res) ids.push(res.topup.id);
        }
        if (ids.length) it.packageIds = ids;
        continue;
      }
      const items = o.items?.length
        ? o.items
        : [
            {
              unit: o.kind === "nights" ? ("night" as const) : ("use" as const),
              paid: o.totalUses,
              roomType: o.roomType,
              groomProgram: o.groomProgram,
            },
          ];
      const qty = Math.max(1, it.qty || 1);
      const ids: string[] = [];
      const granted: { id: string; unit?: string; roomType?: string; totalUses: number }[] = [];
      for (let n = 0; n < qty; n++) {
        const made = await sellOfferItems({
          customerId: inv.customerId,
          customerName: inv.customerName,
          name: o.name,
          price: Math.round((it.amount || 0) / qty),
          items,
          noIncome: true,
        });
        ids.push(...made.map((p) => p.id));
        granted.push(...made);
      }
      it.packageIds = ids;
      allGranted.push(...granted);
    }
    const sb = getSupabase();
    if (sb) await sb.from("invoices").update({ items: inv.items }).eq("id", inv.id);
  } catch (e) {
    console.error("grantSoldCourses", e);
  }
  if (inv.bookingId && allGranted.length) {
    try {
      await deductCourseForBookedStay(inv, allGranted);
    } catch (e) {
      console.error("deductCourseForBookedStay", e);
    }
  }
}

/**
 * บิลซื้อคอร์สที่ผูกกับนัดเข้าพัก — จ่ายครบแล้วหักคืนของนัดนั้นจากคอร์สที่เพิ่งได้ให้เลย
 * ออกเป็นบิลค่าห้องอีกใบ (หักคอร์ส ยอด 0) เหมือนพนักงานออกบิลค่าห้องแล้วเลือกคอร์สเอง
 * ระบบต่อคืน/เลื่อนวันจะได้เห็นว่านัดนี้คิดค่าห้องไปแล้วกี่คืน
 * นัดที่มีบิลค่าห้องอยู่แล้วไม่ทำซ้ำ · คืนเกินคอร์ส/ค่าแมวตัวที่เกิน = บิลค้างไว้เก็บเพิ่ม
 */
async function deductCourseForBookedStay(
  inv: InvoiceRecord,
  granted: { id: string; unit?: string; roomType?: string; totalUses: number }[]
) {
  const { getBooking } = await import("./bookings-store");
  const bk = await getBooking(inv.bookingId!);
  if (!bk || bk.status === "cancelled" || !bk.checkin || !bk.checkout || !bk.room) return;
  // ย้ายห้องกลางทาง — คนละห้องคนละราคา ให้ร้านออกบิลค่าห้องแล้วเลือกหักคอร์สเอง
  if (bk.roomSegments?.length) return;
  const { nightsBetween, findGroupSiblings } = await import("./stay-sync");
  const nights = nightsBetween(bk.checkin, bk.checkout);
  if (nights <= 0) return;
  const pkg = granted.find((p) => p.unit === "night" && (!p.roomType || p.roomType === bk.room));
  if (!pkg) return;
  const { isRoomLine, roomLineLabel } = await import("./stay-line");
  const siblings = await findGroupSiblings(bk).catch(() => []);
  const ids = [bk.id, ...siblings.map((s) => s.id)];
  const billed = (await listInvoicesForBookings(ids)).some((i) => (i.items || []).some(isRoomLine));
  if (billed) return;

  const cfg = await getSiteConfig();
  const room = (cfg.rooms || []).find((r) => r.id === bk.room);
  if (!room) return;
  const { roomPricing, roomNightPrice } = await import("./room-board");
  // น้องทุกตัวในบ้านที่อยู่ห้องเดียวกัน (ห้องเดียว) — เกินจำนวนที่รวมในราคา คิดค่าแมวเพิ่ม
  const sameRoom = [bk, ...siblings].filter(
    (b) => b.room === bk.room && (b.roomUnit ?? null) === (bk.roomUnit ?? null)
  );
  const unit = roomNightPrice(Number(room.price) || 0, roomPricing(room), sameRoom.length);
  const { consumePackage } = await import("./packages-store");
  const use = Math.min(nights, pkg.totalUses);
  const used = await consumePackage(pkg.id, use);
  if (!used.ok) return;
  const cats = sameRoom.map((b) => b.catName).filter(Boolean);
  const stay = await createInvoice({
    customerId: inv.customerId,
    lineUserId: inv.lineUserId,
    customerName: inv.customerName,
    catName: cats.join(", ") || inv.catName,
    items: [
      {
        kind: "room",
        label: roomLineLabel(`ห้อง ${room.name}`, nights),
        qty: nights,
        unitAmount: unit,
        amount: unit * nights,
      },
    ],
    // คืนที่หักคอร์ส = จ่ายไปแล้วตอนซื้อคอร์ส
    extraDiscount: unit * use,
    bookingId: bk.id,
    packageId: pkg.id,
    packageUnits: use,
  });
  if (stay.total <= 0) await markInvoicePaid(stay.id, "cash");
}

/**
 * ยกเลิกการชำระ (กดผิด) — คืนบิลกลับเป็น "รอชำระ" + ย้อนผลทั้งหมด:
 * ลบรายรับยอดชำระ (คงมัดจำ), คืนแต้ม, คืนเครดิต Member, ลบประวัติบริการ
 */
export async function revertInvoicePaid(id: string) {
  const inv = await getInvoice(id);
  if (!inv || inv.status !== "paid") {
    return { ok: false as const, error: "not_paid" };
  }
  // ยอดบิลนี้ถูกโอนเป็นเครดิต (🔁 ยกเลิกนัด) ไปแล้ว — ต้องยกเลิกรายการเครดิตนั้นก่อน
  // ไม่งั้นรายรับ/แต้มถูกถอน แต่ลูกค้ายังถือเครดิตเท่ายอดบิลอยู่
  if (await findCancelCreditTopup(id)) {
    return { ok: false as const, error: "converted_to_credit" };
  }

  // คืนเครดิต Member ที่หักไป
  if (inv.paymentMethod === "member_credit") {
    // บิลเก่า (ก่อนเลิกลงรายรับซ้ำตอนตัดเครดิต) ยังมีรายรับหมวด "member" ผูก invoiceId อยู่
    // — ใช้ยอดนั้นตรงๆ, บิลใหม่ไม่มีแถวนั้นแล้ว จึงคิดย้อนจาก "ยอดบิล − มัดจำที่รับไปแล้ว"
    // ซึ่งเป็นสูตรเดียวกับตอนหักไป (settleAmount)
    const all = await listFinance();
    const legacyMemberIncome = all
      .filter((r) => r.invoiceId === id && r.category === "member" && r.type === "income")
      .reduce((s, r) => s + r.amount, 0);
    const memberDeducted =
      legacyMemberIncome > 0
        ? legacyMemberIncome
        : Math.max(0, inv.total - (await incomeForInvoice(id)));
    // ปรับยอดเฉยๆ ไม่ใช่เติมเงินใหม่ — addMemberCredit เดิมสร้างรายการเติมเงิน + รายรับปลอม
    // ที่ไม่มี invoiceId ผูกไว้ ทำให้ deleteInvoicePaymentIncome ข้างล่างลบไม่เจอ ค้างอยู่ตลอด
    if (memberDeducted > 0) await restoreMemberCredit(inv.customerId, memberDeducted);
  }

  // ลบรายรับ "ยอดชำระ" (คงรายการมัดจำไว้)
  await deleteInvoicePaymentIncome(id);

  // คืนแต้มที่ได้จากบิลนี้
  if (inv.lineUserId && (inv.pointsEarned || 0) > 0) {
    await addPoints(
      inv.lineUserId,
      -(inv.pointsEarned || 0),
      "ยกเลิกการชำระ (แก้ไข)",
      "Reverse payment",
      inv.customerName
    );
  }

  // ลบประวัติบริการ (กันจำนวนครั้งเกินจริง)
  await deleteServiceRecordByInvoice(id);

  // ไม่คืนสิทธิ์คอร์สที่นี่ — "ยกเลิกการชำระ" แค่ปลดสถานะจ่ายแล้ว บิลยังอยู่และยัง
  // ใช้คอร์สคลุมยอดอยู่ ถ้าคืนตรงนี้แล้วกดรับเงินใหม่ (ซึ่งไม่หักซ้ำ) สิทธิ์จะงอกขึ้นมาฟรี
  // ทุกครั้งที่กดยกเลิก-รับเงินใหม่ · สิทธิ์จะถูกคืนตอน "ลบบิล" ซึ่งเป็นคู่ของการหักตอนออกบิล

  inv.status = "pending";
  inv.paymentMethod = undefined;
  inv.paidAt = undefined;
  inv.pointsEarned = undefined;
  const sb = getSupabase();
  if (sb) {
    await sb
      .from("invoices")
      .update({ status: "pending", payment_method: null, paid_at: null, points_earned: null })
      .eq("id", id)
      .eq("tenant_id", requireTenantId());
  }

  await recalculateCustomerTier(inv.customerId);
  return { ok: true as const, invoice: inv };
}

export async function salesSummary(from?: string, to?: string) {
  const all = await listInvoices();
  const paid = all.filter((i) => {
    if (i.status !== "paid" || !i.paidAt) return false;
    const d = i.paidAt.slice(0, 10);
    if (from && d < from) return false;
    if (to && d > to) return false;
    return true;
  });
  // ตัดเครดิต Member ไม่ใช่เงินที่เข้าร้านรอบนี้ — รับไปแล้วตอนลูกค้าซื้อเครดิต
  // แยกออกจากยอดขาย แต่ยังรายงานไว้ให้เห็นว่าให้บริการไปเท่าไหร่
  const byCredit = paid.filter((i) => i.paymentMethod === "member_credit");
  const creditTotal = byCredit.reduce((s, i) => s + i.total, 0);
  const grossTotal = paid.reduce((s, i) => s + i.total, 0);
  return {
    /** เงินที่รับเข้ามารอบนี้จริง (ไม่รวมที่ตัดจากเครดิตที่ซื้อไว้ก่อน) */
    total: grossTotal - creditTotal,
    count: paid.length - byCredit.length,
    /** มูลค่าบริการที่ตัดจากเครดิต Member */
    creditTotal,
    creditCount: byCredit.length,
    /** มูลค่าบริการทั้งหมดที่ให้ไป (เงินสด/โอน + ตัดเครดิต) */
    grossTotal,
    pending: all.filter((i) => i.status === "pending").length,
  };
}
