import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { getInvoice } from "@/lib/invoices-store";
import { getSiteConfig } from "@/lib/config-store";
import { applySlipCheck, slipAutoOn, verifySlipIfQr } from "@/lib/slip-auto";
import { pushLineMessage } from "@/lib/line";
import { rateLimit } from "@/lib/rate-limit";
import { uploadDataUrlToStorage } from "@/lib/supabase/storage";
import { withResolvedTenant } from "@/lib/tenant-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// ตรวจสลิปกับธนาคารใช้เวลาหลายวินาที
export const maxDuration = 60;

/**
 * หน้าจ่ายเงิน (/app/pay/[id]) → ลูกค้าแนบสลิป → ตรวจกับธนาคาร (EasySlip) → ยอดตรง = ลงบิล + ส่งการ์ดใบเสร็จทาง LINE
 * เปิดใช้เฉพาะร้านที่เปิด "บอทตรวจสลิป" + ใส่คีย์ EasySlip แล้ว (ค่าเริ่มต้นปิด)
 * ใครมีลิงก์หน้าจ่ายเงินก็แนบได้ (เหมือนดูบิล) — ลงบิลเฉพาะสลิปจริงที่เข้าบัญชีร้าน ไม่ซ้ำ และยอดตรงเท่านั้น
 * body: { id, image: dataURL } → { status: "paid" | "deposit" | "review" | "not_slip" }
 */
async function handlePost(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const id = String(body.id || "");
  const image = String(body.image || "");
  const inv = id ? await getInvoice(id) : null;
  if (!inv || inv.deletedAt) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (inv.status === "paid") return NextResponse.json({ status: "paid" });

  const config = await getSiteConfig();
  const apiKey = await slipAutoOn(config);
  if (!apiKey) return NextResponse.json({ error: "off" }, { status: 400 });

  // กันกดรัว/ยิงเล่นจนโควต้าตรวจสลิปหมด — บิลละ 6 ครั้ง / 10 นาที
  const rl = rateLimit(`slip:${inv.id}`, 6, 10 * 60 * 1000);
  if (!rl.ok) return NextResponse.json({ error: "rate_limited", retryAfter: rl.retryAfter }, { status: 429 });

  const m = image.match(/^data:(image\/[a-z+.-]+);base64,(.+)$/i);
  if (!m) return NextResponse.json({ error: "bad_image" }, { status: 400 });
  const buf = Buffer.from(m[2], "base64");
  if (buf.length > 4 * 1024 * 1024) return NextResponse.json({ error: "too_large" }, { status: 400 });

  const check = await verifySlipIfQr(config, new Uint8Array(buf).buffer, apiKey, m[1]);
  if (!check.ok && check.kind === "not_slip") return NextResponse.json({ status: "not_slip" });

  const result = await applySlipCheck({
    config,
    customerId: inv.customerId,
    who: inv.customerName,
    check,
    preferInvoiceId: inv.id,
    source: "pay_page",
    // รูปสลิปให้พนักงานดูใน Telegram — อัปเฉพาะตอนที่ต้องตรวจเอง
    slipImageUrl: async () => {
      const url = await uploadDataUrlToStorage(`slips/${inv.id}-${randomUUID().slice(0, 8)}`, image);
      return url.startsWith("http") ? url : undefined;
    },
  });
  if (result.status !== "review" && inv.lineUserId) {
    await pushLineMessage(inv.lineUserId, result.cards).catch(() => null);
  }
  return NextResponse.json({ status: result.status });
}

export function POST(req: NextRequest) {
  return withResolvedTenant(req, () => handlePost(req));
}
