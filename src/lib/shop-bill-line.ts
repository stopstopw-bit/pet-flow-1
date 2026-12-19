import { getDirectoryDb } from "./supabase/server";
import { ensureMigration } from "./migrations";
import { pushLineMessage } from "./line";
import { getAppUrlFromEnv, getLineCredentials } from "./line-config";
import { withTenantEvenIfClosed } from "./tenant-context";
import { mainShopTenantId } from "./tenant-resolve";
import { todayBangkok } from "./tenant-billing";
import {
  getBillingSettings,
  listPayments,
  PLAN_LABEL,
  planPrice,
  type Plan,
  type TenantPayment,
} from "./subscription-store";
import { createQuote, docItemLabel, invoiceForDue, KIND_LABEL, platformDocUrl, receiptForPayment, type PlatformDoc } from "./platform-docs";

/**
 * ส่งบิลค่าบริการระบบให้ร้านทาง LINE (ไม่ใช่บิลลูกค้าของร้าน)
 *
 * - เจ้าของร้านผูก LINE ของตัวเองกับ LINE OA ของระบบ (ร้านหลัก slug petflow) จากหน้า "ค่าบริการ"
 *   กดปุ่ม → LINE เปิดแชท OA ระบบพร้อมข้อความ "ผูกบิล XXXXXX" → webhook ร้านหลักรับรหัสแล้วจด userId ลง tenants
 * - cron ทุกเช้า 09:00 ส่งการ์ดบิลก่อนครบกำหนด 7 / 3 / 1 วัน วันครบกำหนด และ 3 วันหลังร้านปิด
 *   (ข้ามร้านที่มีสลิปรออนุมัติ) · ผู้ดูแลระบบกดส่งเองได้จาก /platform
 * - อนุมัติ/ไม่อนุมัติสลิป → แจ้งผลทาง LINE เดียวกัน
 * ข้อความทั้งหมดส่งออกจาก LINE OA ของระบบ ไม่ใช่ LINE ของร้าน
 */

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_TTL_MS = 24 * 60 * 60 * 1000;
export const LINK_KEYWORD = "ผูกบิล";
const LINK_RE = /ผูกบิล\s*[:：]?\s*([A-Za-z0-9]{6})/;

/** วันที่เตือนก่อน/หลังครบกำหนด (ติดลบ = เลยกำหนดแล้ว) */
export const BILL_NOTICE_DAYS = [7, 3, 1, 0, -3];

function db() {
  const sb = getDirectoryDb();
  if (!sb) throw new Error("ยังไม่ได้เชื่อมฐานข้อมูล");
  return sb;
}

function isMissingCols(msg: string) {
  return /(billing_line|billing_link_code|bill_notice_key)/i.test(msg) && /(does not exist|could not find|schema cache|PGRST204|42703)/i.test(msg);
}

/** รัน query ถ้ายังไม่มีคอลัมน์ สร้างให้แล้วลองใหม่ครั้งเดียว */
async function withCols<T extends { error: { message: string } | null }>(run: () => PromiseLike<T>): Promise<T> {
  let res = await run();
  if (res.error && isMissingCols(res.error.message) && (await ensureMigration("tenants.billing_line"))) res = await run();
  return res;
}

export type BillingLine = { linked: boolean; lineName: string; code: string };

export async function getBillingLine(tenantId: string): Promise<BillingLine> {
  const { data, error } = await withCols(() =>
    db()
      .from("tenants")
      .select("billing_line_user_id, billing_line_name, billing_link_code")
      .eq("id", tenantId)
      .maybeSingle()
  );
  if (error || !data) return { linked: false, lineName: "", code: "" };
  const r = data as { billing_line_user_id?: string | null; billing_line_name?: string | null; billing_link_code?: string | null };
  const [code, exp] = String(r.billing_link_code || "").split(":");
  return {
    linked: !!r.billing_line_user_id,
    lineName: r.billing_line_name || "",
    code: code && Number(exp) > Date.now() ? code : "",
  };
}

/** รหัสผูก LINE ใหม่ (ใช้ได้ 24 ชม.) */
export async function newLinkCode(tenantId: string): Promise<string> {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  const code = Array.from(bytes, (b) => CODE_CHARS[b % CODE_CHARS.length]).join("");
  const { error } = await withCols(() =>
    db().from("tenants").update({ billing_link_code: `${code}:${Date.now() + CODE_TTL_MS}` }).eq("id", tenantId)
  );
  if (error) throw new Error(error.message);
  return code;
}

export async function unlinkBillingLine(tenantId: string) {
  const { error } = await withCols(() =>
    db().from("tenants").update({ billing_line_user_id: null, billing_line_name: null, billing_link_code: null }).eq("id", tenantId)
  );
  if (error) throw new Error(error.message);
}

/** ข้อความในแชทมีรหัสผูกบิลไหม — คืนรหัส (ตัวพิมพ์ใหญ่) */
export function parseLinkCode(text: string): string | null {
  const m = text.match(LINK_RE);
  return m ? m[1].toUpperCase() : null;
}

/** ผูก LINE คนที่ส่งรหัสมากับร้านเจ้าของรหัส — คืนชื่อร้าน · null = รหัสผิด/หมดอายุ */
export async function linkByCode(code: string, userId: string, lineName: string): Promise<string | null> {
  const { data, error } = await withCols(() =>
    db().from("tenants").select("id, name, billing_link_code").like("billing_link_code", `${code}:%`).limit(1)
  );
  if (error || !data?.length) return null;
  const row = data[0] as { id: string; name: string; billing_link_code: string };
  if (Number(row.billing_link_code.split(":")[1]) <= Date.now()) return null;
  const { error: upErr } = await db()
    .from("tenants")
    .update({ billing_line_user_id: userId, billing_line_name: lineName.slice(0, 100), billing_link_code: null })
    .eq("id", row.id);
  if (upErr) return null;
  return row.name;
}

/* ------------------------------------------------------------------ */
/* LINE OA ของระบบ (ร้านหลัก)                                           */
/* ------------------------------------------------------------------ */

let oaCache: { at: number; basicId: string } | null = null;

async function platformCreds() {
  const mainId = await mainShopTenantId();
  if (!mainId) return null;
  return withTenantEvenIfClosed(mainId, () => getLineCredentials()).catch(() => null);
}

/** @ID ของ LINE OA ระบบ — ไว้ทำลิงก์เพิ่มเพื่อน/เปิดแชทพร้อมข้อความ */
export async function platformOaBasicId(): Promise<string> {
  if (oaCache && Date.now() - oaCache.at < 10 * 60_000) return oaCache.basicId;
  const creds = await platformCreds();
  if (!creds?.channelToken) return "";
  const res = await fetch("https://api.line.me/v2/bot/info", {
    headers: { Authorization: `Bearer ${creds.channelToken}` },
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  const info = (await res?.json().catch(() => null)) as { basicId?: string } | null;
  const basicId = res?.ok ? info?.basicId || "" : "";
  if (basicId) oaCache = { at: Date.now(), basicId };
  return basicId;
}

/** ลิงก์เปิดแชท LINE OA ระบบพร้อมพิมพ์รหัสไว้ให้ (กดส่งอย่างเดียว) + ลิงก์เพิ่มเพื่อน */
export function platformOaLinks(basicId: string, code: string) {
  if (!basicId) return { chatUrl: "", addFriendUrl: "" };
  const id = encodeURIComponent(basicId);
  return {
    chatUrl: `https://line.me/R/oaMessage/${id}/?${encodeURIComponent(`${LINK_KEYWORD} ${code}`)}`,
    addFriendUrl: `https://line.me/R/ti/p/${id}`,
  };
}

async function pushAsPlatform(to: string, messages: object[]) {
  const mainId = await mainShopTenantId();
  if (!mainId) throw new Error("ยังไม่ได้ตั้ง LINE ของระบบ");
  return withTenantEvenIfClosed(mainId, () => pushLineMessage(to, messages));
}

/* ------------------------------------------------------------------ */
/* การ์ดบิล                                                             */
/* ------------------------------------------------------------------ */

const HEADER = "#3B3F5C";
const ACTION = "#2F8F6B";

function thaiDate(d: string) {
  return new Date(`${d.slice(0, 10)}T00:00:00+07:00`).toLocaleDateString("th-TH", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Bangkok",
  });
}

function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) / 86_400_000);
}

function dueLine(days: number | null): { text: string; color: string } {
  if (days === null) return { text: "", color: "#6B6B6B" };
  if (days > 1) return { text: `อีก ${days} วันครบกำหนด`, color: "#6B6B6B" };
  if (days === 1) return { text: "ครบกำหนดพรุ่งนี้", color: "#C27C0E" };
  if (days === 0) return { text: "ครบกำหนดวันนี้ ร้านปิดรับจองชั่วคราวจนกว่าจะชำระ", color: "#C0392B" };
  return { text: `เลยกำหนด ${-days} วัน ร้านยังปิดอยู่ ชำระแล้วเปิดได้ทันที`, color: "#C0392B" };
}

function row(label: string, value: string, bold = false) {
  return {
    type: "box",
    layout: "horizontal",
    margin: "sm",
    contents: [
      { type: "text", text: label, size: "sm", color: "#8A8A8A", flex: 3 },
      { type: "text", text: value || "-", size: "sm", color: "#333333", flex: 5, wrap: true, weight: bold ? "bold" : "regular", align: "end" },
    ],
  };
}

export function buildShopBillFlex(d: {
  shopName: string;
  planText: string;
  amount: number;
  dueDate: string | null;
  days: number | null;
  bank: { bankName: string; accountNo: string; accountName: string; promptpay: string; note: string };
  payUrl: string;
  /** ลิงก์ใบแจ้งหนี้ (เอกสาร A4) */
  docUrl?: string;
  docNo?: string;
}) {
  const due = dueLine(d.days);
  const body: Record<string, unknown>[] = [
    { type: "text", text: d.shopName, weight: "bold", size: "md", color: "#333333", wrap: true },
    ...(d.docNo ? [row("เลขที่", d.docNo)] : []),
    row("แพ็กเกจ", d.planText),
    row("ครบกำหนด", d.dueDate ? thaiDate(d.dueDate) : "ชำระครั้งแรก"),
    { type: "separator", margin: "md" },
    {
      type: "box",
      layout: "horizontal",
      margin: "md",
      contents: [
        { type: "text", text: "ยอดชำระ", size: "sm", color: "#333333", weight: "bold", flex: 3, gravity: "center" },
        { type: "text", text: d.amount ? `${d.amount.toLocaleString()} บาท` : "ตามแพ็กเกจ", size: "xl", color: ACTION, weight: "bold", flex: 5, align: "end" },
      ],
    },
  ];
  if (due.text) body.push({ type: "text", text: due.text, size: "xs", color: due.color, wrap: true, margin: "sm", weight: "bold" });
  const b = d.bank;
  if (b.accountNo || b.promptpay) {
    body.push({ type: "separator", margin: "md" });
    body.push({ type: "text", text: "โอนเงินมาที่", size: "xs", color: "#8A8A8A", margin: "md" });
    if (b.accountNo)
      body.push({ type: "text", text: `${b.bankName} ${b.accountNo}${b.accountName ? `\n${b.accountName}` : ""}`.trim(), size: "sm", color: "#333333", wrap: true, weight: "bold" });
    if (b.promptpay) body.push({ type: "text", text: `พร้อมเพย์ ${b.promptpay}`, size: "sm", color: "#333333", weight: "bold", margin: "xs" });
    if (b.note) body.push({ type: "text", text: b.note, size: "xs", color: "#8A8A8A", wrap: true, margin: "xs" });
  }
  body.push({ type: "text", text: "โอนแล้วกดปุ่มด้านล่างเพื่อแนบสลิป อนุมัติแล้วระบบต่ออายุให้ทันที", size: "xs", color: "#8A8A8A", wrap: true, margin: "md" });

  return {
    type: "flex",
    altText: `บิลค่าบริการระบบ ${d.amount ? `${d.amount.toLocaleString()} บาท` : ""}${d.dueDate ? ` ครบกำหนด ${thaiDate(d.dueDate)}` : ""}`.slice(0, 100),
    contents: {
      type: "bubble",
      header: {
        type: "box",
        layout: "vertical",
        backgroundColor: HEADER,
        paddingAll: "16px",
        contents: [{ type: "text", text: "🧾 บิลค่าบริการระบบร้าน", color: "#FFFFFF", weight: "bold", size: "md" }],
      },
      body: { type: "box", layout: "vertical", paddingAll: "16px", contents: body },
      footer: {
        type: "box",
        layout: "vertical",
        spacing: "sm",
        contents: [
          { type: "button", style: "primary", color: ACTION, height: "sm", action: { type: "uri", label: "แนบสลิปชำระเงิน", uri: d.payUrl } },
          ...(d.docUrl
            ? [{ type: "button", style: "secondary", height: "sm", action: { type: "uri", label: "📄 ดูใบแจ้งหนี้", uri: d.docUrl } }]
            : []),
        ],
      },
    },
  };
}

type TenantBillRow = {
  id: string;
  name: string;
  slug: string | null;
  status: string;
  due_date: string | null;
  branch_limit: number | null;
  billing_line_user_id: string | null;
  billing_line_name: string | null;
  bill_notice_key: string | null;
};

async function tenantRows(filter?: { id?: string }): Promise<TenantBillRow[]> {
  const { data, error } = await withCols(() => {
    let q = db()
      .from("tenants")
      .select("id, name, slug, status, due_date, branch_limit, billing_line_user_id, billing_line_name, bill_notice_key");
    if (filter?.id) q = q.eq("id", filter.id);
    return q;
  });
  if (error) throw new Error(error.message);
  return (data || []) as TenantBillRow[];
}

function payUrl(slug: string | null) {
  const base = getAppUrlFromEnv();
  return slug ? `${base}/s/${slug}/admin/subscription` : `${base}/admin/subscription`;
}

/** แพ็กเกจที่จะเรียกเก็บรอบนี้ = แบบเดียวกับสลิปที่อนุมัติล่าสุด (ยังไม่เคยจ่าย = รายเดือน) · จำนวนสาขาตามที่ร้านใช้อยู่ */
async function billFor(t: TenantBillRow, payments?: TenantPayment[]) {
  const settings = await getBillingSettings();
  const list = payments ?? (await listPayments({ tenantId: t.id, limit: 20 }).catch(() => []));
  const plan: Plan = list.find((p) => p.status === "approved")?.plan || "month";
  const branches = Number(t.branch_limit) >= 2 ? 2 : 1;
  const amount = planPrice(settings, plan, branches);
  // ใบแจ้งหนี้ A4 ของรอบนี้ (ออกครั้งเดียวต่อรอบ) — ออกไม่ได้ก็ยังส่งการ์ดบิลได้
  const doc = amount
    ? await invoiceForDue({ tenantId: t.id, plan, branches, amount, dueDate: t.due_date }).catch(() => null)
    : null;
  return {
    pending: list.some((p) => p.status === "pending"),
    flex: buildShopBillFlex({
      docUrl: doc ? platformDocUrl(doc.id) : undefined,
      docNo: doc?.docNo,
      shopName: t.name,
      planText: `${PLAN_LABEL[plan]}${branches === 2 ? " · 2 สาขา" : ""}`,
      amount,
      dueDate: t.due_date,
      days: t.due_date ? daysBetween(todayBangkok(), t.due_date) : null,
      bank: settings,
      payUrl: payUrl(t.slug),
    }),
  };
}

/** ผู้ดูแลระบบกดส่งบิลเอง (ส่งได้ทุกเมื่อ) */
export async function sendShopBillNow(tenantId: string) {
  const [t] = await tenantRows({ id: tenantId });
  if (!t) throw new Error("ไม่พบร้านนี้");
  if (!t.billing_line_user_id) throw new Error("ร้านนี้ยังไม่ได้ผูก LINE รับบิล");
  const { flex } = await billFor(t);
  await pushAsPlatform(t.billing_line_user_id, [flex]);
}

/** cron ทุกเช้า — ส่งบิลตามรอบเตือน ร้านละครั้งต่อรอบ */
export async function runShopBillReminders() {
  const today = todayBangkok();
  const rows = await tenantRows();
  const results: { tenantId: string; sent?: string; skipped?: string; error?: string }[] = [];
  for (const t of rows) {
    if (!t.billing_line_user_id || !t.due_date) continue;
    if (t.status !== "trial" && t.status !== "active") continue;
    const days = daysBetween(today, t.due_date);
    if (!BILL_NOTICE_DAYS.includes(days)) continue;
    const key = `${t.due_date.slice(0, 10)}:${days}`;
    if (t.bill_notice_key === key) continue;
    try {
      const { pending, flex } = await billFor(t);
      if (pending) {
        results.push({ tenantId: t.id, skipped: "pending_slip" });
        continue;
      }
      await pushAsPlatform(t.billing_line_user_id, [flex]);
      await db().from("tenants").update({ bill_notice_key: key }).eq("id", t.id);
      results.push({ tenantId: t.id, sent: key });
    } catch (e) {
      results.push({ tenantId: t.id, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return results;
}

/** แจ้งผลอนุมัติ/ไม่อนุมัติสลิปทาง LINE (ร้านที่ผูกไว้) — ส่งไม่ได้ไม่เป็นไร */
export async function notifyPaymentDecision(p: TenantPayment) {
  // ใบเสร็จออกทุกครั้งที่อนุมัติ (ร้านเปิดดูได้ในหน้าค่าบริการ แม้ยังไม่ได้ผูก LINE)
  const receipt = p.status === "approved" ? await receiptForPayment(p).catch(() => null) : null;
  const [t] = await tenantRows({ id: p.tenantId }).catch(() => []);
  if (!t?.billing_line_user_id) return;
  if (receipt) {
    await pushAsPlatform(t.billing_line_user_id, [
      docFlex({
        header: "✅ ได้รับค่าบริการแล้ว ขอบคุณค่ะ",
        doc: receipt,
        shopName: t.name,
        extra: `ใช้งานได้ถึง ${p.dueAfter ? thaiDate(p.dueAfter) : "-"}`,
      }),
    ]).catch(() => null);
    return;
  }
  const text =
    p.status === "approved"
      ? `✅ ได้รับค่าบริการ ${p.amount.toLocaleString()} บาทแล้ว ขอบคุณค่ะ\nร้าน ${t.name} ใช้งานได้ถึง ${p.dueAfter ? thaiDate(p.dueAfter) : "-"}`
      : `❌ สลิปค่าบริการของร้าน ${t.name} ยังไม่ผ่าน${p.decidedNote ? `\nเหตุผล: ${p.decidedNote}` : ""}\nแนบสลิปใหม่ได้ที่ ${payUrl(t.slug)}`;
  await pushAsPlatform(t.billing_line_user_id, [{ type: "text", text }]).catch(() => null);
}

/** สถานะผูก LINE ของทุกร้าน — ไว้โชว์ใน /platform */
export async function listBillingLineStatus() {
  const rows = await tenantRows().catch(() => [] as TenantBillRow[]);
  return rows.map((t) => ({ tenantId: t.id, linked: !!t.billing_line_user_id, lineName: t.billing_line_name || "", dueDate: t.due_date }));
}

/** การ์ดส่งเอกสาร (ใบเสนอราคา/ใบเสร็จ) — สรุปยอด + ปุ่มเปิดเอกสาร A4 */
function docFlex(d: { header: string; doc: PlatformDoc; shopName: string; extra?: string }) {
  const label = KIND_LABEL[d.doc.kind];
  return {
    type: "flex",
    altText: `${label} ${d.doc.docNo} ${d.doc.amount.toLocaleString()} บาท`.slice(0, 100),
    contents: {
      type: "bubble",
      header: {
        type: "box",
        layout: "vertical",
        backgroundColor: HEADER,
        paddingAll: "16px",
        contents: [{ type: "text", text: d.header, color: "#FFFFFF", weight: "bold", size: "md", wrap: true }],
      },
      body: {
        type: "box",
        layout: "vertical",
        paddingAll: "16px",
        contents: [
          { type: "text", text: d.shopName, weight: "bold", size: "md", color: "#333333", wrap: true },
          row(label, d.doc.docNo),
          { type: "text", text: docItemLabel(d.doc), size: "xs", color: "#6B6B6B", wrap: true, margin: "md" },
          { type: "separator", margin: "md" },
          {
            type: "box",
            layout: "horizontal",
            margin: "md",
            contents: [
              { type: "text", text: "จำนวนเงิน", size: "sm", weight: "bold", color: "#333333", flex: 3, gravity: "center" },
              { type: "text", text: `${d.doc.amount.toLocaleString()} บาท`, size: "lg", weight: "bold", color: ACTION, flex: 5, align: "end" },
            ],
          },
          ...(d.extra ? [{ type: "text", text: d.extra, size: "xs", color: "#6B6B6B", wrap: true, margin: "sm" }] : []),
        ],
      },
      footer: {
        type: "box",
        layout: "vertical",
        contents: [
          { type: "button", style: "primary", color: ACTION, height: "sm", action: { type: "uri", label: `📄 เปิด${label}`, uri: platformDocUrl(d.doc.id) } },
        ],
      },
    },
  };
}

/** ผู้ดูแลระบบออกใบเสนอราคาให้ร้าน แล้วส่งทาง LINE (ร้านยังไม่ผูก LINE = ออกเอกสารอย่างเดียว คืนลิงก์ไว้ส่งเอง) */
export async function sendQuote(tenantId: string, plan: Plan, branchesIn?: number) {
  const [t] = await tenantRows({ id: tenantId });
  if (!t) throw new Error("ไม่พบร้านนี้");
  const settings = await getBillingSettings();
  const branches = (branchesIn ?? Number(t.branch_limit)) >= 2 ? 2 : 1;
  const amount = planPrice(settings, plan, branches);
  if (!amount) throw new Error("ยังไม่ได้ตั้งราคาแพ็กเกจนี้");
  const doc = await createQuote({ tenantId, plan, branches, amount });
  let sent = false;
  if (t.billing_line_user_id) {
    await pushAsPlatform(t.billing_line_user_id, [
      docFlex({ header: "📝 ใบเสนอราคาค่าบริการระบบ", doc, shopName: t.name, extra: "ยืนราคา 30 วัน" }),
    ]);
    sent = true;
  }
  return { doc, url: platformDocUrl(doc.id), sent };
}
