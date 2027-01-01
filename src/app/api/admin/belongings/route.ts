import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { loadBelongings, saveBelongings } from "@/lib/belongings";
import { belongingsFor, belongingsSummary, resolveBelongings, type BelongingsEntry } from "@/lib/belongings-shared";
import { stayNoteWhen } from "@/lib/stay-notes-shared";
import { uploadPrivateDataUrl } from "@/lib/supabase/storage";
import { getSiteConfig } from "@/lib/config-store";
import { runAfterResponse } from "@/lib/after-response";
import { sendTelegram, sendTelegramPhotos } from "@/lib/telegram";
import { SESSION_COOKIE, verifySession } from "@/lib/auth";
import { withTenant } from "@/lib/tenant-context";

export const dynamic = "force-dynamic";

/**
 * ของฝากลูกค้า (หลังร้านเท่านั้น อ่าน/เขียนเฉพาะร้านของตัวเอง) — เปิดที่ ตั้งค่า › อัตโนมัติ (ไม่เปิด = ปิด)
 * GET → ทุกรายการ (การ์ดนัดทุกใบใช้ชุดเดียวกัน)
 * POST { action: "save", ids, customerName, catNames?, service?, from, to?, photo?, removePhoto?, items?, text? }
 * POST { action: "return", ids, undo? }
 */
export async function GET(req: NextRequest) {
  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return withTenant(session.tenantId, async () => NextResponse.json({ entries: await loadBelongings() }));
}

type Body = {
  action?: string;
  ids?: unknown;
  customerName?: string;
  catNames?: string;
  service?: string;
  from?: string;
  to?: string;
  photo?: string;
  removePhoto?: string;
  items?: unknown;
  text?: string;
  undo?: boolean;
};

const day = (s: unknown) => {
  const v = String(s || "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "";
};

export async function POST(req: NextRequest) {
  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as Body;
  return withTenant(session.tenantId, () => handlePost(body));
}

async function handlePost(body: Body) {
  const ids = Array.isArray(body.ids) ? body.ids.map(String).filter(Boolean).slice(0, 50) : [];
  if (!ids.length) return NextResponse.json({ error: "bad_request" }, { status: 400 });

  const config = await getSiteConfig();
  if (config.automation?.belongings !== true) {
    return NextResponse.json({ error: "feature_disabled" }, { status: 403 });
  }
  const opts = resolveBelongings(config.belongings);
  const entries = await loadBelongings();
  const found = belongingsFor(entries, ids);
  const now = new Date().toISOString();

  try {
    if (body.action === "return") {
      if (!found) return NextResponse.json({ error: "not_found" }, { status: 404 });
      found.returnedAt = body.undo ? undefined : now;
      found.updatedAt = now;
      const saved = await saveBelongings(entries);
      if (!body.undo && opts.telegramOnReturn) {
        runAfterResponse("belongings return notify", () =>
          sendTelegram(`✅ คืนของฝากครบแล้ว · ${esc(found.customerName)}${found.catNames ? ` (${esc(found.catNames)})` : ""}`)
        );
      }
      return NextResponse.json({ entries: saved });
    }

    const from = day(body.from) || found?.from || "";
    if (!from) return NextResponse.json({ error: "bad_request" }, { status: 400 });
    const entry: BelongingsEntry = found || {
      id: randomUUID(),
      ids: [],
      customerName: "",
      from,
      photos: [],
      items: [],
      createdAt: now,
      updatedAt: now,
    };
    entry.ids = Array.from(new Set([...entry.ids, ...ids]));
    entry.customerName = String(body.customerName || entry.customerName || "").slice(0, 120);
    if (body.catNames !== undefined) entry.catNames = String(body.catNames).slice(0, 200);
    if (body.service) entry.service = String(body.service).slice(0, 20);
    entry.from = from;
    const to = day(body.to);
    if (to) entry.to = to;
    if (Array.isArray(body.items)) entry.items = body.items.map((s) => String(s).trim().slice(0, 60)).filter(Boolean).slice(0, 30);
    if (body.text !== undefined) entry.text = String(body.text).trim().slice(0, 1000);
    if (body.removePhoto) entry.photos = entry.photos.filter((p) => p !== body.removePhoto);

    let newPhoto = "";
    if (body.photo && body.photo.startsWith("data:image/")) {
      if (entry.photos.length >= 6) {
        return NextResponse.json({ error: "too_many_photos", message: "ใส่รูปได้สูงสุด 6 รูป" }, { status: 400 });
      }
      newPhoto = await uploadPrivateDataUrl(`belongings/${entry.id}-${Date.now()}`, body.photo);
      entry.photos.push(newPhoto);
      // ของใหม่ = ยังไม่คืน
      entry.returnedAt = undefined;
    }
    entry.updatedAt = now;
    if (!found) entries.push(entry);
    const saved = await saveBelongings(entries);

    if (newPhoto && opts.telegramOnSave) {
      const caption = [
        `🎒 ของฝาก · ${entry.customerName}${entry.catNames ? ` (${entry.catNames})` : ""}`,
        stayNoteWhen({ from: entry.from, to: entry.to, service: entry.service }),
        belongingsSummary(entry) !== "ดูในรูป" ? belongingsSummary(entry) : "",
        "คืนให้ครบตอนน้องกลับบ้านนะคะ",
      ]
        .filter(Boolean)
        .join("\n")
        .slice(0, 1000);
      runAfterResponse("belongings photo notify", () => sendTelegramPhotos([newPhoto], caption));
    }
    return NextResponse.json({ entries: saved });
  } catch (e) {
    return NextResponse.json({ error: "save_failed", message: String((e as Error).message) }, { status: 500 });
  }
}

function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
