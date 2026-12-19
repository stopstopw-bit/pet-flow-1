import { NextRequest, NextResponse } from "next/server";
import { getPlatformSessionFrom } from "@/lib/platform-auth";
import { listShopDocs, platformDocUrl } from "@/lib/platform-docs";
import { addShopFile, deleteShopFile, getShopFile, listShopFiles } from "@/lib/shop-registry";
import { uploadPrivateDataUrl } from "@/lib/supabase/storage";
import { withTenantEvenIfClosed } from "@/lib/tenant-context";

export const dynamic = "force-dynamic";

/** ไฟล์ไม่เกิน ~3MB (data URL base64) — Vercel รับ body ได้ราว 4.5MB */
const MAX_FILE = 4_200_000;

async function payload(tenantId: string) {
  const [docs, files] = await Promise.all([listShopDocs(tenantId, 100), listShopFiles(tenantId)]);
  return {
    docs: docs.map((d) => ({ id: d.id, kind: d.kind, docNo: d.docNo, amount: d.amount, issuedAt: d.issuedAt, url: platformDocUrl(d.id) })),
    files,
  };
}

/** เอกสารของร้านนี้ทั้งหมด: ที่ระบบออก (ใบเสนอราคา/ใบแจ้งหนี้/ใบเสร็จ) + ไฟล์ที่แนบเอง */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if (!(await getPlatformSessionFrom(req))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  return NextResponse.json(await payload(id));
}

/** แนบไฟล์ให้ร้านนี้ {title, file: data URL (รูป/PDF)} */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if (!(await getPlatformSessionFrom(req))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id: tenantId } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  const file = typeof body.file === "string" ? body.file : "";
  const m = /^data:(image\/[a-z0-9.+-]+|application\/pdf);base64,/i.exec(file);
  if (!m || file.length > MAX_FILE) {
    return NextResponse.json({ error: "แนบได้เฉพาะรูปหรือ PDF ไม่เกิน 3MB" }, { status: 400 });
  }
  const title = String(body.title || "").trim() || "เอกสาร";
  const fileId = crypto.randomUUID();
  try {
    const url = await withTenantEvenIfClosed(tenantId, () => uploadPrivateDataUrl(`platform-files/${fileId}`, file));
    if (url.startsWith("data:")) throw new Error("อัปโหลดไฟล์ไม่สำเร็จ");
    await addShopFile({ id: fileId, tenantId, title, fileUrl: url, mime: m[1].toLowerCase() });
    return NextResponse.json(await payload(tenantId));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "แนบไม่สำเร็จ" }, { status: 500 });
  }
}

/** ลบไฟล์ที่แนบ ?file=<id> */
export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if (!(await getPlatformSessionFrom(req))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id: tenantId } = await ctx.params;
  const fileId = req.nextUrl.searchParams.get("file") || "";
  const f = fileId ? await getShopFile(fileId) : null;
  if (!f || f.tenantId !== tenantId) return NextResponse.json({ error: "not_found" }, { status: 404 });
  await deleteShopFile(fileId);
  return NextResponse.json(await payload(tenantId));
}
