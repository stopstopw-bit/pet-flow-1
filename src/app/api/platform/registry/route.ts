import { NextRequest, NextResponse } from "next/server";
import { getPlatformSessionFrom } from "@/lib/platform-auth";
import { listRegistry, saveRegistryNote } from "@/lib/shop-registry";

export const dynamic = "force-dynamic";

/** ทะเบียนร้าน: ข้อมูลออกเอกสาร/LINE รับบิล/ผู้ติดต่อ/บันทึก ของทุกร้าน */
export async function GET(req: NextRequest) {
  if (!(await getPlatformSessionFrom(req))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ entries: await listRegistry() });
}

/** บันทึกผู้ติดต่อ + บันทึกภายใน {tenantId, ownerContact, note} */
export async function PATCH(req: NextRequest) {
  if (!(await getPlatformSessionFrom(req))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const tenantId = String(body.tenantId || "");
  if (!tenantId) return NextResponse.json({ error: "missing_tenant" }, { status: 400 });
  try {
    await saveRegistryNote(tenantId, body);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "บันทึกไม่สำเร็จ" }, { status: 500 });
  }
}
