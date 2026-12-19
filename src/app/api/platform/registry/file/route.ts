import { NextRequest, NextResponse } from "next/server";
import { getPlatformSessionFrom } from "@/lib/platform-auth";
import { getShopFile } from "@/lib/shop-registry";
import { PRIVATE_FILE_ROUTE, signPrivateFile } from "@/lib/supabase/storage";

export const dynamic = "force-dynamic";

/** เปิดไฟล์ที่แนบไว้ในทะเบียนร้าน (bucket ส่วนตัว) — ลิงก์ชั่วคราว 5 นาที */
export async function GET(req: NextRequest) {
  if (!(await getPlatformSessionFrom(req))) return new NextResponse("Unauthorized", { status: 401 });
  const f = await getShopFile(req.nextUrl.searchParams.get("id") || "").catch(() => null);
  const prefix = `${PRIVATE_FILE_ROUTE}/`;
  if (!f || !f.fileUrl.startsWith(prefix)) return new NextResponse("Not found", { status: 404 });
  const signed = await signPrivateFile(f.fileUrl.slice(prefix.length));
  if (!signed) return new NextResponse("Not found", { status: 404 });
  return NextResponse.redirect(signed, { status: 302 });
}
