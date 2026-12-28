/**
 * สรุปยอดของลูกค้า 1 คน — จ่ายเข้าร้านไปเท่าไหร่ ได้ส่วนลดไปเท่าไหร่ ใช้บริการอะไรไปบ้าง
 * (การ์ด "สรุปยอดลูกค้าคนนี้" ในหน้าลูกค้าหลังบ้าน)
 *
 * เงินที่จ่ายจริง = รายรับในบัญชี (finance_records) ที่ผูกกับลูกค้าหรือบิลของลูกค้า
 *   → รวมมัดจำ, จ่ายบิล, จ่ายบางส่วน, เติมเครดิต Member, ซื้อคอร์ส, ซื้อของหน้าร้าน
 *   ไม่นับแถวที่ติ๊ก "ไม่นับเป็นรายได้" (ยอดยกมา) — ตรงกับหน้ารายรับ-รายจ่าย
 * ใช้เครดิต Member / คอร์สจ่ายบิล ไม่ใช่เงินใหม่ (เงินเข้าไปแล้วตอนเติม/ซื้อ) จึงโชว์แยก ไม่บวกซ้ำ
 *
 * ส่วนลด = ส่วนลดท้ายบิล (โปร/คูปอง/แลกแต้ม) + ลดเฉพาะรายการ + เครดิตแถมตอนเติม Member
 * นับเฉพาะบิลที่ชำระแล้ว
 */
import { isRoomLine } from "./stay-line";
import { isTransportLabel } from "./transport";
import { stripDiscountTag } from "./line-discount";

type SpendItem = {
  label: string;
  amount: number;
  kind?: string;
  qty?: number;
  unitAmount?: number;
  discount?: number;
  discountPercent?: number;
  discountName?: string;
};

export type SpendInvoice = {
  id: string;
  items: SpendItem[];
  discount: number;
  deposit?: number;
  promoLabel?: string;
  total: number;
  status: "pending" | "paid";
  /** 🔁 ยกเลิกนัดแล้วโยกมัดจำเป็นเครดิต — ไม่นับเป็นยอดค้าง */
  creditClosed?: boolean;
  paymentMethod?: string;
  paidAt?: string;
  createdAt: string;
  /** บิลที่หักคอร์ส — ส่วนลดท้ายบิลคือค่าบริการที่คอร์สคลุม (จ่ายไปตอนซื้อคอร์สแล้ว) ไม่ใช่ส่วนลดจริง */
  packageId?: string;
};

export type SpendFinance = {
  type: "income" | "expense";
  amount: number;
  category: string;
  date: string;
  customerId?: string;
  invoiceId?: string;
  excluded?: boolean;
};

export type SpendTopup = {
  paidAmount: number;
  bonusAmount: number;
  isLegacy?: boolean;
  isCancelCredit?: boolean;
};

export type SpendLine = { label: string; amount: number; count?: number; unit?: string };

export type CustomerSpend = {
  /** เงินที่จ่ายเข้าร้านแล้วทั้งหมด */
  paidTotal: number;
  /** แยกตามประเภทรายรับ */
  paidBreakdown: SpendLine[];
  /** จ่ายบิลด้วยเครดิต Member (ไม่ใช่เงินใหม่) */
  creditUsed: number;
  creditBills: number;
  /** บิลที่หักคอร์ส + มูลค่าบริการที่คอร์สคลุม (ไม่ใช่ส่วนลด ไม่ใช่เงินใหม่) */
  courseBills: number;
  courseCovered: number;
  /** ยังค้างชำระ (บิลที่ยังไม่จ่าย หักมัดจำแล้ว) */
  outstanding: number;
  pendingBills: number;
  /** ส่วนลดที่ได้ไปทั้งหมด */
  discountTotal: number;
  discountBreakdown: SpendLine[];
  /** ใช้บริการอะไรไปบ้าง (จากบิลที่ชำระแล้ว) */
  services: SpendLine[];
  paidBills: number;
  firstPaid?: string;
  lastPaid?: string;
};

function add(map: Map<string, SpendLine>, key: string, label: string, amount: number, count = 0, unit?: string) {
  const cur = map.get(key) || { label, amount: 0, count: 0, unit };
  cur.amount += amount;
  cur.count = (cur.count || 0) + count;
  map.set(key, cur);
}

function sorted(map: Map<string, SpendLine>): SpendLine[] {
  return [...map.values()]
    .filter((l) => l.amount > 0 || (l.count || 0) > 0)
    .map((l) => ({ ...l, amount: Math.round(l.amount), count: l.count || undefined }))
    .sort((a, b) => b.amount - a.amount || (b.count || 0) - (a.count || 0));
}

function paidCategory(category: string): string {
  if (category === "มัดจำ") return "มัดจำ";
  if (category === "member") return "เติมเครดิต Member";
  if (category === "คอร์ส/แพ็กเกจ") return "ซื้อคอร์ส / แพ็กเกจ";
  if (category === "ขายหน้าร้าน") return "สินค้าหน้าร้าน (POS)";
  return "จ่ายบิลค่าบริการ";
}

/** ส่วนลดของบรรทัดนี้ (บาท) — ฟิลด์ใหม่ หรือบิลเก่าที่ amount น้อยกว่าราคาเต็ม */
function lineOff(it: SpendItem): number {
  if (it.kind === "freebie") return 0;
  const qty = Math.max(1, Math.round(Number(it.qty) || 1));
  const amount = Number(it.amount) || 0;
  if (it.unitAmount === undefined) return 0;
  const gross = (Number(it.unitAmount) || 0) * qty;
  return Math.max(0, Math.round(gross - amount));
}

function serviceKey(it: SpendItem): { key: string; label: string; unit: string } {
  const label = stripDiscountTag(it.label || "");
  if (it.kind === "grooming") return { key: "grooming", label: "อาบน้ำ / กรูม", unit: "ครั้ง" };
  if (it.kind === "package") return { key: "package", label: "ซื้อคอร์ส / เครดิต", unit: "รายการ" };
  if (it.kind === "product") return { key: "product", label: "สินค้า", unit: "ชิ้น" };
  if (it.kind === "freebie") return { key: "freebie", label: "ของแถม", unit: "ชิ้น" };
  if (isTransportLabel(label)) return { key: "transport", label: "รับ-ส่ง", unit: "เที่ยว" };
  if (isRoomLine(it)) {
    if (/day\s*care/i.test(label)) return { key: "daycare", label: "Day Care", unit: "วัน" };
    return { key: "room", label: "ห้องพัก", unit: "คืน" };
  }
  return { key: "other", label: "บริการอื่นๆ", unit: "รายการ" };
}

export function customerSpend(
  invoices: SpendInvoice[],
  finance: SpendFinance[],
  topups: SpendTopup[],
  customerId: string
): CustomerSpend {
  const ids = new Set(invoices.map((i) => i.id));

  // ── เงินที่จ่ายเข้าร้าน ──
  const paidMap = new Map<string, SpendLine>();
  const moneyIn = new Map<string, number>();
  let paidTotal = 0;
  for (const r of finance) {
    if (r.type !== "income" || r.excluded) continue;
    const mine = r.customerId === customerId || (!!r.invoiceId && ids.has(r.invoiceId));
    if (!mine) continue;
    const amt = Number(r.amount) || 0;
    paidTotal += amt;
    const label = paidCategory(r.category);
    add(paidMap, label, label, amt);
    if (r.invoiceId) moneyIn.set(r.invoiceId, (moneyIn.get(r.invoiceId) || 0) + amt);
  }

  // ── บิล ──
  const discMap = new Map<string, SpendLine>();
  const svcMap = new Map<string, SpendLine>();
  let creditUsed = 0;
  let creditBills = 0;
  let courseBills = 0;
  let courseCovered = 0;
  let outstanding = 0;
  let pendingBills = 0;
  let paidBills = 0;
  let firstPaid: string | undefined;
  let lastPaid: string | undefined;

  for (const inv of invoices) {
    if (inv.status !== "paid") {
      if (inv.creditClosed) continue;
      const left = Math.max(0, (Number(inv.total) || 0) - (Number(inv.deposit) || 0));
      if (left > 0) {
        outstanding += left;
        pendingBills++;
      }
      continue;
    }
    paidBills++;
    const d = (inv.paidAt || inv.createdAt || "").slice(0, 10);
    if (d) {
      if (!firstPaid || d < firstPaid) firstPaid = d;
      if (!lastPaid || d > lastPaid) lastPaid = d;
    }
    if (inv.paymentMethod === "member_credit") {
      const used = Math.max(0, (Number(inv.total) || 0) - (moneyIn.get(inv.id) || 0));
      if (used > 0) {
        creditUsed += used;
        creditBills++;
      }
    }
    const billOff = Math.max(0, Math.round(Number(inv.discount) || 0));
    if (inv.packageId || inv.paymentMethod === "package") {
      courseBills++;
      courseCovered += billOff;
    } else if (billOff > 0) {
      const name = (inv.promoLabel || "").trim() || "ส่วนลดท้ายบิล";
      add(discMap, `bill:${name}`, name, billOff, 1, "บิล");
    }
    for (const it of inv.items || []) {
      const off = lineOff(it);
      if (off > 0) {
        const name = (it.discountName || "").trim() || "ลดเฉพาะรายการ";
        add(discMap, `line:${name}`, name, off, 1, "รายการ");
      }
      const s = serviceKey(it);
      const qty = Math.max(1, Math.round(Number(it.qty) || 1));
      add(svcMap, s.key, s.label, Number(it.amount) || 0, qty, s.unit);
    }
  }

  // เครดิตแถมตอนเติม Member = ส่วนลดที่ลูกค้าได้ (ไม่นับยอดที่แปลงจากบิลยกเลิก)
  const bonus = topups
    .filter((t) => !t.isCancelCredit)
    .reduce((n, t) => n + Math.max(0, Number(t.bonusAmount) || 0), 0);
  if (bonus > 0) add(discMap, "member-bonus", "เครดิตแถมตอนเติม Member", bonus);

  const discountBreakdown = sorted(discMap);
  return {
    paidTotal: Math.round(paidTotal),
    paidBreakdown: sorted(paidMap),
    creditUsed: Math.round(creditUsed),
    creditBills,
    courseBills,
    courseCovered: Math.round(courseCovered),
    outstanding: Math.round(outstanding),
    pendingBills,
    discountTotal: discountBreakdown.reduce((n, l) => n + l.amount, 0),
    discountBreakdown,
    services: sorted(svcMap),
    paidBills,
    firstPaid,
    lastPaid,
  };
}
