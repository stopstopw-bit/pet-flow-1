import { NextRequest, NextResponse } from "next/server";
import { getSessionFrom } from "@/lib/auth";
import { withTenant } from "@/lib/tenant-context";
import { getSecrets, saveEasySlipSecret } from "@/lib/secrets-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * คีย์ EasySlip ของร้าน (บอทตรวจสลิปใน LINE) — เก็บใน secrets ของร้าน ไม่โชว์คีย์กลับ
 * GET → { configured } · POST { apiKey } → บันทึก (ว่าง = ลบ)
 */
export async function GET(req: NextRequest) {
  const session = await getSessionFrom(req);
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return withTenant(session.tenantId, async () => {
    const s = await getSecrets();
    return NextResponse.json({ configured: Boolean(s.easyslip?.apiKey) });
  });
}

export async function POST(req: NextRequest) {
  const session = await getSessionFrom(req);
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const apiKey = String(body.apiKey || "").slice(0, 500);
  return withTenant(session.tenantId, async () => {
    await saveEasySlipSecret(apiKey);
    return NextResponse.json({ ok: true, configured: Boolean(apiKey.trim()) });
  });
}
