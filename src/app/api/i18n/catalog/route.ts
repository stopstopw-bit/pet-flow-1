import { NextRequest, NextResponse } from "next/server";
import { getSessionFrom } from "@/lib/auth";
import { withTenant } from "@/lib/tenant-context";
import { listCatalogEn, saveCatalogEn } from "@/lib/catalog-en";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** หลังบ้าน: GET → { entries } ชื่อโปร/คอร์ส/แพ็กเกจ ไทย + อังกฤษ ให้ร้านกรอก/แก้ (ยกจาก Catcha #252) */
export async function GET(req: NextRequest) {
  const session = await getSessionFrom(req);
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return withTenant(session.tenantId, async () => NextResponse.json({ entries: await listCatalogEn() }));
}

/** POST { edits: [{ th, en }] } — en ว่าง = ลูกค้า English เห็นชื่อไทย */
export async function POST(req: NextRequest) {
  const session = await getSessionFrom(req);
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const edits = Array.isArray(body.edits) ? body.edits.slice(0, 500) : [];
  return withTenant(session.tenantId, async () => {
    await saveCatalogEn(edits);
    return NextResponse.json({ ok: true, entries: await listCatalogEn() });
  });
}
