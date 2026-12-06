import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/auth";
import { getSiteConfig } from "@/lib/config-store";
import { withTenant } from "@/lib/tenant-context";
import { getCustomer } from "@/lib/customers-store";
import { getBooking, type StoredBooking } from "@/lib/bookings-store";
import { pushLineMessage } from "@/lib/line";
import { customCardProblem, readCustomCards, type CustomCardVars } from "@/lib/custom-cards";
import { buildCustomCardMessage, customCardsOn, varsFromBookings } from "@/lib/custom-cards-server";

/**
 * POST /api/custom-cards/send — ส่งการ์ดที่ร้านสร้างเองหาลูกค้า 1 คน (หลังบ้านเท่านั้น)
 * body: { cardId, customerId?, bookingId?, ids?: string[], lineUserId?, preview?: true }
 * มีนัด = เติมชื่อน้อง/วันนัดจากนัดนั้น · ไม่มีนัด = ใช้ชื่อลูกค้า + น้องทุกตัว
 */
export async function POST(req: NextRequest) {
  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return withTenant(session.tenantId, () => handlePost(req));
}

async function handlePost(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const cfg = await getSiteConfig();
  if (!customCardsOn(cfg)) {
    return NextResponse.json({ error: "การ์ดที่สร้างเองถูกปิดอยู่ — เปิดที่ ปรับแต่งการ์ด LINE › การ์ดที่สร้างเอง" }, { status: 400 });
  }
  const card = readCustomCards(cfg.customCards).find((c) => c.id === String(body.cardId || ""));
  if (!card || !card.active) return NextResponse.json({ error: "ไม่พบการ์ดนี้ หรือการ์ดถูกปิดอยู่" }, { status: 404 });
  const problem = customCardProblem(card);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });

  let to = "";
  let vars: CustomCardVars = { shop: cfg.business.name };
  const ids: string[] = Array.isArray(body.ids) && body.ids.length ? body.ids.map(String) : body.bookingId ? [String(body.bookingId)] : [];
  if (ids.length) {
    const group = (await Promise.all(ids.slice(0, 20).map((id) => getBooking(id)))).filter(
      (b): b is StoredBooking => !!b
    );
    if (group.length) {
      vars = varsFromBookings(group, cfg.business.name);
      to = group[0].lineUserId || "";
    }
  }
  if (body.customerId) {
    const c = await getCustomer(String(body.customerId));
    if (c) {
      to = to || c.lineUserId || "";
      vars = {
        ...vars,
        customer: vars.customer || c.name,
        cat: vars.cat || c.cats.map((x) => x.name).join(", "),
      };
    }
  }
  to = to || String(body.lineUserId || "");
  if (!to) return NextResponse.json({ error: "ลูกค้ายังไม่ผูก LINE — ส่งการ์ดไม่ได้" }, { status: 400 });

  try {
    const message = await buildCustomCardMessage(card, vars);
    if (body.preview === true) return NextResponse.json({ ok: true, preview: [message] });
    await pushLineMessage(to, [message]);
    return NextResponse.json({ ok: true, sent: 1 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
