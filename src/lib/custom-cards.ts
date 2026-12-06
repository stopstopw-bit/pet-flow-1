/**
 * การ์ด LINE ที่ร้านสร้างเอง (หลังบ้าน › ปรับแต่งการ์ด LINE › การ์ดที่สร้างเอง) — เปิดรายร้านที่ automation.customCards (ไม่มีค่า = ปิด)
 *
 * เก็บใน config.customCards (JSON ในตาราง site_config เดิม — ไม่เพิ่มตาราง/คอลัมน์)
 * ใช้ได้ 3 ทาง: ส่งเองจากแผ่น "ส่ง LINE" · ส่งหาหลายคน (โปรโมชั่น › ส่งทาง LINE) ·
 * ส่งอัตโนมัติก่อน/หลังวันนัด (cron /api/cron/custom-cards ทุกชั่วโมง ส่งตามชั่วโมงที่ร้านตั้ง)
 *
 * ไฟล์นี้ใช้ได้ทั้งเบราว์เซอร์ (พรีวิวในหน้าแก้การ์ด) และเซิร์ฟเวอร์ — ห้าม import โค้ดฝั่งเซิร์ฟเวอร์
 */
import {
  broadcastActionLabel,
  parseBroadcastActions,
  type BroadcastActionId,
} from "./broadcast-constants";

export type CustomCardButton = {
  /** link = ลิงก์ที่ร้านพิมพ์เอง · action = ปุ่มลัดในแอป (จองห้อง/อาบน้ำ/แชท/แผนที่/คูปอง ฯลฯ) */
  kind: "link" | "action";
  /** ชื่อปุ่ม — ว่าง = ใช้ชื่อปุ่มลัดเดิม */
  label: string;
  url?: string;
  action?: BroadcastActionId;
};

export type CustomCardSchedule = {
  /** เปิดส่งอัตโนมัติ */
  enabled: boolean;
  /** นับจากวันไหน: start = วันเข้าพัก/วันนัดอาบน้ำ · end = วันเช็คเอาท์/วันนัดอาบน้ำ */
  anchor: "start" | "end";
  /** กี่วัน — ติดลบ = ก่อน · บวก = หลัง · 0 = วันนั้นเลย */
  offsetDays: number;
  /** นัดแบบไหน */
  service: "all" | "room" | "groom";
  /** ส่งกี่โมง (เวลาไทย 0–23) */
  hour: number;
};

export type CustomCard = {
  id: string;
  /** ชื่อการ์ดที่ร้านเห็นในหลังบ้าน (ลูกค้าไม่เห็น) */
  name: string;
  /** ปิด = ไม่โผล่ให้ส่ง และไม่ส่งอัตโนมัติ */
  active: boolean;
  /** แถบหัวการ์ด — ว่าง = ไม่มีแถบ */
  header?: string;
  headerColor?: string;
  headerTextColor?: string;
  /** รูปบนการ์ด (URL — อัปโหลดแล้ว config-store ย้ายขึ้น Storage ให้เอง) */
  imageUrl?: string;
  /** สัดส่วนรูป */
  imageRatio?: "20:13" | "1:1" | "4:3" | "3:4";
  title: string;
  body: string;
  titleColor?: string;
  buttonColor?: string;
  buttons: CustomCardButton[];
  /** โผล่ในแผ่น "ส่ง LINE" (หน้าลูกค้า/นัด/บิล) ให้กดส่งเอง */
  manual: boolean;
  schedule?: CustomCardSchedule;
  updatedAt?: string;
};

export const CUSTOM_CARD_MAX = 30;
export const CUSTOM_CARD_BUTTON_MAX = 3;
/** หัวข้อ "ปิดอัตโนมัติรายนัด" ของการ์ดที่ร้านสร้าง = custom:<id> */
export const customAutoTopic = (id: string) => `custom:${id}`;

export const CUSTOM_CARD_DEFAULT_COLORS = {
  headerColor: "#6e2f48",
  headerTextColor: "#FFFFFF",
  titleColor: "#5C4033",
  buttonColor: "#bd3a6a",
};

/** คำแทนในข้อความ — ร้านพิมพ์ในหัวข้อ/ข้อความ แล้วระบบเติมให้ตอนส่ง */
export const CUSTOM_CARD_VARS: { key: string; label: string }[] = [
  { key: "{customer}", label: "ชื่อลูกค้า" },
  { key: "{pet}", label: "ชื่อน้อง" },
  { key: "{date}", label: "วันนัด / วันเข้าพัก" },
  { key: "{checkout}", label: "วันกลับบ้าน" },
  { key: "{shop}", label: "ชื่อร้าน" },
];

export type CustomCardVars = {
  customer?: string;
  cat?: string;
  date?: string;
  checkout?: string;
  shop?: string;
};

export function newCustomCard(): CustomCard {
  return {
    id: `cc${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: "การ์ดใหม่",
    active: true,
    header: "",
    title: "",
    body: "",
    buttons: [],
    manual: true,
    schedule: { enabled: false, anchor: "start", offsetDays: -1, service: "all", hour: 10 },
  };
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const color = (v: unknown, fallback: string) => (typeof v === "string" && HEX.test(v) ? v : fallback);

/** ลิงก์ที่ LINE ยอมให้เปิดจากปุ่ม */
export function isValidCardUrl(url: string) {
  return /^(https?:\/\/[^\s]+|tel:[0-9+\-]+|line:\/\/[^\s]+)$/i.test(url.trim());
}

/** อ่าน/ทำความสะอาดรายการการ์ดจาก config — ของแปลกปลอมทิ้ง */
export function readCustomCards(raw: unknown): CustomCard[] {
  if (!Array.isArray(raw)) return [];
  const out: CustomCard[] = [];
  for (const r of raw.slice(0, CUSTOM_CARD_MAX)) {
    if (!r || typeof r !== "object") continue;
    const x = r as Record<string, unknown>;
    const id = String(x.id || "").trim();
    if (!id) continue;
    const s = (x.schedule || {}) as Record<string, unknown>;
    const buttons = (Array.isArray(x.buttons) ? x.buttons : [])
      .map((b): CustomCardButton | null => {
        if (!b || typeof b !== "object") return null;
        const y = b as Record<string, unknown>;
        if (y.kind === "action") {
          const [action] = parseBroadcastActions([String(y.action || "")]);
          return action ? { kind: "action", label: String(y.label || "").slice(0, 20), action } : null;
        }
        return { kind: "link", label: String(y.label || "").slice(0, 20), url: String(y.url || "").trim() };
      })
      .filter((b): b is CustomCardButton => !!b)
      .slice(0, CUSTOM_CARD_BUTTON_MAX);
    const offset = Math.round(Number(s.offsetDays) || 0);
    const hour = Math.round(Number(s.hour));
    out.push({
      id,
      name: String(x.name || "การ์ด").slice(0, 60),
      active: x.active !== false,
      header: String(x.header || "").slice(0, 60),
      headerColor: color(x.headerColor, CUSTOM_CARD_DEFAULT_COLORS.headerColor),
      headerTextColor: color(x.headerTextColor, CUSTOM_CARD_DEFAULT_COLORS.headerTextColor),
      imageUrl: String(x.imageUrl || "") || undefined,
      imageRatio: (["20:13", "1:1", "4:3", "3:4"] as const).find((v) => v === x.imageRatio) || "20:13",
      title: String(x.title || "").slice(0, 120),
      body: String(x.body || "").slice(0, 1500),
      titleColor: color(x.titleColor, CUSTOM_CARD_DEFAULT_COLORS.titleColor),
      buttonColor: color(x.buttonColor, CUSTOM_CARD_DEFAULT_COLORS.buttonColor),
      buttons,
      manual: x.manual !== false,
      schedule: {
        enabled: s.enabled === true,
        anchor: s.anchor === "end" ? "end" : "start",
        offsetDays: Math.max(-60, Math.min(60, offset)),
        service: s.service === "room" || s.service === "groom" ? s.service : "all",
        hour: Number.isFinite(hour) && hour >= 0 && hour <= 23 ? hour : 10,
      },
      updatedAt: x.updatedAt ? String(x.updatedAt) : undefined,
    });
  }
  return out;
}

/** การ์ดนี้ยังขาดอะไร (ว่าง = พร้อมส่ง) */
export function customCardProblem(card: CustomCard): string {
  if (!card.title.trim() && !card.body.trim() && !card.imageUrl) return "ใส่หัวข้อ ข้อความ หรือรูปอย่างน้อย 1 อย่าง";
  for (const b of card.buttons) {
    if (b.kind === "link") {
      if (!b.label.trim()) return "ปุ่มลิงก์ต้องมีชื่อปุ่ม";
      if (!isValidCardUrl(b.url || "")) return `ลิงก์ของปุ่ม "${b.label}" ต้องขึ้นต้นด้วย https:// (หรือ tel:)`;
    }
  }
  return "";
}

/** เติมคำแทน {customer} {cat} ... — ไม่มีค่าก็ใช้คำกลาง ๆ */
export function fillCustomCardText(text: string, v: CustomCardVars) {
  return text
    .replace(/\{customer\}/g, v.customer || "คุณลูกค้า")
    .replace(/\{(?:cat|pet)\}/g, v.cat || "น้องๆ")
    .replace(/\{date\}/g, v.date || "")
    .replace(/\{checkout\}/g, v.checkout || v.date || "")
    .replace(/\{shop\}/g, v.shop || "");
}

/** ปุ่มของการ์ด → label + uri (ปุ่มลัดในแอปต้องให้คนเรียกแปลงเป็นลิงก์จริง เพราะต้องรู้ LIFF/โดเมน) */
export function customCardButtons(
  card: CustomCard,
  resolveAction: (id: BroadcastActionId) => string
): { label: string; uri: string }[] {
  return card.buttons
    .map((b) => {
      if (b.kind === "action" && b.action) {
        return { label: (b.label.trim() || broadcastActionLabel(b.action)).slice(0, 20), uri: resolveAction(b.action) };
      }
      const url = (b.url || "").trim();
      return isValidCardUrl(url) && b.label.trim() ? { label: b.label.trim().slice(0, 20), uri: url } : null;
    })
    .filter((b): b is { label: string; uri: string } => !!b && !!b.uri)
    .slice(0, CUSTOM_CARD_BUTTON_MAX);
}

/** สร้าง LINE Flex Message ของการ์ด — ใช้ทั้งพรีวิวและส่งจริง */
export function buildCustomCardFlex(
  card: CustomCard,
  vars: CustomCardVars,
  buttons: { label: string; uri: string }[]
) {
  const title = fillCustomCardText(card.title, vars).trim();
  const body = fillCustomCardText(card.body, vars).trim();
  const header = fillCustomCardText(card.header || "", vars).trim();
  const bodyContents: object[] = [];
  if (title) {
    bodyContents.push({
      type: "text",
      text: title,
      weight: "bold",
      size: "lg",
      color: card.titleColor || CUSTOM_CARD_DEFAULT_COLORS.titleColor,
      wrap: true,
    });
  }
  if (body) {
    bodyContents.push({
      type: "text",
      text: body,
      size: "sm",
      color: "#4E3E32",
      wrap: true,
      ...(title ? { margin: "md" } : {}),
    });
  }
  const bubble: Record<string, unknown> = { type: "bubble", size: "mega" };
  if (header) {
    bubble.header = {
      type: "box",
      layout: "vertical",
      backgroundColor: card.headerColor || CUSTOM_CARD_DEFAULT_COLORS.headerColor,
      paddingAll: "16px",
      contents: [
        {
          type: "text",
          text: header,
          color: card.headerTextColor || CUSTOM_CARD_DEFAULT_COLORS.headerTextColor,
          weight: "bold",
          size: "md",
          wrap: true,
        },
      ],
    };
  }
  if (card.imageUrl) {
    bubble.hero = {
      type: "image",
      url: card.imageUrl,
      size: "full",
      aspectRatio: card.imageRatio || "20:13",
      aspectMode: "cover",
    };
  }
  if (bodyContents.length) {
    bubble.body = { type: "box", layout: "vertical", paddingAll: "16px", contents: bodyContents };
  }
  if (buttons.length) {
    bubble.footer = {
      type: "box",
      layout: "vertical",
      spacing: "sm",
      contents: buttons.map((b) => ({
        type: "button",
        style: "primary",
        height: "sm",
        color: card.buttonColor || CUSTOM_CARD_DEFAULT_COLORS.buttonColor,
        action: { type: "uri", label: b.label, uri: b.uri },
      })),
    };
  }
  // LINE ไม่รับ bubble ที่ไม่มีอะไรเลย — กันไว้ด้วยข้อความชื่อการ์ด
  if (!bubble.header && !bubble.hero && !bubble.body) {
    bubble.body = { type: "box", layout: "vertical", contents: [{ type: "text", text: card.name, wrap: true }] };
  }
  return {
    type: "flex",
    altText: (title || header || body || card.name).slice(0, 380),
    contents: bubble,
  };
}

/** ข้อความอธิบายเวลาส่งอัตโนมัติ เช่น "1 วันก่อนวันเข้าพัก/วันนัด · 10:00 น. · ทุกนัด" */
export function describeSchedule(s?: CustomCardSchedule) {
  if (!s?.enabled) return "ไม่ส่งอัตโนมัติ";
  const anchor = s.anchor === "end" ? "วันกลับบ้าน (เช็คเอาท์ / วันอาบน้ำ)" : "วันเข้าพัก / วันนัดอาบน้ำ";
  const when =
    s.offsetDays === 0
      ? `ตรง${anchor}`
      : `${Math.abs(s.offsetDays)} วัน${s.offsetDays < 0 ? "ก่อน" : "หลัง"}${anchor}`;
  const svc = s.service === "room" ? "นัดเข้าพัก" : s.service === "groom" ? "นัดอาบน้ำ" : "ทุกนัด";
  return `${when} · ${String(s.hour).padStart(2, "0")}:00 น. · ${svc}`;
}
