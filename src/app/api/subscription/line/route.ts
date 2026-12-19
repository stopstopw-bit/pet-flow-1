import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/auth";
import {
  getBillingLine,
  newLinkCode,
  platformOaBasicId,
  platformOaLinks,
  unlinkBillingLine,
} from "@/lib/shop-bill-line";

export const dynamic = "force-dynamic";

/**
 * ผูก LINE เจ้าของร้านไว้รับบิลค่าบริการระบบ — ร้านค้างจ่ายต้องเข้าได้ (ใช้ session ตรง ไม่ผ่าน withTenant)
 * GET สถานะ · POST ขอรหัสผูกใหม่ · DELETE เลิกผูก
 */
async function session(req: NextRequest) {
  return verifySession(req.cookies.get(SESSION_COOKIE)?.value);
}

async function payload(tenantId: string) {
  const [line, basicId] = await Promise.all([getBillingLine(tenantId), platformOaBasicId()]);
  return { ...line, ready: !!basicId, ...platformOaLinks(basicId, line.code) };
}

export async function GET(req: NextRequest) {
  const s = await session(req);
  if (!s) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(await payload(s.tenantId));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "โหลดไม่สำเร็จ" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const s = await session(req);
  if (!s) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (s.role !== "owner") return NextResponse.json({ error: "เฉพาะเจ้าของร้าน" }, { status: 403 });
  try {
    await newLinkCode(s.tenantId);
    return NextResponse.json(await payload(s.tenantId));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "ไม่สำเร็จ" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const s = await session(req);
  if (!s) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (s.role !== "owner") return NextResponse.json({ error: "เฉพาะเจ้าของร้าน" }, { status: 403 });
  try {
    await unlinkBillingLine(s.tenantId);
    return NextResponse.json(await payload(s.tenantId));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "ไม่สำเร็จ" }, { status: 500 });
  }
}
