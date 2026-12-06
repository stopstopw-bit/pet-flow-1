import { NextRequest, NextResponse } from "next/server";
import { getSessionFrom } from "@/lib/auth";
import { withTenant } from "@/lib/tenant-context";
import { storeBroadcastImage } from "@/lib/broadcast-image-store";
import { getBroadcastAudience, type CustomerTier, type CustomerRecord } from "@/lib/customers-store";
import {
  customerActivityMap,
  matchesSegments,
  parseSegments,
  DEFAULT_REGULAR_MIN_VISITS,
} from "@/lib/customer-segments";
import { buildBroadcastButtons, parseBroadcastActions } from "@/lib/line-broadcast";
import { buildPromoFlex, multicastLineMessage } from "@/lib/line";
import { getLineCredentials, getAppUrlFromEnv, shopAppBase } from "@/lib/line-config";
import { TIER_LABELS } from "@/lib/customer-tier";
import { getSiteConfig } from "@/lib/config-store";
import { customCardProblem, readCustomCards, type CustomCard } from "@/lib/custom-cards";
import { buildCustomCardMessage, customCardsOn } from "@/lib/custom-cards-server";

async function resolveLineImageUrl(body: {
  imageData?: string;
  imageUrl?: string;
}): Promise<string | undefined> {
  if (body.imageData && body.imageData.startsWith("data:")) {
    const id = await storeBroadcastImage(body.imageData);
    const base = getAppUrlFromEnv() || "https://petflow.example.com";
    return `${base}/api/line/broadcast-image/${id}`;
  }
  if (body.imageUrl) {
    return String(body.imageUrl);
  }
  return undefined;
}

type AudienceQuery = {
  tier: CustomerTier | "all";
  breed?: string;
  inactiveDays: number;
  segments: ReturnType<typeof parseSegments>;
  regularMinVisits: number;
  /** เจาะจงรายคน (มาจากกลุ่มในหน้าสรุปข้อมูล) — ว่าง = ไม่จำกัด */
  customerIds: string[];
  /** คนที่แอดมินติ๊กออกจากรายชื่อก่อนส่ง — ใช้ตอนส่งจริงเท่านั้น */
  excludeIds: string[];
};

function readIds(v: unknown): string[] {
  const raw = Array.isArray(v) ? v : String(v || "").split(",");
  return raw.map((x) => String(x).trim()).filter(Boolean);
}

function readAudienceQuery(get: (k: string) => unknown): AudienceQuery {
  return {
    tier: (String(get("tier") || "all") as CustomerTier | "all"),
    breed: get("breed") ? String(get("breed")) : undefined,
    inactiveDays: Number(get("inactiveDays")) || 0,
    segments: parseSegments(get("segments")),
    regularMinVisits: Number(get("regularMinVisits")) || DEFAULT_REGULAR_MIN_VISITS,
    customerIds: readIds(get("customerIds")),
    excludeIds: readIds(get("excludeIds")),
  };
}

const daysSince = (d: string) =>
  Math.floor((Date.now() - new Date(`${d.slice(0, 10)}T00:00:00Z`).getTime()) / 86400000);

/** กลุ่มผู้รับ = ระดับ + พันธุ์ + กลุ่มที่ติ๊ก + หายไปนาน (ต้องตรงทุกข้อ) */
async function resolveAudience(q: AudienceQuery) {
  const all = await getBroadcastAudience(q.tier, { breed: q.breed });
  // รายชื่อเจาะจงกรองจากลูกค้าของร้านนี้เท่านั้น — id ร้านอื่นหลุดมาก็ไม่มีผล
  const only = q.customerIds.length ? new Set(q.customerIds) : null;
  const pick = (list: CustomerRecord[]) => (only ? list.filter((c) => only.has(c.id)) : list);
  const audience = {
    ...all,
    recipients: pick(all.recipients),
    skippedNoLine: pick(all.skippedNoLine),
    skippedNoConsent: pick(all.skippedNoConsent),
  };
  if (!q.segments.length && q.inactiveDays <= 0) return audience;
  const everyone = [
    ...audience.recipients,
    ...audience.skippedNoLine,
    ...audience.skippedNoConsent,
  ];
  const activity = await customerActivityMap(everyone);
  const keep = (c: CustomerRecord) => {
    const a = activity.get(c.id);
    if (!matchesSegments(c, a, q.segments, q.regularMinVisits)) return false;
    if (q.inactiveDays > 0) {
      // หายไปนาน = เคยมาจริงแล้ว และครั้งล่าสุดนานกว่าที่ตั้งไว้
      if (!a?.lastVisit || daysSince(a.lastVisit) < q.inactiveDays) return false;
    }
    return true;
  };
  return {
    ...audience,
    recipients: audience.recipients.filter(keep),
    skippedNoLine: audience.skippedNoLine.filter(keep),
    skippedNoConsent: audience.skippedNoConsent.filter(keep),
  };
}

/** ส่งโปรโมชั่น / ข้อความไปยังกลุ่มลูกค้าตามระดับ */
export async function POST(req: NextRequest) {
  const session = await getSessionFrom(req);
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return withTenant(session.tenantId, () => handlePost(req));
}

async function handlePost(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const query = readAudienceQuery((k) => body[k]);
  const title = String(body.title || "").trim();
  const message = String(body.body || "").trim();
  const discountLabel = body.discountLabel
    ? String(body.discountLabel)
    : undefined;
  const actions = parseBroadcastActions(body.actions);

  // ส่งการ์ดที่ร้านสร้างเอง (ปรับแต่งการ์ด LINE › การ์ดที่สร้างเอง) แทนการ์ดโปรแบบพิมพ์สด
  let customCard: CustomCard | undefined;
  if (body.customCardId) {
    const cfg = await getSiteConfig();
    customCard = customCardsOn(cfg)
      ? readCustomCards(cfg.customCards).find((c) => c.id === String(body.customCardId) && c.active)
      : undefined;
    if (!customCard) return NextResponse.json({ error: "ไม่พบการ์ดนี้ หรือการ์ดถูกปิดอยู่" }, { status: 404 });
    const problem = customCardProblem(customCard);
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  }

  if (!customCard && (!title || !message)) {
    return NextResponse.json(
      { error: "กรอกหัวข้อและข้อความ" },
      { status: 400 }
    );
  }

  const excluded = new Set(query.excludeIds);
  const customers = (await resolveAudience(query)).recipients.filter((c) => !excluded.has(c.id));
  const lineIds = customers
    .map((c) => c.lineUserId)
    .filter((id): id is string => Boolean(id));

  if (lineIds.length === 0 && !body.preview) {
    return NextResponse.json({
      ok: true,
      sent: 0,
      message: "ไม่มีลูกค้าในกลุ่มนี้ที่ผูก LINE",
    });
  }

  const creds = await getLineCredentials();
  const base = await shopAppBase();
  const promoUrl = `${base}/app/promos`;
  // พรีวิว = ใช้รูป data: ตรง ๆ ไม่อัปโหลด ไม่ส่งจริง
  const imageUrl = body.preview
    ? body.imageData || body.imageUrl || undefined
    : await resolveLineImageUrl(body);
  const shopConfig = await getSiteConfig();
  const buttons = buildBroadcastButtons(actions, creds?.liffId, shopConfig.business, base);

  try {
    // ส่งหลายคนพร้อมกัน = ข้อความเดียวกันทุกคน → {customer}/{pet} ใช้คำกลางๆ (คุณลูกค้า / น้องๆ)
    const flex = customCard
      ? await buildCustomCardMessage(customCard, { shop: shopConfig.business.name })
      : buildPromoFlex({
      title,
      body: message,
      imageUrl,
      promoUrl,
      discountLabel,
      buttons: buttons.length ? buttons : undefined,
      shopName: shopConfig.business.name,
    }, shopConfig.cards?.promo);
    if (body.preview) {
      return NextResponse.json({ ok: true, preview: [flex], count: lineIds.length });
    }
    const result = await multicastLineMessage(lineIds, [flex]);
    return NextResponse.json({
      ok: true,
      sent: result.sent,
      // ลูกค้าที่ยังไม่มีบัญชี LINE จริงผูกอยู่ (สร้างตอน LIFF ยังไม่ตั้งค่า) — ไม่ได้รับข้อความนี้
      skipped: result.skipped,
      tier: query.tier === "all" ? "ทุกระดับ" : TIER_LABELS[query.tier],
      maps: shopConfig.business.maps,
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  const session = await getSessionFrom(req);
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return withTenant(session.tenantId, () => handleGet(req));
}

async function handleGet(req: NextRequest) {
  const query = readAudienceQuery((k) => req.nextUrl.searchParams.get(k));
  const { recipients, skippedNoLine, skippedNoConsent } = await resolveAudience(query);

  return NextResponse.json({
    tier: query.tier,
    count: recipients.length,
    withLine: recipients.length,
    skippedNoLine: skippedNoLine.length,
    skippedNoConsent: skippedNoConsent.length,
    recipients: recipients.map((c) => ({
      id: c.id,
      name: c.name,
      lineDisplayName: c.lineDisplayName,
      cats: c.cats.map((cat) => cat.name).join(", ") || "—",
      tier: c.tier,
    })),
    skipped: skippedNoLine.slice(0, 20).map((c) => ({
      id: c.id,
      name: c.name,
      cats: c.cats.map((cat) => cat.name).join(", ") || "—",
      reason: "ยังไม่ผูก LINE",
    })),
  });
}
