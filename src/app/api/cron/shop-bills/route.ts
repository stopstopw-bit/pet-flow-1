import { NextRequest, NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/cron-auth";
import { runShopBillReminders } from "@/lib/shop-bill-line";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Cron 09:00 น. ไทย (02:00 UTC) — ส่งบิลค่าบริการระบบให้ร้านทาง LINE ก่อนครบกำหนด 7/3/1 วัน วันครบกำหนด และหลังเลยกำหนด 3 วัน */
export async function GET(req: NextRequest) {
  const denied = verifyCronSecret(req);
  if (denied) return denied;
  try {
    const results = await runShopBillReminders();
    return NextResponse.json({ ok: true, results });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
