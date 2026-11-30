import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/auth";
import { withTenant } from "@/lib/tenant-context";
import { loadStayNotes, saveStayNote } from "@/lib/stay-notes";

export const dynamic = "force-dynamic";

/**
 * โน้ตบ้านต่อรอบเข้าพัก (หลังร้านเท่านั้น อ่าน/เขียนเฉพาะร้านของตัวเอง)
 * GET ?house=<กุญแจบ้าน> → โน้ตทุกรอบของบ้านนี้
 * POST { house, ids, from, to?, service?, text } → บันทึก/ลบ (text ว่าง) โน้ตของรอบนี้
 */
export async function GET(req: NextRequest) {
  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const house = req.nextUrl.searchParams.get("house") || "";
  if (!house) return NextResponse.json({ entries: [] });
  return withTenant(session.tenantId, async () => NextResponse.json({ entries: await loadStayNotes(house) }));
}

export async function POST(req: NextRequest) {
  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as {
    house?: string;
    ids?: unknown;
    from?: string;
    to?: string;
    service?: string;
    text?: string;
  };
  const ids = Array.isArray(body.ids) ? body.ids.map(String).filter(Boolean) : [];
  const from = String(body.from || "").slice(0, 10);
  const house = String(body.house || "");
  if (!house || !ids.length || !/^\d{4}-\d{2}-\d{2}$/.test(from)) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  return withTenant(session.tenantId, async () => {
    try {
      const entries = await saveStayNote(house, {
        ids,
        from,
        to: body.to ? String(body.to).slice(0, 10) : undefined,
        service: body.service ? String(body.service) : undefined,
        text: String(body.text || ""),
      });
      return NextResponse.json({ entries });
    } catch (e) {
      return NextResponse.json({ error: "save_failed", message: String((e as Error).message) }, { status: 500 });
    }
  });
}
