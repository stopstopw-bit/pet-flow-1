import QRCode from "qrcode";
import { getDirectoryDb } from "./supabase/server";
import { ensureMigration } from "./migrations";
import { getAppUrlFromEnv } from "./line-config";
import { getSiteConfig } from "./config-store";
import { withTenantEvenIfClosed } from "./tenant-context";
import { addMonths, todayBangkok } from "./tenant-billing";
import { cleanPromptpayId, promptpayPayload } from "./promptpay";
import { getBillingSettings, PLAN_LABEL, PLAN_MONTHS, type Plan, type TenantPayment } from "./subscription-store";
import type { Data, Kind } from "@/components/InvoiceDocument";

/**
 * เอกสารค่าบริการระบบที่ออกให้ร้าน — ใบเสนอราคา (QT) / ใบแจ้งหนี้ (INV) / ใบเสร็จรับเงิน (RE)
 * เลขที่ = <คำนำหน้า>-<ปี พ.ศ.>-<ลำดับ 3 หลัก> เช่น INV-2569-001 (นับใหม่ทุกปี แยกตามชนิด)
 * ผู้ออก = ข้อมูลผู้ออกเอกสารที่ตั้งใน /platform › ค่าบริการร้าน · ผู้ซื้อ = ข้อมูลออกเอกสารที่ร้านกรอก (เก็บติดเอกสาร ณ วันออก)
 * เปิดดูได้ที่ /pdoc/<id> (id สุ่มยาว เดาไม่ได้) ไม่ต้องล็อกอิน — ลิงก์นี้ส่งให้ร้านทาง LINE
 */

export type DocBuyer = { name: string; taxId?: string; branch?: string; address?: string; phone?: string };
export type PlatformDoc = {
  id: string;
  tenantId: string;
  kind: Kind;
  docNo: string;
  plan: Plan;
  branches: number;
  amount: number;
  periodFrom: string | null;
  periodTo: string | null;
  dueDate: string | null;
  paymentId: string | null;
  buyer: DocBuyer;
  issuedAt: string;
  paidAt: string | null;
};

type Row = {
  id: string;
  tenant_id: string;
  kind: string;
  doc_no: string;
  plan: string;
  branches: number | null;
  amount: number | string;
  period_from: string | null;
  period_to: string | null;
  due_date: string | null;
  payment_id: string | null;
  buyer: DocBuyer | null;
  issued_at: string;
  paid_at: string | null;
};

const PREFIX: Record<Kind, string> = { quote: "QT", invoice: "INV", receipt: "RE" };

function toDoc(r: Row): PlatformDoc {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    kind: r.kind === "quote" || r.kind === "invoice" ? r.kind : "receipt",
    docNo: r.doc_no,
    plan: r.plan === "year" ? "year" : "month",
    branches: Number(r.branches) >= 2 ? 2 : 1,
    amount: Number(r.amount) || 0,
    periodFrom: r.period_from,
    periodTo: r.period_to,
    dueDate: r.due_date,
    paymentId: r.payment_id,
    buyer: r.buyer || { name: "" },
    issuedAt: r.issued_at,
    paidAt: r.paid_at,
  };
}

function db() {
  const sb = getDirectoryDb();
  if (!sb) throw new Error("ยังไม่ได้เชื่อมฐานข้อมูล");
  return sb;
}

function isMissing(msg: string) {
  return /(platform_docs|billing_buyer)/i.test(msg) && /(does not exist|could not find|schema cache|PGRST204|PGRST205|42P01|42703)/i.test(msg);
}

async function withSchema<T extends { error: { message: string } | null }>(run: () => PromiseLike<T>): Promise<T> {
  let res = await run();
  if (res.error && isMissing(res.error.message) && (await ensureMigration("platform_docs.setup"))) res = await run();
  return res;
}

function randomId() {
  const chars = "abcdefghijkmnpqrstuvwxyz23456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(22)), (b) => chars[b % chars.length]).join("");
}

export function platformDocUrl(id: string) {
  return `${getAppUrlFromEnv()}/pdoc/${id}`;
}

/* ------------------------------------------------------------------ */
/* ข้อมูลออกเอกสารของร้าน (ผู้ซื้อ)                                       */
/* ------------------------------------------------------------------ */

function cleanBuyer(b: Partial<DocBuyer> | null | undefined): DocBuyer {
  return {
    name: String(b?.name || "").trim().slice(0, 200),
    taxId: String(b?.taxId || "").replace(/[^\d-]/g, "").slice(0, 20),
    branch: String(b?.branch || "").trim().slice(0, 60),
    address: String(b?.address || "").trim().slice(0, 500),
    phone: String(b?.phone || "").trim().slice(0, 40),
  };
}

/** ข้อมูลออกเอกสารของร้าน — ยังไม่เคยกรอก = เดาจากข้อมูลร้าน (ตั้งค่า › ร้าน) ให้ก่อน */
export async function getShopBuyer(tenantId: string): Promise<{ buyer: DocBuyer; saved: boolean }> {
  const { data } = await withSchema(() =>
    db().from("tenants").select("name, billing_buyer").eq("id", tenantId).maybeSingle()
  );
  const row = data as { name?: string; billing_buyer?: DocBuyer | null } | null;
  if (row?.billing_buyer?.name) return { buyer: cleanBuyer(row.billing_buyer), saved: true };
  const cfg = await withTenantEvenIfClosed(tenantId, () => getSiteConfig()).catch(() => null);
  const b = (cfg?.business || {}) as {
    name?: string;
    legalName?: string;
    taxId?: string;
    taxBranch?: string;
    location?: { th?: string };
    phones?: string[];
  };
  return {
    buyer: cleanBuyer({
      name: b.legalName || b.name || row?.name || "",
      taxId: b.taxId,
      branch: b.taxBranch,
      address: b.location?.th,
      phone: b.phones?.filter(Boolean)[0],
    }),
    saved: false,
  };
}

export async function saveShopBuyer(tenantId: string, input: Partial<DocBuyer>): Promise<DocBuyer> {
  const buyer = cleanBuyer(input);
  if (!buyer.name) throw new Error("ใส่ชื่อผู้รับเอกสารก่อนนะคะ");
  const { error } = await withSchema(() => db().from("tenants").update({ billing_buyer: buyer }).eq("id", tenantId));
  if (error) throw new Error(error.message);
  return buyer;
}

/* ------------------------------------------------------------------ */
/* ออกเอกสาร                                                           */
/* ------------------------------------------------------------------ */

async function nextDocNo(kind: Kind): Promise<string> {
  const be = Number(todayBangkok().slice(0, 4)) + 543;
  const prefix = `${PREFIX[kind]}-${be}-`;
  const { data } = await withSchema(() =>
    db().from("platform_docs").select("doc_no").like("doc_no", `${prefix}%`).order("doc_no", { ascending: false }).limit(1)
  );
  const last = Number(String((data as { doc_no: string }[] | null)?.[0]?.doc_no || "").slice(prefix.length)) || 0;
  return `${prefix}${String(last + 1).padStart(3, "0")}`;
}

async function insertDoc(input: Omit<PlatformDoc, "id" | "docNo" | "issuedAt" | "buyer"> & { dueKey?: string }): Promise<PlatformDoc> {
  const buyer = (await getShopBuyer(input.tenantId)).buyer;
  // ออกพร้อมกันสองที่อาจได้เลขซ้ำ — ชนดัชนีเลขที่ห้ามซ้ำแล้วลองเลขถัดไป
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = {
      id: randomId(),
      tenant_id: input.tenantId,
      kind: input.kind,
      doc_no: await nextDocNo(input.kind),
      plan: input.plan,
      branches: input.branches,
      amount: input.amount,
      period_from: input.periodFrom,
      period_to: input.periodTo,
      due_date: input.dueDate,
      due_key: input.dueKey || null,
      payment_id: input.paymentId,
      buyer,
      paid_at: input.paidAt,
    };
    const { data, error } = await withSchema(() => db().from("platform_docs").insert(row).select("*").single());
    if (!error && data) return toDoc(data as Row);
    if (error && !/duplicate|23505/i.test(error.message)) throw new Error(error.message);
  }
  throw new Error("ออกเลขที่เอกสารไม่สำเร็จ ลองใหม่อีกครั้ง");
}

/** ใบแจ้งหนี้รอบนี้ของร้าน — ออกครั้งเดียวต่อรอบครบกำหนด/แพ็กเกจ เรียกซ้ำได้เลขเดิม */
export async function invoiceForDue(t: {
  tenantId: string;
  plan: Plan;
  branches: number;
  amount: number;
  dueDate: string | null;
}): Promise<PlatformDoc> {
  const start = t.dueDate && t.dueDate.slice(0, 10) >= todayBangkok() ? t.dueDate.slice(0, 10) : todayBangkok();
  const dueKey = `${t.dueDate || "first"}:${t.plan}:${t.branches}:${t.amount}`;
  const { data } = await withSchema(() =>
    db()
      .from("platform_docs")
      .select("*")
      .eq("tenant_id", t.tenantId)
      .eq("kind", "invoice")
      .eq("due_key", dueKey)
      .limit(1)
  );
  const found = (data as Row[] | null)?.[0];
  if (found) return toDoc(found);
  return insertDoc({
    tenantId: t.tenantId,
    kind: "invoice",
    plan: t.plan,
    branches: t.branches,
    amount: t.amount,
    periodFrom: start,
    periodTo: addMonths(start, PLAN_MONTHS[t.plan]),
    dueDate: t.dueDate ? t.dueDate.slice(0, 10) : todayBangkok(),
    paymentId: null,
    paidAt: null,
    dueKey,
  });
}

/** ใบเสนอราคา — ผู้ดูแลระบบออกให้ร้าน (เช่น ร้านใหม่ขอใบเสนอราคาไปเบิก) */
export async function createQuote(t: { tenantId: string; plan: Plan; branches: number; amount: number }) {
  const start = todayBangkok();
  return insertDoc({
    tenantId: t.tenantId,
    kind: "quote",
    plan: t.plan,
    branches: t.branches,
    amount: t.amount,
    periodFrom: start,
    periodTo: addMonths(start, PLAN_MONTHS[t.plan]),
    dueDate: null,
    paymentId: null,
    paidAt: null,
  });
}

/** ใบเสร็จรับเงิน — ออกตอนอนุมัติสลิป (สลิปเดียวได้ใบเดียว) */
export async function receiptForPayment(p: TenantPayment): Promise<PlatformDoc> {
  const { data } = await withSchema(() =>
    db().from("platform_docs").select("*").eq("kind", "receipt").eq("payment_id", p.id).limit(1)
  );
  const found = (data as Row[] | null)?.[0];
  if (found) return toDoc(found);
  const to = p.dueAfter || addMonths(todayBangkok(), PLAN_MONTHS[p.plan]);
  return insertDoc({
    tenantId: p.tenantId,
    kind: "receipt",
    plan: p.plan,
    branches: p.branches,
    amount: p.amount,
    periodFrom: addMonths(to, -PLAN_MONTHS[p.plan]),
    periodTo: to,
    dueDate: null,
    paymentId: p.id,
    paidAt: p.decidedAt || new Date().toISOString(),
  });
}

export async function listShopDocs(tenantId: string, limit = 30): Promise<PlatformDoc[]> {
  const { data, error } = await withSchema(() =>
    db().from("platform_docs").select("*").eq("tenant_id", tenantId).order("issued_at", { ascending: false }).limit(limit)
  );
  if (error) return [];
  return ((data || []) as Row[]).map(toDoc);
}

export async function getPlatformDoc(id: string): Promise<PlatformDoc | null> {
  if (!/^[a-z0-9]{16,40}$/.test(id)) return null;
  const { data, error } = await withSchema(() => db().from("platform_docs").select("*").eq("id", id).maybeSingle());
  if (error || !data) return null;
  return toDoc(data as Row);
}

/* ------------------------------------------------------------------ */
/* แปลงเป็นข้อมูลหน้าเอกสาร A4 (ใช้ InvoiceDocument ตัวเดียวกับบิลร้าน)    */
/* ------------------------------------------------------------------ */

function thDate(d: string) {
  return new Date(`${d.slice(0, 10)}T00:00:00+07:00`).toLocaleDateString("th-TH", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Bangkok",
  });
}

export function docItemLabel(d: Pick<PlatformDoc, "plan" | "branches" | "periodFrom" | "periodTo">) {
  const head = `ค่าบริการระบบจัดการร้าน ${PLAN_LABEL[d.plan]}${d.branches >= 2 ? ` (${d.branches} สาขา)` : " (1 สาขา)"}`;
  return d.periodFrom && d.periodTo ? `${head}\nรอบใช้งาน ${thDate(d.periodFrom)} – ${thDate(d.periodTo)}` : head;
}

export async function platformDocData(d: PlatformDoc): Promise<Data> {
  const s = await getBillingSettings();
  const pp = cleanPromptpayId(s.promptpay);
  const qrDataUrl =
    pp && d.kind !== "receipt" ? await QRCode.toDataURL(promptpayPayload(pp, d.amount), { margin: 1, width: 360 }).catch(() => "") : "";
  const item = { label: docItemLabel(d), amount: d.amount, qty: 1, unitAmount: d.amount };
  const issued = d.issuedAt;
  const notes = [
    d.kind === "invoice" && d.dueDate ? `กรุณาชำระภายในวันที่ ${thDate(d.dueDate)} โอนแล้วแนบสลิปในเมนูค่าบริการของร้าน` : "",
    d.kind === "quote" ? "ราคานี้ยืนราคา 30 วันนับจากวันที่ในเอกสาร" : "",
    s.note,
  ].filter(Boolean);
  return {
    invoice: {
      id: d.id,
      customerId: d.tenantId,
      customerName: d.buyer.name,
      catName: "",
      items: [item],
      subtotal: d.amount,
      discount: 0,
      deposit: 0,
      total: d.amount,
      status: d.kind === "receipt" ? "paid" : "pending",
      paymentMethod: "transfer",
      paidAt: d.paidAt || undefined,
      createdAt: issued,
    },
    doc: {
      invoiceId: d.id,
      buyer: d.buyer,
      quoteNo: d.kind === "quote" ? d.docNo : undefined,
      invoiceNo: d.kind === "invoice" ? d.docNo : undefined,
      receiptNo: d.kind === "receipt" ? d.docNo : undefined,
      note: notes.join("\n"),
      dates: {
        ...(d.kind === "invoice" && d.dueDate ? { invoiceDue: d.dueDate } : {}),
        ...(d.kind === "receipt" && d.paidAt ? { receiptDate: d.paidAt } : {}),
      },
    },
    customer: { name: d.buyer.name, phone: d.buyer.phone || "", address: d.buyer.address || "" },
    seller: {
      name: s.issuerName || s.accountName || "ผู้ให้บริการระบบ",
      shopName: s.issuerName || s.accountName || "ผู้ให้บริการระบบ",
      address: s.issuerAddress,
      phone: s.issuerPhone,
      taxId: s.issuerTaxId,
      branch: s.issuerBranch,
      vatRegistered: false,
      vatRate: 7,
      logoUrl: "/petflow-logo.png",
      invoiceDueDays: 7,
      quoteValidDays: 30,
    },
    payment: {
      bankName: s.bankName,
      accountNumber: s.accountNo,
      accountName: s.accountName,
      promptpay: s.promptpay,
      qrDataUrl,
    },
  };
}

export const KIND_LABEL: Record<Kind, string> = { quote: "ใบเสนอราคา", invoice: "ใบแจ้งหนี้", receipt: "ใบเสร็จรับเงิน" };
