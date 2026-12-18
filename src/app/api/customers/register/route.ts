import { cleanPetName } from "@/lib/pet-name";
import { NextRequest, NextResponse } from "next/server";
import {
  registerCustomerFromLine,
  findCustomerByReferralCode,
  setReferredBy,
  recalculateCustomerTier,
  updateCustomer,
} from "@/lib/customers-store";
import { parseCatInput } from "@/lib/cat-input";
import { sendTelegramLater, formatBookingTelegram } from "@/lib/telegram";
import { parseTaxInvoiceBody } from "@/lib/tax-invoice";
import { withResolvedTenant } from "@/lib/tenant-context";
import { withServerTiming } from "@/lib/server-timing";
import { requireCustomerSession } from "@/lib/customer-session";
import { getSiteConfig } from "@/lib/config-store";
import { customerAskedFields, customerFieldLines, mergeCustomerFieldValues } from "@/lib/customer-fields";
import { isFeatureOn } from "@/lib/features";
import { referralReward } from "@/lib/referral";
import { issueCoupon, listCustomerCoupons } from "@/lib/coupons-store";
import { pushLineMessage } from "@/lib/line";
import { buildReferralRewardCard } from "@/lib/notice-cards";
import { setCatStayInfo } from "@/lib/customers-store";
import { REGISTER_HISTORY_SOURCE, registerHistoryFields, sanitizeIntakeInfo, stayInfoDone } from "@/lib/intake-rules";
import { formKindOf, speciesName } from "@/lib/pet-kind";
import { runAfterResponse } from "@/lib/after-response";
import { emergencyOf, emergencyText, parseEmergencyContact } from "@/lib/emergency-contact";
import { groomInfoSummary } from "@/lib/groom-info";

/** คูปองชวนเพื่อน — ออกให้ทั้งคู่ทันทีที่สมัครด้วยโค้ด (เจ้าของร้านเลือกแบบนี้ 2026-10-23)
 * มูลค่า/อายุคูปองตั้งได้ในตั้งค่า › เปิด/ปิดฟีเจอร์ (ดู referralReward) */
const REFERRAL_TAG = "เพื่อนแนะนำ";

/** ลูกค้ากรอกฟอร์มลงทะเบียน (ผู้ปกครอง + น้องแมว + ยินยอมรับข่าวสาร) */
export async function POST(req: NextRequest) {
  const startedAt = performance.now();
  return withServerTiming(await withResolvedTenant(req, () => handlePost(req)), startedAt, "register");
}

async function handlePost(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  // สมัคร/แก้ข้อมูลได้เฉพาะบัญชี LINE ของตัวเอง (คุกกี้ที่ตรวจกับ LINE แล้ว) — ห้ามเชื่อ body.lineUserId
  // ไม่งั้นใครรู้ LINE ID ของคนอื่นก็เขียนทับชื่อ/เบอร์/ที่อยู่ของเขาได้
  const lineUserId = (await requireCustomerSession(req))?.lineUserId || "";
  const name = String(body.name || "").trim();
  const phone = String(body.phone || "").trim();
  const email = String(body.email || "").trim();
  const birthday = String(body.birthday || "").trim();
  const referralSource = String(body.referralSource || "").trim();
  const address = String(body.address || "").trim();
  const addressMapUrl = String(body.addressMapUrl || "").trim();
  const postalCode = String(body.postalCode || "").trim();
  const marketingConsent = body.marketingConsent !== false;
  // ขอใบกำกับภาษี/บิลเต็มรูป — ไม่ติ๊ก = ไม่ส่งมา; ติ๊กแล้วต้องกรอกครบ
  const taxInvoice = parseTaxInvoiceBody(body.taxInvoice);
  if (taxInvoice.error) {
    return NextResponse.json({ error: taxInvoice.error }, { status: 400 });
  }
  // ภาษาการ์ด LINE ร้านตั้งเองในหน้าลูกค้าเท่านั้น (เจ้าของสั่ง 2026-11-29) — ไม่รับจากฟอร์มสมัคร
  const cats = Array.isArray(body.cats)
    ? body.cats.map(parseCatInput)
    : [];

  if (!lineUserId) {
    return NextResponse.json(
      { error: "กรุณาเปิดหน้านี้จาก LINE ของร้านอีกครั้ง" },
      { status: 401 }
    );
  }
  // โค้ดเพื่อนแนะนำ (มาจากลิงก์ หรือลูกค้าพิมพ์เอง) — กรอกผิดบอกก่อนบันทึก จะได้แก้ได้
  // ร้านปิด "ชวนเพื่อนรับคูปอง" ในตั้งค่า — ไม่สนโค้ด (ไม่ผูกคนชวน ไม่แจกคูปอง)
  const siteCfg = await getSiteConfig();
  const reward = referralReward(siteCfg);
  const refCode = isFeatureOn(siteCfg, "referral")
    ? String(body.referralCode || "").trim().toUpperCase()
    : "";
  const referrer = refCode ? await findCustomerByReferralCode(refCode) : undefined;
  if (refCode && !referrer) {
    return NextResponse.json(
      { error: `ไม่พบโค้ดเพื่อนแนะนำ "${refCode}" — เช็คตัวสะกดอีกครั้ง หรือเอาติ๊กออกถ้าไม่มีโค้ดนะคะ` },
      { status: 400 }
    );
  }
  if (!name || !phone || cats.filter((c: { name: string }) => c.name.trim()).length === 0) {
    return NextResponse.json(
      { error: "กรอกชื่อ เบอร์โทร และชื่อน้องอย่างน้อย 1 ตัว" },
      { status: 400 }
    );
  }

  let customer;
  try {
    customer = await registerCustomerFromLine({
      lineUserId,
      name,
      phone,
      email: email || undefined,
      birthday: birthday || undefined,
      referralSource: referralSource || undefined,
      address: address || undefined,
      addressMapUrl: addressMapUrl || undefined,
      postalCode: postalCode || undefined,
      taxInvoice: taxInvoice.value || undefined,
      emergencyContact: parseEmergencyContact(body.emergencyContact),
      nickname: typeof body.nickname === "string" ? body.nickname.trim().slice(0, 60) : undefined,
      marketingConsent,
      cats,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("register failed:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }

  if (!customer) {
    return NextResponse.json({ error: "ลงทะเบียนไม่สำเร็จ" }, { status: 500 });
  }

  // ข้อมูลเพิ่มเติมที่ร้านตั้งช่องให้ถามตอนสมัคร (เช่น เลขไอดีกล้องวงจรปิด)
  const askedFields = customerAskedFields(siteCfg);
  if (askedFields.length && body.extraFields) {
    const extraFields = mergeCustomerFieldValues(customer.extraFields, body.extraFields, askedFields);
    if (extraFields !== customer.extraFields) {
      customer = (await updateCustomer(customer.id, { extraFields: extraFields ?? null })) ?? customer;
    }
  }

  // ── ประวัติเจ้าของ + น้อง ที่ร้านให้ถามตอนสมัคร — เก็บเป็นข้อมูลก่อนเข้าพักของน้องแต่ละตัว
  // (ฟอร์มก่อนเข้าพัก/ทำประวัติดึงคำตอบนี้มาให้ ลูกค้าไม่ต้องกรอกซ้ำ) จับคู่น้องด้วยชื่อ ตัวล่าสุดก่อน
  const rawCats: Record<string, unknown>[] = Array.isArray(body.cats) ? body.cats : [];
  const usedCats = new Set<string>();
  const historySaves: Promise<unknown>[] = [];
  /** คำตอบประวัติที่ลูกค้ากรอกตอนสมัคร (ต่อชื่อน้อง) — ส่งเข้าเทเลแกรมด้วย */
  const historyTelegram: Record<string, string> = {};
  for (const raw of rawCats) {
    const history = raw?.history;
    const catName = cleanPetName(String(raw?.name || ""));
    if (!history || typeof history !== "object" || !catName) continue;
    const match = [...customer.cats].reverse().find((c) => !usedCats.has(c.id) && cleanPetName(c.name) === catName);
    if (!match) continue;
    usedCats.add(match.id);
    const h = registerHistoryFields(formKindOf(match.species, siteCfg), siteCfg);
    if (!h) continue;
    let prev: Record<string, unknown> = {};
    try {
      prev = match.stayInfo ? JSON.parse(match.stayInfo) : {};
    } catch {
      prev = {};
    }
    // ข้อที่เว้นว่างไว้ไม่ทับคำตอบเดิม (เช่น ลูกค้ากรอกฟอร์มก่อนเข้าพักไปแล้ว แล้วกลับมาแก้ข้อมูลที่หน้าสมัคร)
    const answers = Object.fromEntries(
      Object.entries(sanitizeIntakeInfo([...h.owner, ...h.pet], history)).filter(
        ([k, v]) => (k === "submittedAt" ? !stayInfoDone(match.stayInfo) : !(Array.isArray(v) ? v.length === 0 : v === "") || !(k in prev))
      )
    );
    for (const [q, a] of Object.entries(groomInfoSummary(answers, [...h.owner, ...h.pet]))) {
      if (a !== "-") historyTelegram[`${match.name} · ${q}`] = a;
    }
    // ยังไม่เคยกรอกฟอร์มก่อนเข้าพัก = ติดป้ายไว้ ระบบจะยังส่งฟอร์มไปถามหมวดการดูแล (คำตอบนี้เติมให้แล้ว)
    const source = stayInfoDone(match.stayInfo) ? {} : { source: REGISTER_HISTORY_SOURCE };
    // น้องแต่ละตัวเขียนแถวของตัวเอง — บันทึกพร้อมกันได้ ไม่ต้องรอทีละตัว
    historySaves.push(
      setCatStayInfo(customer.id, match.id, JSON.stringify({ ...prev, ...answers, ...source })).catch((e) =>
        console.error("register history save failed:", e)
      )
    );
  }
  await Promise.all(historySaves);

  // ระดับลูกค้า (นับครั้งที่มา/ยอดสะสมจากทั้งร้าน) — ไม่ต้องให้ลูกค้ารอ คิดหลังตอบกลับ
  const customerId = customer.id;
  runAfterResponse("register tier recalc", () => recalculateCustomerTier(customerId));

  // ── แจ้งเตือนลูกค้าสมัครใหม่ ──
  try {
    const catNames =
      customer.cats
        .filter((c) => c.name)
        .map((c) => (c.species ? `${c.name} (${speciesName(siteCfg, c.species) || c.species})` : c.name))
        .join(", ") || "-";
    sendTelegramLater(
      formatBookingTelegram("🆕 ลูกค้าสมัครสมาชิกใหม่", {
        ชื่อ: customer.name,
        เบอร์: customer.phone || "-",
        น้อง: catNames,
        ช่องทาง: referralSource || "-",
        ...(emergencyOf(customer) ? { เบอร์ฉุกเฉิน: emergencyText(emergencyOf(customer)) } : {}),
        ...customerFieldLines(askedFields, customer.extraFields),
        ...petDetailsTelegram(customer.cats),
        ...historyTelegram,
      })
    );
  } catch (e) {
    console.error("new customer notify failed:", e);
  }

  // ── ชวนเพื่อน: ผูกคนชวน + ออกคูปองให้ทั้งคู่ทันที ──
  // ใช้โค้ดได้ครั้งเดียวต่อบัญชี (referredBy) และห้ามใช้โค้ดตัวเอง
  let referredOk = false;
  if (referrer && referrer.id !== customer.id && !customer.referredBy) {
    try {
      await setReferredBy(customer.id, referrer.id);
      referredOk = true;
      const mine = await listCustomerCoupons(customer.id);
      if (!mine.some((c) => c.reason.includes(REFERRAL_TAG))) {
        await issueCoupon({
          customerId: customer.id,
          amount: reward.amount,
          reason: `🎁 สมัครด้วยโค้ด${REFERRAL_TAG}`,
          expiresInDays: reward.expiresInDays,
        });
        await issueCoupon({
          customerId: referrer.id,
          amount: reward.amount,
          reason: `🎉 ${REFERRAL_TAG}: ${customer.name} สมัครด้วยโค้ดของคุณ`,
          expiresInDays: reward.expiresInDays,
        });
        const referrerLine = referrer.lineUserId;
        if (referrerLine) {
          runAfterResponse("referral push", async () =>
            pushLineMessage(referrerLine, [
              await buildReferralRewardCard("signup", reward, await getSiteConfig()),
            ])
          );
        }
      }
      sendTelegramLater(
        formatBookingTelegram(`🎁 สมัครด้วยโค้ดเพื่อนแนะนำ (คูปอง ${reward.amount}฿ x2)`, {
          คนชวน: referrer.name,
          คนถูกชวน: customer.name,
          โค้ด: refCode,
        })
      );
    } catch (e) {
      console.error("referral link failed:", e);
    }
  }

  return NextResponse.json({
    ok: true,
    referredOk,
    customer: {
      id: customer.id,
      name: customer.name,
      phone: customer.phone,
      cats: customer.cats.map((cat) => {
        const rest = { ...cat };
        delete rest.staffPrivateNote;
        return rest;
      }),
      tier: customer.tier,
    },
  });
}

/** ข้อมูลน้องที่ถามตอนสมัคร (น้ำหนัก ทำหมัน วัคซีน ชัก แพ้ โรคประจำตัว) — ส่งเข้าเทเลแกรมแจ้งสมัครใหม่ ข้อที่ไม่ได้กรอกไม่ใส่ */
function petDetailsTelegram(
  cats: { name: string; weightKg?: number; neutered?: boolean; vaccinated?: boolean; seizureHistory?: string; allergy?: string; medical?: string }[]
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of cats) {
    if (!c.name) continue;
    const parts = [
      c.weightKg ? `น้ำหนัก ${c.weightKg} กก.` : "",
      c.neutered === true ? "ทำหมันแล้ว" : c.neutered === false ? "ยังไม่ทำหมัน" : "",
      c.vaccinated === true ? "วัคซีนครบ" : c.vaccinated === false ? "วัคซีนยังไม่ครบ" : "",
      c.seizureHistory?.trim() ? `ประวัติชัก: ${c.seizureHistory.trim()}` : "",
      c.allergy?.trim() ? `แพ้: ${c.allergy.trim()}` : "",
      c.medical?.trim() ? `โรคประจำตัว: ${c.medical.trim()}` : "",
    ].filter(Boolean);
    if (parts.length) out[`${c.name} · ข้อมูลน้อง`] = parts.join(" · ");
  }
  return out;
}
