import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/auth";
import { bangkokToday } from "@/lib/bangkok-date";
import { buildCareSheets } from "@/lib/care-sheet-server";
import { getSiteConfig } from "@/lib/config-store";
import { withTenant } from "@/lib/tenant-context";

export const dynamic = "force-dynamic";

/**
 * ใบเช็กลิสต์ดูแลน้องรายวัน (หลังร้าน › ตารางนัด › พิมพ์เช็กลิสต์ดูแล) — ยกจาก Catcha #328/#334
 * มีข้อมูลสุขภาพน้อง จึงต้องล็อกอินหลังร้าน อ่านเฉพาะร้านตัวเอง และร้านต้องเปิดเอง (automation.careSheet)
 *   GET ?date=YYYY-MM-DD → ทุกบ้านที่พักอยู่วันนั้น
 */
export async function GET(req: NextRequest) {
  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const q = req.nextUrl.searchParams.get("date") || "";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : bangkokToday();
  return withTenant(session.tenantId, async () => {
    const cfg = await getSiteConfig();
    if (cfg.automation?.careSheet !== true) return NextResponse.json({ error: "off", date, sheets: [] }, { status: 403 });
    const sheets = (await buildCareSheets(date)).map((x) => x.sheet);
    return NextResponse.json({ date, sheets });
  });
}
