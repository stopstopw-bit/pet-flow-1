import { NextRequest, NextResponse } from "next/server";
import { renameCatAfterUpdate } from "@/lib/cat-rename";
import {
  findCustomerByLine,
  updateCustomer,
  updateCat,
  addCat,
  normalizeSpecies, normalizeWeightKg,
} from "@/lib/customers-store";
import { sendTelegramLater, formatBookingTelegram } from "@/lib/telegram";
import { customerAskedFields, mergeCustomerFieldValues, type CustomerFieldValues } from "@/lib/customer-fields";
import { getSiteConfig } from "@/lib/config-store";
import { parseTaxInvoiceBody, type CustomerTaxInvoice } from "@/lib/tax-invoice";
import { emergencyOf, parseEmergencyContact, type EmergencyContact } from "@/lib/emergency-contact";
import { withResolvedTenant } from "@/lib/tenant-context";
import { requireCustomerSession, noCustomerSessionResponse } from "@/lib/customer-session";
import { stayInfoDone } from "@/lib/intake-rules";

/** ลูกค้าดึงข้อมูลตัวเอง (สำหรับหน้าแก้ไขโปรไฟล์ใน LINE) — ครบทุกฟิลด์ที่กรอกตอนสมัคร */
export async function GET(req: NextRequest) {
  return withResolvedTenant(req, () => handleGet(req));
}

async function handleGet(req: NextRequest) {
  const session = await requireCustomerSession(req);
  if (!session) {
    return noCustomerSessionResponse();
  }
  const c = await findCustomerByLine(session.lineUserId);
  if (!c) return NextResponse.json({ found: false });
  return NextResponse.json({
    found: true,
    customer: {
      id: c.id,
      name: c.name,
      phone: c.phone || "",
      email: c.email || "",
      birthday: c.birthday || "",
      referralSource: c.referralSource || "",
      address: c.address || "",
      addressMapUrl: c.addressMapUrl || "",
      postalCode: c.postalCode || "",
      idCardUrl: c.idCardUrl || "",
      consentAcceptedAt: c.consentAcceptedAt || "",
      taxInvoice: c.taxInvoice ?? null,
      // ลูกค้าเก่าที่เคยตอบไว้ในฟอร์มทำประวัติของน้อง — ดึงมาเติมให้ แก้แล้วบันทึกจะย้ายมาเก็บที่ตัวลูกค้า
      emergencyContact: emergencyOf(c) ?? null,
      nickname: c.nickname || "",
      extraFields: c.extraFields || {},
      marketingConsent: c.marketingConsent !== false,
      language: c.language || "th",
      cats: c.cats.map((x) => ({
        id: x.id,
        name: x.name,
        species: x.species || "",
        gender: x.gender || "",
        breed: x.breed || "",
        ageValue: x.ageValue ?? "",
        ageUnit: x.ageUnit || "year",
        weightKg: x.weightKg ?? "",
        neutered: x.neutered ?? null,
        vaccinated: x.vaccinated ?? null,
        seizureHistory: x.seizureHistory ?? "",
        allergy: x.allergy ?? "",
        birthday: x.birthday || "",
        medical: x.medical || "",
        note: x.staffNote || "",
        // หน้าแนบสมุดวัคซีน/ฟอร์มประวัติใช้บอกลูกค้าว่าส่งอะไรไปแล้วบ้าง (ไม่ส่งตัวรูปออกไป)
        vaccineCount: x.vaccinePhotos ? x.vaccinePhotos.split("\n").filter(Boolean).length : 0,
        hasPetInfo: Boolean(x.groomHealthInfo),
        hasStayInfo: stayInfoDone(x.stayInfo),
      })),
    },
  });
}

/** ลูกค้าแก้ไขข้อมูลตัวเอง — ผู้ปกครอง + น้อง (ยืนยันตัวจาก lineUserId ของ LIFF) */
export async function POST(req: NextRequest) {
  return withResolvedTenant(req, () => handlePost(req));
}

async function handlePost(req: NextRequest) {
  const session = await requireCustomerSession(req);
  if (!session) {
    return noCustomerSessionResponse();
  }
  const body = await req.json().catch(() => ({}));
  const c = await findCustomerByLine(session.lineUserId);
  if (!c) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const patch: {
    name?: string;
    phone?: string;
    email?: string;
    birthday?: string;
    referralSource?: string;
    address?: string;
    addressMapUrl?: string;
    postalCode?: string;
    marketingConsent?: boolean;
    taxInvoice?: CustomerTaxInvoice | null;
    emergencyContact?: EmergencyContact | null;
    nickname?: string;
    language?: "th" | "en";
    extraFields?: CustomerFieldValues | null;
  } = {};
  // ชื่อเล่น — ส่งว่าง = ล้าง (เก็บเป็น null) · หน้าเก่าที่ไม่ส่งมา = คงค่าเดิม
  if (typeof body.nickname === "string") patch.nickname = body.nickname.trim().slice(0, 60);
  // ช่องข้อมูลเพิ่มเติมของร้าน — ลูกค้าแก้ได้เฉพาะช่องที่ร้านให้ถามลูกค้า
  if (body.extraFields && typeof body.extraFields === "object") {
    patch.extraFields =
      mergeCustomerFieldValues(c.extraFields, body.extraFields, customerAskedFields(await getSiteConfig())) ?? null;
  }
  // หน้าเก่าที่ยังไม่มีช่องนี้จะไม่ส่งมา — คงค่าเดิมไว้ · ส่งมาแต่ลบเบอร์ออก = ล้าง
  if (body.emergencyContact !== undefined) patch.emergencyContact = parseEmergencyContact(body.emergencyContact) ?? null;
  // หน้าเก่าที่ยังไม่มีช่องนี้จะไม่ส่ง taxInvoice มา — คงค่าเดิมไว้
  const taxInvoice = parseTaxInvoiceBody(body.taxInvoice);
  if (taxInvoice.error) return NextResponse.json({ error: taxInvoice.error }, { status: 400 });
  if (taxInvoice.value !== undefined) patch.taxInvoice = taxInvoice.value;
  if (typeof body.name === "string" && body.name.trim()) patch.name = body.name.trim();
  if (typeof body.phone === "string") patch.phone = body.phone.trim() || undefined;
  if (typeof body.email === "string") patch.email = body.email.trim() || undefined;
  if (typeof body.birthday === "string") patch.birthday = body.birthday.trim() || undefined;
  if (typeof body.referralSource === "string")
    patch.referralSource = body.referralSource.trim() || undefined;
  if (typeof body.address === "string") patch.address = body.address.trim() || undefined;
  if (typeof body.addressMapUrl === "string")
    patch.addressMapUrl = body.addressMapUrl.trim() || undefined;
  if (typeof body.postalCode === "string")
    patch.postalCode = body.postalCode.trim() || undefined;
  if (typeof body.marketingConsent === "boolean")
    patch.marketingConsent = body.marketingConsent;
  // ลูกค้าสลับภาษาในแอป → การ์ด LINE ต่อจากนี้ใช้ภาษานั้น
  // ภาษาการ์ด LINE ร้านตั้งเองในหน้าลูกค้าเท่านั้น (เจ้าของสั่ง 2026-11-29) — ลูกค้าเปลี่ยนเองไม่ได้
  await updateCustomer(c.id, patch);

  // น้องที่เพิ่งสร้าง: id ชั่วคราว "new-…" → id จริง — หน้าโปรไฟล์ใช้อัปรูปที่เลือกไว้ก่อนกดบันทึก
  const created: { tempId: string; id: string }[] = [];
  if (Array.isArray(body.cats)) {
    for (const cat of body.cats) {
      if (typeof cat?.name !== "string" || !cat.name.trim()) continue;
      const shared = {
        name: cat.name.trim(),
        gender:
          cat.gender === "male" || cat.gender === "female" ? cat.gender : undefined,
        breed: cat.breed ? String(cat.breed).trim() : undefined,
        ageValue:
          cat.ageValue !== "" && cat.ageValue != null && !isNaN(Number(cat.ageValue))
            ? Number(cat.ageValue)
            : undefined,
        ageUnit: (cat.ageUnit === "month" ? "month" : "year") as "month" | "year",
        birthday: cat.birthday ? String(cat.birthday) : undefined,
        medical: cat.medical ? String(cat.medical).trim() : undefined,
        staffNote: cat.note ? String(cat.note).trim() : undefined,
        // ไม่ส่งมา = คงค่าเดิม
        species: normalizeSpecies(cat.species),
      };
      // id ที่ขึ้นต้นด้วย "new-" มาจากการกด "เพิ่มน้องแมว" ในหน้านี้ — ยังไม่มีตัวจริงในระบบ
      const weightKg = normalizeWeightKg(cat.weightKg);
      const neutered = typeof cat.neutered === "boolean" ? cat.neutered : undefined;
      const vaccinated = typeof cat.vaccinated === "boolean" ? cat.vaccinated : undefined;
      // หน้าเก่าที่ยังไม่มีช่องประวัติชัก/แพ้ จะไม่ส่งมา — คงค่าเดิมไว้
      const history = {
        ...("seizureHistory" in cat ? { seizureHistory: String(cat.seizureHistory || "") } : {}),
        ...("allergy" in cat ? { allergy: String(cat.allergy || "") } : {}),
      };
      if (!cat?.id || String(cat.id).startsWith("new-")) {
        const after = await addCat(c.id, { ...shared, ...history, weightKg, neutered, vaccinated });
        const id = after?.cats[after.cats.length - 1]?.id;
        if (id && cat?.id) created.push({ tempId: String(cat.id), id });
      } else {
        // หน้าเก่าที่ยังไม่มีช่องน้ำหนักจะไม่ส่ง weightKg มา — อย่าไปลบค่าที่ร้านกรอกไว้
        const oldName = c.cats.find((x) => x.id === String(cat.id))?.name;
        const after = await updateCat(c.id, String(cat.id), {
          ...shared,
          ...("weightKg" in cat ? { weightKg: weightKg ?? null } : {}),
          ...("neutered" in cat ? { neutered: neutered ?? null } : {}),
          ...("vaccinated" in cat ? { vaccinated: vaccinated ?? null } : {}),
          ...history,
        });
        // ลูกค้าเปลี่ยนชื่อน้องเอง → นัด/บิล/ประวัติเปลี่ยนตาม
        await renameCatAfterUpdate(after, String(cat.id), oldName);
      }
    }
  }

  // แค่สลับภาษาในแอป — ไม่ต้องแจ้งร้าน
  const onlyLanguage = Object.keys(patch).every((k) => k === "language") && !Array.isArray(body.cats);
  if (onlyLanguage) return NextResponse.json({ ok: true, created });

  sendTelegramLater(
    formatBookingTelegram("✏️ ลูกค้าแก้ไขข้อมูลตัวเอง", {
      ลูกค้า: patch.name || c.name,
      เบอร์: patch.phone ?? c.phone ?? "-",
    })
  );

  return NextResponse.json({ ok: true, created });
}
