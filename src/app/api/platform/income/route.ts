import { NextRequest, NextResponse } from "next/server";
import { getPlatformSessionFrom } from "@/lib/platform-auth";
import { getDirectoryDb } from "@/lib/supabase/server";
import { platformDocUrl } from "@/lib/platform-docs";

export const dynamic = "force-dynamic";

/**
 * รายรับค่าบริการระบบ — นับจากสลิปที่อนุมัติแล้ว (วันที่ = วันอนุมัติ เวลาไทย) ?year=2026
 * แนบเลขที่ใบเสร็จที่ออกให้ (ถ้ามี)
 */
export async function GET(req: NextRequest) {
  if (!(await getPlatformSessionFrom(req))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const sb = getDirectoryDb();
  if (!sb) return NextResponse.json({ error: "ยังไม่ได้เชื่อมฐานข้อมูล" }, { status: 500 });
  const year = Number(req.nextUrl.searchParams.get("year")) || new Date(Date.now() + 7 * 3600_000).getUTCFullYear();
  // ขอบปีตามเวลาไทย
  const from = new Date(Date.UTC(year, 0, 1) - 7 * 3600_000).toISOString();
  const to = new Date(Date.UTC(year + 1, 0, 1) - 7 * 3600_000).toISOString();
  const { data, error } = await sb
    .from("tenant_payments")
    .select("id, tenant_id, plan, branches, amount, decided_at")
    .eq("status", "approved")
    .gte("decided_at", from)
    .lt("decided_at", to)
    .order("decided_at", { ascending: true })
    .limit(5000);
  if (error) {
    if (/tenant_payments/i.test(error.message)) return NextResponse.json({ year, rows: [] });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  type P = { id: string; tenant_id: string; plan: string; branches: number | null; amount: number | string; decided_at: string };
  const pays = (data || []) as P[];
  const receipts = new Map<string, { id: string; doc_no: string }>();
  if (pays.length) {
    const { data: docs } = await sb
      .from("platform_docs")
      .select("id, doc_no, payment_id")
      .eq("kind", "receipt")
      .in("payment_id", pays.map((p) => p.id));
    for (const d of (docs || []) as { id: string; doc_no: string; payment_id: string }[]) receipts.set(d.payment_id, d);
  }
  return NextResponse.json({
    year,
    rows: pays.map((p) => {
      const r = receipts.get(p.id);
      return {
        id: p.id,
        tenantId: p.tenant_id,
        plan: p.plan === "year" ? "year" : "month",
        branches: Number(p.branches) >= 2 ? 2 : 1,
        amount: Number(p.amount) || 0,
        paidAt: p.decided_at,
        receiptNo: r?.doc_no || "",
        receiptUrl: r ? platformDocUrl(r.id) : "",
      };
    }),
  });
}
