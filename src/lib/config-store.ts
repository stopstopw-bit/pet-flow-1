import { FOLLOW_UP_DEFAULT, getDefaultSiteConfig } from "./defaults/site-config";
import type { SiteConfig } from "./config-types";
import { getSupabase } from "./supabase/server";
import { isBootstrapTenant, isEnvOwnerTenant, requireTenantId } from "./tenant-context";
import { featureDefaultsOnFor } from "./features";
import { keepLongPrestayTexts, shortenPrestayTexts } from "./messages";
import { uploadDataUrlToStorage } from "./supabase/storage";
import { createHash } from "crypto";
import { applyBrandCardDefaults, stripBrandCardDefaults } from "./card-brand";
import { latestShopIntakeAnswers } from "./shop-intake-store";
import { petKindFromIntake, speciesOfBreed, type PetKind } from "./pet-kind";
import { withDogShopDefaults } from "./defaults/pet-format";
import { forgetInRequest, memoInRequest } from "./request-memo";
import { tenantBranchLimit } from "./tenant-billing";

/**
 * ร้านที่ยังไม่ได้ตั้ง business.petKind แต่เคยตอบแบบสอบถามเปิดร้านว่าเป็นร้านหมา (เช่น ร้านที่ตอบก่อนมีค่านี้)
 * — เอาคำตอบนั้นมาใช้เลย ไม่ต้องให้ใครไปกดตั้งซ้ำ · จำไว้ต่อร้านต่อเครื่อง จะได้ไม่ค้นทุกคำขอ
 * ตั้งเองในหน้าตั้งค่าแล้ว = ใช้ค่าที่ตั้งเสมอ
 */
/**
 * ทางสำรองเมื่อหาคำตอบแบบสอบถามของร้านไม่เจอ: รายชื่อสายพันธุ์ที่ร้านบันทึกไว้เป็นของหมาล้วน (เช่น ["ปอม"])
 * = ร้านหมา · มีทั้งสองแบบ = รับทั้งหมาและแมว · ไม่มีพันธุ์หมาเลย = ไม่เดา (คงเป็นร้านแมวตามเดิม)
 */
function petKindFromBreeds(breeds: unknown): PetKind | null {
  if (!Array.isArray(breeds)) return null;
  const kinds = new Set(breeds.map((b) => speciesOfBreed(String(b))).filter(Boolean));
  if (!kinds.has("dog")) return null;
  return kinds.has("cat") ? "both" : "dog";
}

const intakePetKind = new Map<string, Promise<PetKind | null>>();
function petKindFromShopIntake(tenant: string): Promise<PetKind | null> {
  let p = intakePetKind.get(tenant);
  if (!p) {
    p = latestShopIntakeAnswers(tenant)
      .then((ans) => petKindFromIntake((ans as { a?: Record<string, unknown> } | null)?.a?.pets))
      .catch(() => null);
    intakePetKind.set(tenant, p);
  }
  return p;
}

/**
 * ย้ายรูปที่ฝังเป็น base64 (data:image/...) ในค่าตั้งค่าออกไป Storage แล้วแทนด้วย URL
 * site_config ถูกอ่านทุกคำขอ — ถ้ามีรูปยัด base64 อยู่ ทุกคำขอโหลดรูปซ้ำหลาย MB
 * จนโควตา egress ของ Supabase หมดแล้วโปรเจกต์ถูกจำกัดทั้งก้อน (ทุกหน้าว่างเหมือนข้อมูลหาย)
 * ตั้งชื่อไฟล์จาก hash ของรูป → บันทึกซ้ำโดยไม่เปลี่ยนรูปไม่อัปใหม่ · อัปไม่ได้ก็คง data URL ไว้
 */
async function offloadDataUrls<T>(value: T, path: string): Promise<T> {
  if (typeof value === "string") {
    if (!value.startsWith("data:image")) return value;
    const hash = createHash("sha1").update(value).digest("hex").slice(0, 12);
    return (await uploadDataUrlToStorage(`${path}/${hash}`, value)) as unknown as T;
  }
  if (Array.isArray(value)) {
    return (await Promise.all(value.map((v) => offloadDataUrls(v, path)))) as unknown as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = await offloadDataUrls(v, path);
    }
    return out as T;
  }
  return value;
}

function hasDataUrl(value: unknown): boolean {
  if (typeof value === "string") return value.startsWith("data:image");
  if (Array.isArray(value)) return value.some(hasDataUrl);
  if (value && typeof value === "object") return Object.values(value).some(hasDataUrl);
  return false;
}

/** ซ่อมค่าเก่าที่มี base64 ค้าง — ครั้งเดียวต่อร้านต่อ instance */
const repairing = new Set<string>();

/**
 * แถวเดียวต่อร้าน — id เดิมเคยตายตัวเป็น "main" (ร้านเดียว) ตอนนี้ต้องผูกกับ
 * tenant_id แทน ไม่งั้นทุกร้านจะเขียนทับ config ของกันและกัน
 */
function configId() {
  return requireTenantId();
}

let memConfig: SiteConfig | null = null;

function mergeConfig(base: SiteConfig, patch: Partial<SiteConfig>): SiteConfig {
  const next = JSON.parse(JSON.stringify(base)) as SiteConfig;
  for (const key of Object.keys(patch) as (keyof SiteConfig)[]) {
    const val = patch[key];
    if (val === undefined) continue;
    if (
      typeof val === "object" &&
      val !== null &&
      !Array.isArray(val) &&
      key !== "rooms" &&
      key !== "groomSlots" &&
      key !== "pointsRewards"
    ) {
      (next as Record<string, unknown>)[key] = {
        ...(next as Record<string, unknown>)[key] as object,
        ...val,
      };
    } else {
      (next as Record<string, unknown>)[key] = val;
    }
  }
  return next;
}

/** ค่าตัวอย่างเดิมที่เคยถูกใส่ให้ทุกร้านตอนสร้าง — ไม่ใช่ข้อมูลจริงของร้านไหน */
const OLD_PLACEHOLDERS = new Set([
  "@petflow",
  "02-123-4567",
  "petflow",
  "https://line.me/R/ti/p/@petflow",
  "https://www.google.com/maps",
  "https://www.instagram.com/",
  "https://www.tiktok.com/",
  "https://www.facebook.com/",
  "กรุงเทพฯ",
  "Bangkok",
]);

/**
 * ร้านที่สร้างก่อนแก้ ได้ค่าของร้าน bootstrap/ค่าตัวอย่างติดมาใน config ที่บันทึกไว้
 * (LINE @petflow, เบอร์, บัญชีธนาคารจาก env) — ตัดทิ้งตอนอ่าน ให้เห็นเป็นช่องว่างแทน
 */
function dropCopiedShopValues(stored: Partial<SiteConfig>, envOwner: boolean): Partial<SiteConfig> {
  const out = { ...stored };
  const clean = (v: unknown) => (typeof v === "string" && OLD_PLACEHOLDERS.has(v.trim()) ? "" : v);
  if (stored.business) {
    const b = { ...stored.business } as Record<string, unknown>;
    for (const k of ["lineOa", "maps", "facebook", "reviewUrl"]) b[k] = clean(b[k]);
    if (Array.isArray(b.phones)) b.phones = (b.phones as string[]).filter((p) => !OLD_PLACEHOLDERS.has(p));
    if (b.location && typeof b.location === "object") {
      const loc = b.location as { th?: string; en?: string };
      b.location = { th: clean(loc.th) as string, en: clean(loc.en) as string };
    }
    if (b.social && typeof b.social === "object") {
      b.social = Object.fromEntries(
        Object.entries(b.social as Record<string, unknown>).map(([k, v]) => [k, clean(v)])
      );
    }
    out.business = b as SiteConfig["business"];
  }
  const envAccount = process.env.BANK_ACCOUNT_NUMBER?.trim();
  if (
    stored.payment &&
    !envOwner &&
    (stored.payment.accountNumber === "XXX-X-XXXXX-X" ||
      (envAccount && stored.payment.accountNumber === envAccount))
  ) {
    out.payment = { bankName: "", accountNumber: "", accountName: "", promptpayId: undefined };
  }
  return out;
}

/**
 * ข้อความตั้งต้นของระบบเคยเขียนชื่อ "PetFlow" ตรง ๆ (ข้อความตามลูกค้า, การ์ด LINE, ชื่อโปรแกรมอาบน้ำ ฯลฯ)
 * และหลายร้านบันทึกข้อความเหล่านั้นไว้แล้ว — ตอนอ่านเปลี่ยนเป็นชื่อร้านนั้นให้หมด
 * ลูกค้าต้องเห็นชื่อร้านที่ตัวเองใช้บริการ ไม่ใช่ชื่อระบบ · ข้ามลิงก์/รูป (มี petflow อยู่ใน URL ได้)
 */
function withShopNameInTexts(config: SiteConfig): SiteConfig {
  const raw = config.business?.name?.trim();
  const name = raw && !/petflow/i.test(raw) ? raw : "";
  // ตัวแปรชื่อน้องเดิมชื่อ {cat} — ร้านหมาเห็นแล้วงง เปลี่ยนเป็น {pet} ในข้อความที่บันทึกไว้ (ตัวแทนค่ายังรับทั้งสองแบบ)
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") {
      if (/^(https?:|data:|\/)/.test(v.trim())) return v;
      const out = v.replaceAll("{cat}", "{pet}");
      return name ? out.replace(/PetFlow/g, name) : out;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, walk(x)]));
    }
    return v;
  };
  return walk(config) as SiteConfig;
}

/**
 * ข้อความทักลูกค้าที่หายไปแบบตั้งต้นรุ่นเก่า ("...มาไม่ได้นาน {days} วันแล้ว มีโปรพิเศษรออยู่ที่แอปนะคะ")
 * ร้านที่ยังใช้ข้อความนั้นอยู่ (ไม่ได้แก้เอง) เปลี่ยนเป็นข้อความใหม่ที่ไม่บอกจำนวนวัน
 * คงน้ำเสียงครับ และบรรทัดที่เติมต่อท้าย (เช่น ส่วนลดจากแบบสอบถามเปิดร้าน) ไว้ตามเดิม
 */
const OLD_FOLLOW_UP =
  /^สวัสดี(ค่ะ|ครับ) \{name\} จาก [^\n]*\nคิดถึงน้อง\{(?:pets|cats)\} นะ(?:คะ|ครับ) มาไม่ได้นาน \{days\} วันแล้ว มีโปรพิเศษรออยู่ที่แอปนะ(?:คะ|ครับ) 💛/;

export function softenFollowUpMessage(text: string | undefined): string | undefined {
  if (!text) return text;
  const m = text.match(OLD_FOLLOW_UP);
  if (!m) return text;
  const fresh = m[1] === "ครับ" ? FOLLOW_UP_DEFAULT.replace("สวัสดีค่ะ", "สวัสดีครับ").replace("นะคะ", "นะครับ") : FOLLOW_UP_DEFAULT;
  return fresh + text.slice(m[0].length);
}

/** การ์ด LINE ที่ยังไม่ได้ตั้งสีเอง ใช้สีร้าน — ทุกที่ที่อ่าน config (ส่งการ์ด/หน้าหลังบ้าน) เห็นเหมือนกัน */
export async function getSiteConfig(): Promise<SiteConfig> {
  // อ่าน DB ครั้งเดียวต่อ request (เดิม route เดียวอ่านซ้ำ 5-8 รอบ) — ส่งสำเนาให้ผู้เรียกแต่ละคน
  // กันใครแก้ object ที่ได้ไปแล้วไปเปลี่ยนค่าของคนอื่นใน request เดียวกัน
  const cfg = await memoInRequest(siteConfigMemoKey, () => cachedSiteConfig());
  const out = structuredClone(cfg);
  // ฟีเจอร์ใหม่ที่เปิดเป็นค่าเริ่มต้น ยกเว้นร้าน bootstrap — คำนวณตอนอ่าน ไม่เขียนลงข้อมูลร้าน
  out.featureDefaultsOn = featureDefaultsOnFor(isBootstrapTenant());
  // หลายสาขา = ฟังก์ชันจ่ายเพิ่ม · เติมจำนวนสาขาที่แพ็กเกจใช้ได้ ให้ shopBranches() ทั้งฝั่งหน้าเว็บและ server ตัดตามนี้
  return withBranchLimit(out);
}

async function withBranchLimit(config: SiteConfig): Promise<SiteConfig> {
  const tenant = requireTenantId();
  config.branchLimit = await memoInRequest(
    () => `branch_limit:${tenant}`,
    () => tenantBranchLimit(tenant)
  );
  return config;
}

function siteConfigMemoKey() {
  return `site_config:${requireTenantId()}`;
}

/**
 * จำตั้งค่าร้านข้าม request ไว้สั้น ๆ ในเครื่องเดียวกัน — เดิมทุกคำขออ่าน site_config ใหม่ (~50-60ms ต่อครั้ง)
 * บันทึกตั้งค่าแล้วล้างทันทีในเครื่องนี้ · เครื่องอื่น (ถ้ามี) เห็นค่าใหม่ภายใน CONFIG_TTL_MS
 * อ่านเพื่อแก้แล้วบันทึกกลับ (getRawSiteConfig) ไม่ผ่าน cache นี้ — ไม่มีทางเขียนทับด้วยค่าเก่า
 */
const CONFIG_TTL_MS = 30_000;
const configCache = new Map<string, { at: number; cfg: Promise<SiteConfig> }>();

function cachedSiteConfig(): Promise<SiteConfig> {
  const tenant = requireTenantId();
  const hit = configCache.get(tenant);
  if (hit && Date.now() - hit.at < CONFIG_TTL_MS) return hit.cfg.then((c) => structuredClone(c));
  const cfg = getRawSiteConfig().then(applyBrandCardDefaults);
  configCache.set(tenant, { at: Date.now(), cfg });
  cfg.catch(() => {
    if (configCache.get(tenant)?.cfg === cfg) configCache.delete(tenant);
  });
  return cfg.then((c) => structuredClone(c));
}

function forgetSiteConfig() {
  configCache.delete(requireTenantId());
  forgetInRequest(siteConfigMemoKey);
}

/** config ตามที่บันทึกจริง (ยังไม่เติมสีการ์ดจากสีร้าน) — ใช้ตอนแก้แล้วบันทึกกลับ */
async function getRawSiteConfig(): Promise<SiteConfig> {
  const defaults = getDefaultSiteConfig();
  // บัญชีธนาคาร/พร้อมเพย์ใน env (BANK_*, PROMPTPAY_ID) เป็นของร้าน bootstrap —
  // ร้านอื่นที่ยังไม่ตั้งเองต้องเห็นช่องว่าง ไม่ใช่เลขบัญชีร้านอื่นบนการ์ดโอนเงิน
  // ร้าน PetFlow (/s/petflow) เป็นเจ้าของค่าใน env เหมือนร้าน bootstrap (ดู isEnvOwnerTenant)
  const envOwner = await isEnvOwnerTenant();
  if (!envOwner) {
    defaults.payment = { ...defaults.payment, bankName: "", accountNumber: "", accountName: "", promptpayId: undefined };
  }
  const sb = getSupabase();

  if (sb) {
    const { data } = await sb
      .from("site_config")
      .select("data, updated_at")
      .eq("id", configId())
      .maybeSingle();

    if (data?.data) {
      const stored = data.data as Partial<SiteConfig>;
      const tenant = requireTenantId();
      if (!repairing.has(tenant) && hasDataUrl(stored)) {
        repairing.add(tenant);
        void (async () => {
          const slim = await offloadDataUrls(stored, `config/${tenant}`);
          if (!hasDataUrl(slim)) {
            await sb.from("site_config").update({ data: slim }).eq("id", configId());
          }
        })().catch(() => {});
      }
      if (stored.crm?.followUpMessage) {
        stored.crm = { ...stored.crm, followUpMessage: softenFollowUpMessage(stored.crm.followUpMessage)! };
      }
      const merged = mergeConfig(defaults, {
        ...dropCopiedShopValues(stored, envOwner),
        updatedAt: data.updated_at || defaults.updatedAt,
      });
      // ข้อความการ์ด LINE ฉบับสั้น (2026-12-06) — Back Home (ร้าน bootstrap) คงข้อความเดิม
      if (isBootstrapTenant()) keepLongPrestayTexts(merged, stored, merged.business?.name || "เรา");
      else shortenPrestayTexts(merged, merged.business?.name || "เรา");
      if (!stored.business?.petKind) {
        const kind = (await petKindFromShopIntake(tenant)) || petKindFromBreeds(stored.options?.catBreeds);
        if (kind) merged.business = { ...merged.business, petKind: kind };
      }
      return withDogShopDefaults(withShopNameInTexts(merged));
    }
  }

  if (memConfig) return withDogShopDefaults(withShopNameInTexts(memConfig));
  return defaults;
}

export async function replaceSiteConfig(config: SiteConfig) {
  forgetSiteConfig();
  const next: SiteConfig = {
    ...(await offloadDataUrls(stripBrandCardDefaults(config), `config/${requireTenantId()}`)),
    updatedAt: new Date().toISOString(),
    version: (config.version || 0) + 1,
  };
  delete next.branchLimit;
  delete next.featureDefaultsOn;
  const sb = getSupabase();
  if (sb) {
    await sb.from("site_config").upsert({
      id: configId(),
      tenant_id: requireTenantId(),
      data: next,
      updated_at: next.updatedAt,
    });
  } else {
    memConfig = next;
  }
  forgetSiteConfig();
  return withBranchLimit(applyBrandCardDefaults(next));
}

export async function updateSiteConfig(patch: Partial<SiteConfig>) {
  forgetSiteConfig();
  const current = await getRawSiteConfig();
  const next = stripBrandCardDefaults(
    mergeConfig(current, await offloadDataUrls(patch, `config/${requireTenantId()}`))
  );
  next.updatedAt = new Date().toISOString();
  next.version = (current.version || 0) + 1;
  delete next.branchLimit;
  delete next.featureDefaultsOn;

  const sb = getSupabase();
  if (sb) {
    await sb.from("site_config").upsert({
      id: configId(),
      tenant_id: requireTenantId(),
      data: next,
      updated_at: next.updatedAt,
    });
  } else {
    memConfig = next;
  }

  forgetSiteConfig();
  return withBranchLimit(applyBrandCardDefaults(next));
}

export function getRoomFromConfig(config: SiteConfig, id: string) {
  return config.rooms.find((r) => r.id === id);
}
