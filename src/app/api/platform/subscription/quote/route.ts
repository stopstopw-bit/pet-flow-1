import { NextRequest, NextResponse } from "next/server";
import { getPlatformSessionFrom } from "@/lib/platform-auth";
import { sendQuote } from "@/lib/shop-bill-line";

export const dynamic = "force-dynamic";

/** ออกใบเสนอราคาค่าบริการให้ร้าน {tenantId, plan, branches?} แล้วส่ง LINE (ถ้าร้านผูกไว้) — คืนลิงก์เอกสาร */
export async function POST(req: NextRequest) {
  if (!(await getPlatformSessionFrom(req))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const tenantId = String(body.tenantId || "");
  if (!tenantId) return NextResponse.json({ error: "missing_tenant" }, { status: 400 });
  try {
    const r = await sendQuote(tenantId, body.plan === "year" ? "year" : "month", body.branches ? Number(body.branches) : undefined);
    return NextResponse.json({ ok: true, url: r.url, docNo: r.doc.docNo, sent: r.sent });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "ไม่สำเร็จ" }, { status: 400 });
  }
}
