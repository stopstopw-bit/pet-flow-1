import { NextRequest, NextResponse } from "next/server";
import { getPlatformDoc, platformDocData } from "@/lib/platform-docs";

export const dynamic = "force-dynamic";

/** เอกสารค่าบริการระบบ (ใบเสนอราคา/ใบแจ้งหนี้/ใบเสร็จ) — เปิดจากลิงก์ใน LINE ไม่ต้องล็อกอิน (id สุ่มยาว เดาไม่ได้) */
export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id") || "";
  const doc = await getPlatformDoc(id).catch(() => null);
  if (!doc) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const data = await platformDocData(doc);
  return NextResponse.json({ kind: doc.kind, data }, { headers: { "Cache-Control": "no-store" } });
}
