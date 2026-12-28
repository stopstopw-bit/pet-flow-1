import type { SiteConfig } from "./config-types";
import { findCustomerByLine } from "./customers-store";
import { incomeForInvoice } from "./finance-store";
import {
  listInvoices,
  markInvoicePaid,
  receiveInvoiceDeposit,
  type InvoiceRecord,
} from "./invoices-store";
import { buildInvoiceReceiptFlex } from "./receipt-card";
import { buildDepositThanksFlex, politeCat } from "./line";
import { renderTemplate } from "./messages";
import { logAudit } from "./audit-log";
import { formatBookingTelegram, sendTelegram, sendTelegramPhoto } from "./telegram";
import { rewardReferralOnFirstVisit } from "./referral-first-visit";
import { getSecrets } from "./secrets-store";
import { requireTenantId } from "./tenant-context";
import { slipQrCheck } from "./slip-qr";

/**
 * บอทรับสลิปในแชท LINE → ตรวจกับธนาคาร (EasySlip) → ลงบิล → ส่งการ์ดใบเสร็จ/ขอบคุณมัดจำให้ลูกค้า
 *
 * ทำเองเฉพาะเมื่อ "ชัวร์": สลิปจริง (EasySlip ตรวจกับธนาคาร + เช็กว่าเข้าบัญชีร้าน + ไม่ใช่สลิปซ้ำ)
 * และยอดตรงกับบิลค้างของลูกค้าคนนี้ใบเดียวพอดี (ยอดคงเหลือทั้งบิล หรือยอดมัดจำ)
 * อย่างอื่นทั้งหมด (ยอดไม่ตรง / หลายบิล / สลิปซ้ำ / ตรวจไม่ผ่าน) → ไม่ลงอะไร แจ้ง Telegram ให้พนักงานดู
 *
 * ตั้งค่า (แต่ละร้าน): คีย์ EasySlip ของร้านเอง ใส่ในหน้า ตั้งค่า › อัตโนมัติ (เก็บใน secrets ของร้าน)
 *   แล้วเพิ่มบัญชีรับเงินของร้านไว้ที่ easyslip.com — ใช้เช็กว่าเข้าบัญชีร้านจริง
 * เปิด/ปิด: ตั้งค่า › อัตโนมัติ (automation.slipAutoEnabled — ค่าเริ่มต้นปิด ต้องเปิดเองทีละร้าน)
 */

/** คีย์ EasySlip ของร้านนี้ (ว่าง = ยังไม่ตั้ง) */
export async function slipAutoKey() {
  return (await getSecrets().catch(() => null))?.easyslip?.apiKey || "";
}

/** เปิดใช้ได้จริง = ร้านกดเปิดเอง + ใส่คีย์แล้ว → คืนคีย์ (ว่าง = ปิด) */
export async function slipAutoOn(config: SiteConfig) {
  if (config.automation?.slipAutoEnabled !== true) return "";
  return slipAutoKey();
}

/** อ่าน QR ในรูปเองก่อนส่ง EasySlip (รูปไม่มี QR สลิป = ไม่ส่ง ไม่เสียโควต้า) — ร้านต้องเปิดเอง (ค่าเริ่มต้นปิด) */
export function slipQrPrecheckOn(config: SiteConfig) {
  return config.automation?.slipQrPrecheck === true;
}

/** ตรวจกับ EasySlip เฉพาะรูปที่น่าจะเป็นสลิป — precheck เปิดอยู่ + ไม่เจอ QR สลิป = not_slip (ไม่เรียก EasySlip) */
export async function verifySlipIfQr(config: SiteConfig, image: ArrayBuffer, apiKey: string, contentType?: string): Promise<SlipCheck> {
  if (slipQrPrecheckOn(config) && (await slipQrCheck(image)) === "no_slip") return { ok: false, kind: "not_slip" };
  return verifySlipImage(image, apiKey, contentType);
}

export type SlipData = {
  transRef: string;
  amount: number;
  transDate?: string;
  transTime?: string;
  senderName?: string;
  receiverName?: string;
  sendingBank?: string;
};

export type SlipCheck =
  | { ok: true; slip: SlipData }
  /** รูปไม่มี QR สลิป (รูปแมว/รูปอื่น) — ไม่ต้องทำอะไร */
  | { ok: false; kind: "not_slip" }
  | { ok: false; kind: "rejected"; reason: "duplicate" | "account" | "fake" | "pending"; message: string; slip?: SlipData }
  | { ok: false; kind: "error"; message: string };

function toSlip(d: Record<string, unknown> | undefined | null): SlipData | undefined {
  if (!d || !d.transRef) return undefined;
  type Party = { bank?: { short?: string; name?: string }; account?: { name?: { th?: string; en?: string } } };
  const sender = (d.sender || {}) as Party;
  const receiver = (d.receiver || {}) as Party;
  const amount = (d.amount || {}) as { amount?: number };
  // date = "2024-01-15T14:30:00+07:00"
  const date = typeof d.date === "string" ? d.date : "";
  const m = date.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2}(?::\d{2})?)/);
  return {
    transRef: String(d.transRef),
    amount: Number(amount.amount) || 0,
    transDate: m ? `${m[1]}${m[2]}${m[3]}` : undefined,
    transTime: m ? m[4] : undefined,
    senderName: sender.account?.name?.th || sender.account?.name?.en,
    receiverName: receiver.account?.name?.th || receiver.account?.name?.en,
    sendingBank: sender.bank?.short || sender.bank?.name,
  };
}

/**
 * ส่งรูปให้ EasySlip ตรวจกับธนาคาร (API v2)
 * - checkDuplicate: EasySlip จำสลิปไว้ ส่งสลิปเดิมซ้ำ = isDuplicate
 * - matchAccount: ต้องเข้าบัญชีที่ร้านลงทะเบียนไว้ใน EasySlip (ไม่ตรง = matchedAccount เป็น null)
 */
export async function verifySlipImage(image: ArrayBuffer, apiKey: string, contentType = "image/jpeg"): Promise<SlipCheck> {
  const form = new FormData();
  form.append("image", new Blob([image], { type: contentType }), "slip.jpg");
  form.append("checkDuplicate", "true");
  form.append("matchAccount", "true");
  let res: Response;
  try {
    res = await fetch("https://api.easyslip.com/v2/verify/bank", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    return { ok: false, kind: "error", message: e instanceof Error ? e.message : String(e) };
  }
  const body = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    message?: string;
    error?: { code?: string; message?: string };
    data?: {
      isDuplicate?: boolean;
      matchedAccount?: unknown;
      rawSlip?: Record<string, unknown>;
    };
  };

  if (res.ok && body.success && body.data?.rawSlip) {
    const slip = toSlip(body.data.rawSlip);
    if (!slip) return { ok: false, kind: "error", message: "อ่านข้อมูลสลิปไม่ได้" };
    if (body.data.isDuplicate) return { ok: false, kind: "rejected", reason: "duplicate", message: "สลิปซ้ำ — สลิปนี้เคยส่งเข้ามาแล้ว", slip };
    if (!body.data.matchedAccount) {
      return { ok: false, kind: "rejected", reason: "account", message: "บัญชีผู้รับไม่ตรงกับบัญชีร้านที่ลงทะเบียนไว้ใน EasySlip", slip };
    }
    return { ok: true, slip };
  }

  const code = String(body.error?.code || "");
  const message = String(body.error?.message || body.message || `HTTP ${res.status}`);
  // ไม่มี QR / ไม่ใช่รูป = รูปทั่วไป (รูปแมว ฯลฯ) ไม่ต้องทำอะไร
  if (code === "INVALID_IMAGE_FORMAT" || code === "IMAGE_SIZE_TOO_LARGE") return { ok: false, kind: "not_slip" };
  if (code === "SLIP_NOT_FOUND" && /no qr/i.test(message)) return { ok: false, kind: "not_slip" };
  if (code === "SLIP_NOT_FOUND") return { ok: false, kind: "rejected", reason: "fake", message: "ธนาคารไม่พบรายการนี้ (สลิปไม่ถูกต้อง/อาจปลอม)" };
  if (code === "SLIP_PENDING") {
    return { ok: false, kind: "rejected", reason: "pending", message: "ธนาคารยังไม่ยืนยันรายการ (บางธนาคารต้องรอหลายนาที) ตรวจอีกครั้งภายหลัง" };
  }
  if (res.status === 401) return { ok: false, kind: "error", message: `คีย์ EasySlip ไม่ถูกต้อง (${code || message})` };
  if (code === "QUOTA_EXCEEDED") return { ok: false, kind: "error", message: "โควต้า EasySlip หมด — เติมแพ็กเกจที่ easyslip.com" };
  return { ok: false, kind: "error", message: `${code} ${message}`.trim() };
}

type Match = { inv: InvoiceRecord; mode: "full" | "deposit"; due: number };

/**
 * หาบิลค้างของลูกค้าที่ยอดตรงกับสลิป — ต้องเจอใบเดียวพอดีเท่านั้น
 * preferInvoiceId = ลูกค้าแนบสลิปจากหน้าจ่ายเงินของบิลไหน → ถ้าบิลนั้นตรง ใช้บิลนั้นเลย
 */
export async function matchSlipToInvoice(customerId: string, amount: number, preferInvoiceId?: string) {
  const open = (await listInvoices(customerId)).filter((i) => i.status === "pending" && !i.creditClosed && i.total > 0);
  const matches: Match[] = [];
  const dues: { inv: InvoiceRecord; due: number; depositDue: number }[] = [];
  for (const inv of open) {
    const already = await incomeForInvoice(inv.id);
    const due = Math.max(0, inv.total - already);
    const depositDue = inv.deposit > 0 && !inv.depositReceivedAt ? Math.max(0, inv.deposit - already) : 0;
    dues.push({ inv, due, depositDue });
    if (due > 0 && Math.abs(due - amount) < 0.01) matches.push({ inv, mode: "full", due });
    else if (depositDue > 0 && depositDue < due && Math.abs(depositDue - amount) < 0.01) {
      matches.push({ inv, mode: "deposit", due: depositDue });
    }
  }
  const preferred = preferInvoiceId ? matches.find((m) => m.inv.id === preferInvoiceId) : undefined;
  return { match: preferred || (matches.length === 1 ? matches[0] : null), matches, dues };
}

/** สลิปเก่าเกินไป (โอนเกิน 7 วันก่อน) = ไม่ลงเอง ให้พนักงานดู */
function slipTooOld(slip: SlipData) {
  if (!slip.transDate || !/^\d{8}$/.test(slip.transDate)) return false;
  const d = Date.parse(`${slip.transDate.slice(0, 4)}-${slip.transDate.slice(4, 6)}-${slip.transDate.slice(6, 8)}T00:00:00+07:00`);
  return Number.isFinite(d) && Date.now() - d > 7 * 24 * 60 * 60 * 1000;
}

/** Telegram ใช้ HTML — ข้อความจากสลิป/ระบบตรวจต้องกันอักษรพิเศษ */
const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function slipLine(slip?: SlipData): Record<string, string> {
  if (!slip) return {};
  return {
    ยอดในสลิป: `${slip.amount.toLocaleString()} บาท`,
    ผู้โอน: esc(slip.senderName || "-"),
    เวลาโอน: [slip.transDate, slip.transTime].filter(Boolean).join(" ") || "-",
    เลขอ้างอิง: esc(slip.transRef),
  };
}

async function downloadLineContent(messageId: string, token: string) {
  const res = await fetch(`https://api-data.line.me/v2/bot/message/${encodeURIComponent(messageId)}/content`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`ดึงรูปจาก LINE ไม่ได้ (HTTP ${res.status})`);
  return { data: await res.arrayBuffer(), type: res.headers.get("content-type") || "image/jpeg" };
}

/** ข้อความสั้นตอบลูกค้าตอนพนักงานต้องตรวจเอง (คุยในแชท = ข้อความธรรมดาได้) */
const WAIT_TEXT = "ได้รับสลิปแล้วค่ะ 🙏 เดี๋ยวพนักงานตรวจสอบยอดแล้วแจ้งกลับนะคะ";

export type SlipResult =
  /** ปิดบิลแล้ว / รับมัดจำแล้ว — cards = การ์ดใบเสร็จ/ขอบคุณมัดจำที่ควรส่งลูกค้า */
  | { status: "paid" | "deposit"; invoiceId: string; cards: object[] }
  /** ไม่ได้ลงอะไร — แจ้ง Telegram ให้พนักงานตรวจแล้ว */
  | { status: "review"; reason: string };

/**
 * แกนกลาง: ผลตรวจสลิป 1 ใบ ของลูกค้า 1 คน → ลงบิล (ถ้าชัวร์) หรือส่งให้พนักงานดู
 * ใช้ทั้งรูปที่ลูกค้าส่งในแชท และปุ่มแนบสลิปในหน้าจ่ายเงิน (/app/pay/[id])
 */
export async function applySlipCheck(opts: {
  config: SiteConfig;
  customerId: string;
  who: string;
  check: Exclude<SlipCheck, { ok: false; kind: "not_slip" }>;
  preferInvoiceId?: string;
  /** แนบมาจากไหน — โชว์ใน Telegram */
  source: "chat" | "pay_page";
  /** อัปรูปสลิปแล้วคืน URL (หน้าจ่ายเงิน) — เรียกเฉพาะตอนต้องให้พนักงานดูใน Telegram */
  slipImageUrl?: () => Promise<string | undefined>;
}): Promise<SlipResult> {
  const { config, check } = opts;
  const via = opts.source === "chat" ? "แชท LINE" : "หน้าจ่ายเงิน";
  const staff = async (title: string, extra: Record<string, string>) => {
    const text = formatBookingTelegram(title, {
      ลูกค้า: esc(opts.who),
      แนบมาทาง: via,
      ...extra,
      ทำต่อ: opts.source === "chat" ? "เปิดแชท LINE OA ดูสลิป แล้วกดรับเงินในหลังร้านเอง" : "ดูรูปสลิป แล้วกดรับเงินในหลังร้านเอง",
    });
    const url = opts.slipImageUrl ? await opts.slipImageUrl().catch(() => undefined) : undefined;
    if (url) {
      const sent = await sendTelegramPhoto(url, text).catch(() => ({ ok: false }));
      if (sent.ok) return;
    }
    await sendTelegram(text).catch(() => null);
  };
  const review = async (title: string, extra: Record<string, string>, reason: string): Promise<SlipResult> => {
    await staff(title, extra);
    return { status: "review", reason };
  };

  if (!check.ok) {
    if (check.kind === "error") {
      return review("⚠️ บอทตรวจสลิปไม่ได้ (ระบบตรวจขัดข้อง)", { สาเหตุ: esc(check.message.slice(0, 200)) }, "error");
    }
    return review("🚩 สลิปตรวจไม่ผ่าน — ยังไม่ได้ลงบิล", { สาเหตุ: esc(check.message), ...slipLine(check.slip) }, check.reason);
  }

  const slip = check.slip;
  if (slipTooOld(slip)) return review("🚩 สลิปเก่าเกิน 7 วัน — ยังไม่ได้ลงบิล", slipLine(slip), "old");

  const { match, dues } = await matchSlipToInvoice(opts.customerId, slip.amount, opts.preferInvoiceId);
  if (!match) {
    return review(
      "🧾 ได้สลิปจริง แต่ยอดไม่ตรงบิลไหนพอดี — ยังไม่ได้ลงบิล",
      {
        ...slipLine(slip),
        บิลค้าง:
          dues
            .map((d) => `${d.inv.id} คงเหลือ ${d.due.toLocaleString()}${d.depositDue ? ` (มัดจำ ${d.depositDue.toLocaleString()})` : ""}`)
            .join(" · ") || "-",
      },
      "amount"
    );
  }

  const actor = `บอทตรวจสลิป (${via})`;
  if (match.mode === "deposit") {
    const res = await receiveInvoiceDeposit(match.inv.id);
    if (!res.ok) {
      return review("⚠️ บอทลงมัดจำไม่สำเร็จ", { บิล: match.inv.id, สาเหตุ: res.error, ...slipLine(slip) }, "error");
    }
    await logAudit({
      tenantId: requireTenantId(),
    actorType: "tenant",
    actorId: actor,
      action: "receive_deposit",
      resourceType: "invoice",
      resourceId: match.inv.id,
      afterState: { ลูกค้า: match.inv.customerName, มัดจำ: res.deposit, คงเหลือ: res.remaining, สลิป: slip.transRef, ส่งการ์ดขอบคุณ: "ส่ง (บอท)" },
    });
    await sendTelegram(
      formatBookingTelegram("💰 รับมัดจำแล้ว (บอทตรวจสลิป)", {
        ลูกค้า: match.inv.customerName,
        น้อง: match.inv.catName,
        มัดจำ: `${res.deposit} บาท`,
        คงเหลือ: `${res.remaining} บาท`,
        บิล: match.inv.id,
        แนบมาทาง: via,
        ...slipLine(slip),
      })
    ).catch(() => null);
    const msgs = config.messages;
    return {
      status: "deposit",
      invoiceId: match.inv.id,
      cards: [
        buildDepositThanksFlex(
          {
            title: msgs.depositThanksTitle,
            body: renderTemplate(msgs.depositThanksBody, {
              name: match.inv.customerName,
              cat: politeCat(match.inv.catName),
              amount: res.deposit.toLocaleString(),
            }),
            terms: msgs.depositTerms || [],
            amount: res.deposit,
          },
          config.cards?.depositThanks
        ),
      ],
    };
  }

  const result = await markInvoicePaid(match.inv.id, "transfer");
  if (!result.ok) {
    return review("⚠️ บอทปิดบิลไม่สำเร็จ", { บิล: match.inv.id, สาเหตุ: String(result.error), ...slipLine(slip) }, "error");
  }
  const paid = result.invoice!;
  await logAudit({
    tenantId: requireTenantId(),
    actorType: "tenant",
    actorId: actor,
    action: "mark_paid",
    resourceType: "invoice",
    resourceId: paid.id,
    afterState: { ลูกค้า: paid.customerName, ยอด: paid.total, เก็บรอบนี้: result.settleAmount, วิธีจ่าย: "transfer", สลิป: slip.transRef },
  });
  await logAudit({
    tenantId: requireTenantId(),
    actorType: "tenant",
    actorId: actor,
    action: "send_receipt",
    resourceType: "invoice",
    resourceId: paid.id,
    afterState: { ลูกค้า: paid.customerName, ยอด: paid.total, วิธีส่ง: "บอทตรวจสลิป" },
  });
  const gotDeposit = (result.alreadyReceived || 0) > 0;
  await sendTelegram(
    formatBookingTelegram(gotDeposit ? "💰 รับยอดคงเหลือแล้ว (บอทตรวจสลิป ปิดบิล)" : "💰 รับชำระเงินแล้ว (บอทตรวจสลิป)", {
      ลูกค้า: paid.customerName,
      น้อง: paid.catName,
      ยอดรอบนี้: `${result.settleAmount} บาท`,
      รวมทั้งบิล: `${paid.total} บาท`,
      แต้ม: String(paid.pointsEarned || 0),
      บิล: paid.id,
      แนบมาทาง: via,
      ...slipLine(slip),
    })
  ).catch(() => null);
  await rewardReferralOnFirstVisit(result.customer);
  return { status: "paid", invoiceId: paid.id, cards: [await buildInvoiceReceiptFlex(paid, config)] };
}

export type SlipOutcome =
  | { handled: false }
  /** ตอบลูกค้าแล้ว — messages = การ์ดใบเสร็จ/ขอบคุณ หรือข้อความ "พนักงานจะตรวจ" */
  | { handled: true; messages: object[] };

const lastSlipErrorAlert = new Map<string, number>();
/** บอทตรวจสลิปในแชทใช้ไม่ได้ → แจ้ง Telegram ไม่เกิน 6 ชม. ครั้งต่อร้าน (ไม่งั้นลูกค้าส่งรูปน้องทีไรก็เด้ง) */
async function alertSlipCheckError(message: string, who: string) {
  let key = "-";
  try {
    key = requireTenantId();
  } catch {}
  if (Date.now() - (lastSlipErrorAlert.get(key) || 0) < 6 * 60 * 60 * 1000) return;
  lastSlipErrorAlert.set(key, Date.now());
  await sendTelegram(
    `⚠️ <b>บอทตรวจสลิปในแชทใช้ไม่ได้ตอนนี้</b>\n` +
      `ตอนตรวจรูปที่ ${esc(who)} ส่งมาในแชท (รูปนี้อาจไม่ใช่สลิป)\n` +
      `สาเหตุ: ${esc(message.slice(0, 200))}\n` +
      `👉 ถ้ามีลูกค้าส่งสลิป ให้ตรวจเองในแชท LINE · แจ้งซ้ำไม่เกิน 6 ชม. ครั้ง`
  ).catch(() => null);
}

/**
 * รับรูปจากลูกค้าในแชท 1 รูป · handled:false = ไม่ใช่สลิป/ปิดอยู่ ให้ webhook ทำตามเดิม (แจ้งรอเกิน 10 นาที)
 */
export async function handleSlipImage(opts: {
  config: SiteConfig;
  lineUserId: string;
  messageId: string;
  token: string;
}): Promise<SlipOutcome> {
  if (!opts.token) return { handled: false };
  const apiKey = await slipAutoOn(opts.config);
  if (!apiKey) return { handled: false };

  const customer = await findCustomerByLine(opts.lineUserId).catch(() => undefined);
  // ลูกค้ายังไม่สมัคร = ไม่มีบิลให้จับคู่ ไม่เสียโควต้าตรวจสลิป
  if (!customer) return { handled: false };
  const open = (await listInvoices(customer.id)).filter((i) => i.status === "pending" && !i.creditClosed && i.total > 0);
  // ไม่มีบิลค้าง = รูปนี้น่าจะเป็นรูปทั่วไป (ไม่เสียโควต้าตรวจสลิป)
  if (!open.length) return { handled: false };

  let img: { data: ArrayBuffer; type: string };
  try {
    img = await downloadLineContent(opts.messageId, opts.token);
  } catch {
    return { handled: false };
  }

  const check = await verifySlipIfQr(opts.config, img.data, apiKey, img.type);
  if (!check.ok && check.kind === "not_slip") return { handled: false };
  // EasySlip ตรวจไม่ได้ (โควต้าหมด/คีย์ผิด/ระบบล่ม) = ไม่รู้ว่ารูปนี้เป็นสลิปไหม (อาจเป็นรูปน้อง)
  // → ไม่ตอบลูกค้าว่า "ได้รับสลิปแล้ว" ไม่เด้งทุกรูป: เตือนร้านไม่เกิน 6 ชม. ครั้ง (แยกต่อร้าน) แล้วให้ webhook ทำตามเดิม
  if (!check.ok && check.kind === "error") {
    await alertSlipCheckError(check.message, customer.name || customer.lineDisplayName || "ลูกค้า");
    return { handled: false };
  }

  const result = await applySlipCheck({
    config: opts.config,
    customerId: customer.id,
    who: customer.name || customer.lineDisplayName || "ลูกค้า",
    check,
    source: "chat",
  });
  return { handled: true, messages: result.status === "review" ? [{ type: "text", text: WAIT_TEXT }] : result.cards };
}
