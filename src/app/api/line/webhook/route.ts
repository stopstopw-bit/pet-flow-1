import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { getLineCredentials } from "@/lib/line-config";
import { findCustomerByLine } from "@/lib/customers-store";
import { sendTelegram, sendTelegramPhoto } from "@/lib/telegram";
import { shouldNotifyUnanswered } from "@/lib/chat-watch-store";
import { getSiteConfig } from "@/lib/config-store";
import { aiChatReady, aiChatSettings, chatForTelegram, draftAiChatReply, replyLine, replyLineText } from "@/lib/ai-chat";
import { handleSlipImage } from "@/lib/slip-auto";
import { pushLineMessage } from "@/lib/line";
import { isEnvOwnerTenant, withResolvedTenant } from "@/lib/tenant-context";
import { linkByCode, parseLinkCode } from "@/lib/shop-bill-line";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// AI ตอบแชท / ตรวจสลิป ใช้เวลาหลายวินาที
export const maxDuration = 60;

/**
 * LINE Messaging API webhook
 * - มีคนเพิ่มเพื่อน LINE OA → ส่งแจ้งเตือนเข้า Telegram แอดมินทันที
 * - ลูกค้าพิมพ์ข้อความ + ร้านเปิด AI ตอบแชทไว้ (ตั้งค่า › AI ตอบแชท · ค่าเริ่มต้นปิด) → AI ตอบกลับเป็นข้อความธรรมดา
 *   ไม่แน่ใจ/ลูกค้าขอคน → แจ้ง Telegram
 * - ลูกค้าส่งรูปสลิป + ร้านเปิดบอทตรวจสลิป (ตั้งค่า › อัตโนมัติ · ค่าเริ่มต้นปิด) → ตรวจกับธนาคาร ยอดตรงบิล = ลงบิล + ตอบการ์ดใบเสร็จ (ดู slip-auto.ts)
 * - ลูกค้าตอบแชท (AI ไม่ได้ตอบ) → แจ้งเตือนเฉพาะตอนทักซ้ำหลังเงียบไปเกิน 10 นาที
 *   (ระบบไม่รู้ว่าพนักงานตอบผ่านแอป LINE OA ไปแล้วหรือยัง — ใช้ "ทักซ้ำหลังเงียบนาน"
 *   เป็นสัญญาณแทนว่าน่าจะยังไม่มีคนตอบ)
 *
 * ตั้งค่า: LINE Developers → Messaging API → Webhook URL =
 *   https://<โดเมนแอป>/api/line/webhook  แล้วกด Verify + เปิด "Use webhook"
 * ต้องตั้ง Channel Secret ไว้เสมอ (หน้าตั้งค่า LINE ในหลังบ้าน หรือ env LINE_CHANNEL_SECRET
 * สำหรับร้าน bootstrap) — ไม่งั้น webhook นี้จะปฏิเสธทุก request เพราะตรวจลายเซ็นไม่ได้
 * (ก่อนหน้านี้ถ้าไม่ตั้ง secret ระบบจะข้ามการตรวจไปเฉยๆ — ใครก็ปลอม event ส่งเข้ามาได้)
 */

type LineMessage = { type: string; text?: string; id?: string };
type LineEvent = {
  type: string;
  replyToken?: string;
  source?: { type?: string; userId?: string };
  message?: LineMessage;
};

function describeMessage(m?: LineMessage) {
  if (!m) return "(ไม่มีข้อความ)";
  switch (m.type) {
    case "text":
      return m.text?.trim() || "(ข้อความว่าง)";
    case "image":
      return "[ส่งรูปภาพ 🖼️]";
    case "sticker":
      return "[ส่งสติกเกอร์ 😺]";
    case "video":
      return "[ส่งวิดีโอ 🎬]";
    case "audio":
      return "[ส่งข้อความเสียง 🎤]";
    case "file":
      return "[ส่งไฟล์ 📎]";
    case "location":
      return "[ส่งตำแหน่งที่ตั้ง 📍]";
    default:
      return `[${m.type}]`;
  }
}

function verifySignature(body: string, signature: string | null, secret: string) {
  if (!signature) return false;
  const hash = crypto.createHmac("sha256", secret).update(body).digest("base64");
  try {
    return crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(signature));
  } catch {
    return false;
  }
}

async function lineProfile(userId: string, token: string) {
  if (!token) return { displayName: "", pictureUrl: "" };
  try {
    const res = await fetch(`https://api.line.me/v2/bot/profile/${userId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return { displayName: "", pictureUrl: "" };
    const data = (await res.json()) as {
      displayName?: string;
      pictureUrl?: string;
    };
    return {
      displayName: data.displayName || "",
      pictureUrl: data.pictureUrl || "",
    };
  } catch {
    return { displayName: "", pictureUrl: "" };
  }
}

/**
 * AI ตอบแชท — คืน true ถ้าตอบลูกค้าไปแล้ว (ไม่ต้องแจ้ง "ลูกค้ารอเกิน 10 นาที")
 * ปิดอยู่ / หยุดชั่วคราวหลังส่งต่อพนักงาน / AI พัง → false ให้ไหลไปทางเดิม
 */
let lastAiErrorAlert = 0;

async function tryAiReply(userId: string, text: string, replyToken: string, token: string) {
  if (!token || !aiChatReady()) return false;
  const config = await getSiteConfig();
  if (!aiChatSettings(config, false).enabled) return false;
  const customer = await findCustomerByLine(userId).catch(() => null);
  const result = await draftAiChatReply({ config, userId, text, customer });
  if (result.kind === "error") {
    // แจ้งไม่เกินชั่วโมงละครั้ง (เช่น เครดิต OpenAI หมด จะได้ไม่เด้งทุกข้อความ)
    if (Date.now() - lastAiErrorAlert < 60 * 60 * 1000) return false;
    lastAiErrorAlert = Date.now();
    await sendTelegram(`⚠️ AI ตอบแชทไม่ได้ — ให้พนักงานตอบแทน\n${result.error.slice(0, 200)}`).catch(() => null);
    return false;
  }
  if (result.kind !== "reply") return false;
  const sent = await replyLineText(replyToken, result.text, token);
  if (!sent) return false;
  const who = customer?.name || customer?.lineDisplayName || "ลูกค้า (ยังไม่ลงทะเบียน)";
  if (result.handoff) {
    const s = aiChatSettings(config, false);
    await sendTelegram(
      `🙋 ลูกค้ารอพนักงานตอบ (AI ส่งต่อให้)\n\n👤 ${who}\n${chatForTelegram(result.history)}\n\n👉 เปิดแอป LINE Official Account เพื่อตอบกลับ · AI จะเงียบกับลูกค้าคนนี้ ${s.pauseHours} ชม.`
    ).catch(() => null);
  } else if (aiChatSettings(config, false).notifyEachReply) {
    await sendTelegram(`🤖 AI ตอบแชท\n👤 ${who}\n${chatForTelegram(result.history, 2)}`).catch(() => null);
  }
  return true;
}

/** ให้กด Verify / เช็คสถานะได้ */
export async function GET() {
  return NextResponse.json({ ok: true, endpoint: "line-webhook" });
}

async function postHandler(req: NextRequest) {
  const raw = await req.text();

  // ต้อง fail closed — ถ้ายังไม่ตั้ง secret เลย ห้ามข้ามการตรวจไปเฉยๆ (เท่ากับเปิดโล่งให้ปลอม event ได้)
  const creds = await getLineCredentials();
  const secret = creds?.channelSecret?.trim();
  if (!secret) {
    return NextResponse.json(
      { ok: false, error: "channel secret not configured" },
      { status: 401 }
    );
  }
  const sig = req.headers.get("x-line-signature");
  if (!verifySignature(raw, sig, secret)) {
    return NextResponse.json({ ok: false, error: "bad signature" }, { status: 401 });
  }

  let payload: { events?: LineEvent[] };
  try {
    payload = JSON.parse(raw) as { events?: LineEvent[] };
  } catch {
    return NextResponse.json({ ok: true });
  }

  const events = payload.events || [];
  const token = creds?.channelToken || "";

  await Promise.all(
    events.map(async (ev) => {
      try {
        if (ev.type === "message") {
          const userId = ev.source?.userId || "";
          if (!userId) return;
          // LINE ของระบบ: เจ้าของร้านส่ง "ผูกบิล XXXXXX" จากหน้าค่าบริการ → ผูก LINE นี้ไว้รับบิลค่าบริการของร้านนั้น
          const linkCode =
            ev.source?.type === "user" && ev.message?.type === "text" ? parseLinkCode(ev.message.text || "") : null;
          if (linkCode && (await isEnvOwnerTenant())) {
            const { displayName } = await lineProfile(userId, token);
            const shop = await linkByCode(linkCode, userId, displayName);
            const reply = shop
              ? `✅ ผูก LINE นี้กับร้าน ${shop} แล้ว\nต่อไปบิลค่าบริการระบบและผลการต่ออายุจะส่งมาที่แชทนี้ค่ะ`
              : "รหัสผูกบิลไม่ถูกต้องหรือหมดอายุแล้ว กดปุ่ม \"ผูก LINE รับบิล\" ในหน้าค่าบริการอีกครั้งนะคะ";
            if (ev.replyToken) await replyLineText(ev.replyToken, reply, token);
            return;
          }
          // ตอบเฉพาะแชท 1:1 ที่เป็นข้อความ (รูป/สติกเกอร์/กลุ่ม → ให้พนักงานดูเหมือนเดิม)
          if (ev.source?.type === "user" && ev.message?.type === "text" && ev.message.text?.trim() && ev.replyToken) {
            const handled = await tryAiReply(userId, ev.message.text, ev.replyToken, token);
            if (handled) return;
          }
          // ลูกค้าส่งรูป → ถ้าเป็นสลิปที่ตรวจผ่าน+ยอดตรงบิล บอทลงบิลแล้วส่งใบเสร็จเอง (ดู slip-auto.ts)
          if (ev.source?.type === "user" && ev.message?.type === "image" && ev.message.id) {
            const slip = await handleSlipImage({
              config: await getSiteConfig(),
              lineUserId: userId,
              messageId: ev.message.id,
              token,
            }).catch(() => ({ handled: false as const }));
            if (slip.handled) {
              const replied = ev.replyToken ? await replyLine(ev.replyToken, slip.messages, token) : false;
              // replyToken หมดอายุ (ตรวจนาน) → ส่งแบบ push แทน ใบเสร็จต้องถึงลูกค้า
              if (!replied) await pushLineMessage(userId, slip.messages).catch(() => null);
              return;
            }
          }
          const notify = await shouldNotifyUnanswered(userId);
          if (!notify) return;
          const customer = await findCustomerByLine(userId).catch(() => null);
          const who = customer?.name || customer?.lineDisplayName || "ลูกค้า (ยังไม่ลงทะเบียน)";
          const text = describeMessage(ev.message);
          await sendTelegram(
            `⏰ ลูกค้ารอเกิน 10 นาที ยังไม่มีคนตอบ\n\n👤 ${who}\n🗨️ ${text}\n\n👉 เปิดแอป LINE Official Account เพื่อตอบกลับ`
          );
        } else if (ev.type === "follow") {
          const userId = ev.source?.userId || "";
          const { displayName, pictureUrl } = await lineProfile(userId, token);
          const name = displayName || "ไม่ทราบชื่อ";
          const caption = `👋 มีคนเพิ่มเพื่อนที่ LINE OA\nชื่อไลน์: ${name}`;
          if (pictureUrl) {
            const sent = await sendTelegramPhoto(pictureUrl, caption);
            if (!sent.ok) await sendTelegram(caption);
          } else {
            await sendTelegram(caption);
          }
        }
      } catch {
        // อย่าให้ event เดียวพัง — ต้องคืน 200 ให้ LINE เสมอ
      }
    })
  );

  return NextResponse.json({ ok: true });
}

// R1/R3: resolve ร้านจาก /s/<slug>/api/line/webhook (header x-tenant-slug) → bootstrap ถ้าไม่มี
export function POST(req: NextRequest) { return withResolvedTenant(req, () => postHandler(req)); }
