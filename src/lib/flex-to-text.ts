/**
 * แปลงการ์ด LINE (Flex) เป็นข้อความธรรมดาฉบับเต็ม — ให้ร้านก๊อปไปวางส่งลูกค้าในแชทเอง
 * (เช่นตอนโควตา Broadcast/ข้อความ LINE เต็ม ส่งการ์ดไม่ได้) — ใช้ได้ทั้งฝั่งเบราว์เซอร์และเซิร์ฟเวอร์
 *
 * ข้อความหัว/ท้าย + การใส่ลิงก์ของปุ่ม ร้านตั้งเองได้ที่ /admin/cards › "ข้อความก๊อปส่งเอง"
 * (cards.copyText.texts.header/footer/headerEn/footerEn · cards.copyText.show.links)
 */
import type { CardStyleConfig } from "@/lib/config-types";

type Node = Record<string, unknown>;

export type CopyTextOptions = {
  /** ใส่ลิงก์ของปุ่มในการ์ด (เช่น ลิงก์แนบสลิป/กรอกข้อมูล) — ค่าเริ่มต้น ใส่ */
  links?: boolean;
  header?: string;
  footer?: string;
};

const BLANK = "\u0000";

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function textOf(n: Node): string {
  const spans = Array.isArray(n.contents) ? (n.contents as Node[]) : [];
  const t = spans.length ? spans.map((s) => str(s.text)).join("") : str(n.text);
  return t.replace(/\s+$/g, "").replace(/^\s+/g, "");
}

function linkOf(action: unknown): { label: string; uri: string } | null {
  const a = action as Node | undefined;
  if (!a || a.type !== "uri") return null;
  const uri = str(a.uri) || str((a.altUri as Node | undefined)?.desktop);
  if (!uri) return null;
  return { label: str(a.label).trim(), uri };
}

function linkLine(l: { label: string; uri: string }): string {
  const label = l.label.replace(/[:：]\s*$/, "");
  return label ? `${label}: ${l.uri}` : l.uri;
}

/** ข้อความในกล่องแนวนอนรวมเป็นบรรทัดเดียว (เช่น "อาบน้ำ  500 บาท") */
function inlineText(n: Node): string {
  if (n.type === "text") return textOf(n);
  if (n.type === "box" && Array.isArray(n.contents)) {
    return (n.contents as Node[])
      .map(inlineText)
      .filter(Boolean)
      .join(n.layout === "vertical" ? " " : "  ");
  }
  return "";
}

function walk(n: Node | undefined, out: string[], links: boolean) {
  if (!n || typeof n !== "object") return;
  switch (n.type) {
    case "text": {
      const t = textOf(n);
      if (t) out.push(...t.split("\n"));
      return;
    }
    case "separator":
      out.push(BLANK);
      return;
    case "button": {
      const l = linkOf(n.action);
      if (l && links) out.push(linkLine(l));
      return;
    }
    case "box": {
      const kids = Array.isArray(n.contents) ? (n.contents as Node[]) : [];
      const horizontal = n.layout === "horizontal" || n.layout === "baseline";
      const hasButtons = kids.some((k) => k.type === "button");
      // กล่องแนวนอนที่มีแต่ข้อความ = 1 บรรทัด · มีปุ่มปนอยู่ = ไล่ทีละชิ้น
      if (horizontal && !hasButtons) {
        const line = inlineText(n);
        if (line) out.push(...line.split("\n"));
      } else {
        for (const k of kids) walk(k, out, links);
      }
      const l = linkOf(n.action);
      if (l && links) out.push(linkLine(l));
      return;
    }
    default:
      return;
  }
}

function bubbleLines(b: Node, links: boolean): string[] {
  const out: string[] = [];
  for (const part of ["header", "hero", "body", "footer"] as const) {
    const before = out.length;
    walk(b[part] as Node | undefined, out, links);
    if (out.length > before) out.push(BLANK);
  }
  return out;
}

function messageLines(m: Node, links: boolean): string[] {
  if (m.type === "text") return str(m.text).split("\n");
  if (m.type !== "flex") return [];
  const c = m.contents as Node | undefined;
  if (!c) return str(m.altText) ? [str(m.altText)] : [];
  if (c.type === "carousel" && Array.isArray(c.contents)) {
    const out: string[] = [];
    (c.contents as Node[]).forEach((b, i) => {
      if (i > 0) out.push(BLANK, "────────", BLANK);
      out.push(...bubbleLines(b, links));
    });
    return out;
  }
  return bubbleLines(c, links);
}

/** จำนวนรูปภาพในชุดข้อความ (ข้อความธรรมดาใส่รูปไม่ได้ — บอกร้านให้ส่งรูปแยก) */
export function countImages(messages: Record<string, unknown>[]): number {
  return messages.filter((m) => m?.type === "image").length;
}

/** แปลงชุดข้อความ LINE ทั้งหมด (การ์ด/ข้อความ) เป็นข้อความเดียวพร้อมวาง */
export function messagesToPlainText(messages: Record<string, unknown>[], opts: CopyTextOptions = {}): string {
  const links = opts.links !== false;
  const lines: string[] = [];
  const header = opts.header?.trim();
  if (header) lines.push(...header.split("\n"), BLANK);
  messages.forEach((m, i) => {
    const ls = messageLines(m as Node, links);
    if (!ls.length) return;
    if (i > 0 && lines.length) lines.push(BLANK);
    lines.push(...ls);
  });
  const footer = opts.footer?.trim();
  if (footer) lines.push(BLANK, ...footer.split("\n"));

  // ตัดบรรทัดว่างซ้อน + บรรทัดซ้ำติดกัน
  const out: string[] = [];
  for (const raw of lines) {
    const l = raw === BLANK ? "" : raw.replace(/\s+$/, "");
    if (l === "" && (out.length === 0 || out[out.length - 1] === "")) continue;
    if (l !== "" && out[out.length - 1] === l) continue;
    out.push(l);
  }
  while (out.length && out[out.length - 1] === "") out.pop();
  return out.join("\n");
}

/** ค่าที่ร้านตั้งไว้ใน /admin/cards › ข้อความก๊อปส่งเอง ตามภาษา */
export function copyTextOptions(style: CardStyleConfig | undefined, lang: "th" | "en"): CopyTextOptions {
  const t = style?.texts || {};
  return {
    links: style?.show?.links !== false,
    header: lang === "en" ? t.headerEn ?? "" : t.header ?? "",
    footer: lang === "en" ? t.footerEn ?? "" : t.footer ?? "",
  };
}

/** คัดลอกข้อความ — ใช้ clipboard API ก่อน ไม่ได้ (เช่นเบราว์เซอร์เก่า) ค่อยใช้วิธีเลือกข้อความ */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* ลองวิธีสำรอง */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/**
 * คัดลอกข้อความที่ต้องโหลดก่อน (เช่นดึงการ์ดจากเซิร์ฟเวอร์) ในการกดครั้งเดียว —
 * Safari/iPhone ไม่ยอมให้ก๊อปหลังรอโหลด จึงส่ง promise ให้ ClipboardItem ตั้งแต่ตอนกด
 * ใช้ไม่ได้ค่อยรอข้อความแล้วลองวิธีปกติ · คืน false = ก๊อปไม่ได้ (ให้เปิดข้อความให้ก๊อปเอง)
 */
export async function copyLaterToClipboard(getText: Promise<string>): Promise<boolean> {
  try {
    const CI = (window as unknown as { ClipboardItem?: typeof ClipboardItem }).ClipboardItem;
    if (CI && navigator.clipboard?.write) {
      const blob = getText.then((t) => {
        if (!t) throw new Error("empty");
        return new Blob([t], { type: "text/plain" });
      });
      await navigator.clipboard.write([new CI({ "text/plain": blob })]);
      return true;
    }
  } catch {
    /* ลองวิธีปกติ */
  }
  try {
    const t = await getText;
    return t ? await copyToClipboard(t) : false;
  } catch {
    return false;
  }
}
