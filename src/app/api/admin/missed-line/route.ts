import { NextRequest, NextResponse } from "next/server";
import { listMissedLine, removeMissedLine, resendMissedLine } from "@/lib/missed-line";

export const dynamic = "force-dynamic";

/**
 * การ์ด LINE อัตโนมัติที่ส่งไม่ถึง (หลังบ้านเท่านั้น — middleware บังคับล็อกอิน)
 * GET → รายการ (เรียงตามวันนัดใกล้สุดก่อน)
 * POST { action: "resend", id } → ส่งอีกครั้ง · { action: "done", id } → ก๊อปส่งเองแล้ว เอาออกจากรายการ
 */
export async function GET() {
  const list = await listMissedLine();
  list.sort((a, b) => (a.date || a.at).localeCompare(b.date || b.at));
  return NextResponse.json({ entries: list });
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { action?: string; id?: string };
  const id = String(body.id || "");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  try {
    if (body.action === "resend") {
      await resendMissedLine(id);
      return NextResponse.json({ ok: true });
    }
    if (body.action === "done") {
      await removeMissedLine(id);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "bad action" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
