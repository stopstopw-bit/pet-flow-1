import { NextRequest, NextResponse } from "next/server";
import { getPlatformSessionFrom } from "@/lib/platform-auth";
import { sendShopBillNow } from "@/lib/shop-bill-line";

export const dynamic = "force-dynamic";

/** ผู้ดูแลระบบกดส่งบิลค่าบริการให้ร้านทาง LINE ทันที {tenantId} */
export async function POST(req: NextRequest) {
  if (!(await getPlatformSessionFrom(req))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const tenantId = String(body.tenantId || "");
  if (!tenantId) return NextResponse.json({ error: "missing_tenant" }, { status: 400 });
  try {
    await sendShopBillNow(tenantId);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "ส่งไม่สำเร็จ" }, { status: 400 });
  }
}
