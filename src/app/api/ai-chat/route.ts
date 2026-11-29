import { NextRequest, NextResponse } from "next/server";
import { getSessionFrom } from "@/lib/auth";
import { getSiteConfig } from "@/lib/config-store";
import { withTenant } from "@/lib/tenant-context";
import { aiChatReady, generateAiChatReply, type AiChatConfig, type ChatTurn } from "@/lib/ai-chat";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** สถานะ: ใส่คีย์ ChatGPT แล้วหรือยัง (หน้าตั้งค่าโชว์คำเตือน) */
export async function GET(req: NextRequest) {
  const session = await getSessionFrom(req);
  if (!session) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ ready: aiChatReady() });
}

/**
 * ลองถาม AI จากหน้าตั้งค่า (ไม่ส่งหาลูกค้า ไม่บันทึกอะไร)
 * body: { text, history?: [{role:"customer"|"shop", text}], aiChat?: ค่าที่ยังไม่ได้กดบันทึก }
 */
export async function POST(req: NextRequest) {
  const session = await getSessionFrom(req);
  if (!session) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return withTenant(session.tenantId, () => handlePost(req));
}

async function handlePost(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const text = String(body.text || "").trim().slice(0, 1000);
  if (!text) return NextResponse.json({ error: "พิมพ์คำถามก่อน" }, { status: 400 });
  const config = await getSiteConfig();
  const draft = (body.aiChat || {}) as AiChatConfig;
  const history: ChatTurn[] = (Array.isArray(body.history) ? body.history : [])
    .slice(-10)
    .map((t: { role?: string; text?: string }) => ({
      role: t.role === "shop" ? "shop" : "customer",
      text: String(t.text || "").slice(0, 1000),
      at: Date.now(),
    }));
  try {
    const out = await generateAiChatReply({ ...config, aiChat: { ...config.aiChat, ...draft } }, null, history, text);
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
