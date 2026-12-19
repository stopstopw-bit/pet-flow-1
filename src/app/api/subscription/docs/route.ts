import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/auth";
import { getShopBuyer, listShopDocs, platformDocUrl, saveShopBuyer } from "@/lib/platform-docs";

export const dynamic = "force-dynamic";

/** เอกสารค่าบริการของร้านตัวเอง + ข้อมูลออกเอกสาร (ร้านค้างจ่ายต้องเข้าได้ — ใช้ session ตรง) */
export async function GET(req: NextRequest) {
  const s = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!s) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const [buyer, docs] = await Promise.all([getShopBuyer(s.tenantId), listShopDocs(s.tenantId)]);
    return NextResponse.json({
      ...buyer,
      docs: docs.map((d) => ({ id: d.id, kind: d.kind, docNo: d.docNo, amount: d.amount, issuedAt: d.issuedAt, url: platformDocUrl(d.id) })),
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "โหลดไม่สำเร็จ" }, { status: 500 });
  }
}

/** บันทึกข้อมูลออกเอกสาร (ชื่อ/เลขผู้เสียภาษี/สาขา/ที่อยู่) — เจ้าของร้านเท่านั้น */
export async function PUT(req: NextRequest) {
  const s = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!s) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (s.role !== "owner") return NextResponse.json({ error: "เฉพาะเจ้าของร้าน" }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  try {
    return NextResponse.json({ buyer: await saveShopBuyer(s.tenantId, body), saved: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "บันทึกไม่สำเร็จ" }, { status: 400 });
  }
}
