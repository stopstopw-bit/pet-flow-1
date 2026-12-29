import type { CardStyleConfig, SiteConfig } from "./config-types";
import type { GroomFormOption } from "./groom-form";
import { resolveStayForm } from "./stay-form";

/**
 * การ์ด "อัปเดตการให้ยากำจัดเห็บหมัด" — ร้านส่งจากหน้าข้อมูลลูกค้า (ถามข้อมูลก่อนรับน้อง)
 * ลูกค้าเลือกวิธี (หยด/ทาน/ฉีด) + วันที่ให้ยาล่าสุด + แนบรูปหลักฐาน (กล่องยา/ใบเสร็จ/สมุดหมอ)
 * คำตอบเขียนทับข้อ fleaMethod / fleaLast ในข้อมูลก่อนเข้าพักของน้อง (stayInfo) — สรุปในหลังบ้านเห็นค่าล่าสุดทันที
 * ลูกค้าเปิดหน้าเดียวกันเองได้จากหน้าแก้ไขข้อมูลของฉัน (ไม่ต้องรอร้านส่ง)
 * ตัวเลือก/คำถามใช้ชุดเดียวกับฟอร์มก่อนเข้าพักของร้าน (หลังบ้าน › การ์ด › ฟอร์มก่อนเข้าพัก) — ร้านแก้ที่เดียว
 * (Back Home ขอ 2026-11-26)
 */

/** ร้านขอรูปหลักฐานไหม — ตั้งที่ ตั้งค่า › เปิด/ปิดฟีเจอร์ ใต้สวิตช์การ์ดนี้ · ไม่ตั้ง = แนบได้ ไม่บังคับ */
export type FleaProofMode = "off" | "optional" | "required";

export const FLEA_PROOF_OPTIONS: { key: FleaProofMode; label: string }[] = [
  { key: "optional", label: "แนบได้ ไม่บังคับ" },
  { key: "required", label: "บังคับแนบรูป" },
  { key: "off", label: "ไม่ขอรูป" },
];

export function fleaProofMode(cfg: Pick<SiteConfig, "intakeRules"> | null | undefined): FleaProofMode {
  const v = cfg?.intakeRules?.fleaProof;
  return v === "off" || v === "required" ? v : "optional";
}

/** source ของ stayInfo ที่สร้างจากการ์ดนี้อย่างเดียว (ยังไม่เคยกรอกฟอร์มก่อนเข้าพัก) — ไม่นับว่ากรอกฟอร์มแล้ว */
export const FLEA_UPDATE_SOURCE = "flea-update";

export const MAX_FLEA_PHOTOS = 3;
/** เก็บรูปหลักฐานย้อนหลังได้กี่รูปต่อน้อง (ใหม่สุดอยู่ท้าย) */
export const MAX_FLEA_STORED = 9;

export const FLEA_CARD_DEFAULTS = {
  header: "💧 อัปเดตการให้ยากำจัดเห็บหมัด",
  body: "รบกวนอัปเดตการให้ยากำจัดเห็บหมัดของ{pet} ล่าสุดหน่อยนะคะ เลือกว่าเป็นยาหยด ยาทาน หรือยาฉีด ใส่วันที่ให้ยา และแนบรูปกล่องยา/ใบเสร็จ/สมุดหมอได้เลยค่ะ 🙏",
  button: "💧 อัปเดตยากำจัดเห็บหมัด",
} as const;

export function fleaCardText(style: CardStyleConfig | undefined, key: keyof typeof FLEA_CARD_DEFAULTS): string {
  return style?.texts?.[key]?.trim() || FLEA_CARD_DEFAULTS[key];
}

/** คำถาม + ตัวเลือก ตามฟอร์มก่อนเข้าพัก (หมา) ของร้าน — ตัด "ไม่ได้ทำ" ออก เพราะการ์ดนี้ใช้แจ้งตอนให้ยาแล้ว */
export function fleaQuestions(cfg: Pick<SiteConfig, "stayForm"> | null | undefined): {
  methodLabel: string;
  methods: GroomFormOption[];
  dateLabel: string;
} {
  const fs = resolveStayForm(cfg?.stayForm, "dog");
  const m = fs.find((f) => f.key === "fleaMethod");
  const d = fs.find((f) => f.key === "fleaLast");
  const methods = (m?.options || []).filter((o) => o.key !== "none");
  return {
    methodLabel: m?.label || "กำจัดเห็บหมัดแบบไหนคะ",
    methods: methods.length
      ? methods
      : [
          { key: "drop", label: "💧 หยด" },
          { key: "oral", label: "💊 ทานยา" },
          { key: "injection", label: "💉 ฉีดยา" },
        ],
    dateLabel: d?.label || "ให้ยาเห็บหมัดครั้งล่าสุดเมื่อไหร่คะ",
  };
}

/** ข้อมูลเห็บหมัดล่าสุดของน้อง (อ่านจาก stayInfo) */
export type FleaInfo = {
  method?: string;
  last?: string;
  /** YYYY-MM-DD ที่ลูกค้าเลือกในการ์ดนี้ */
  date?: string;
  photos: string[];
  updatedAt?: string;
};

export function parseFleaInfo(stayInfo?: string | null): FleaInfo {
  if (!stayInfo) return { photos: [] };
  try {
    const o = JSON.parse(stayInfo) as Record<string, unknown>;
    const s = (v: unknown) => (typeof v === "string" && v ? v : undefined);
    return {
      method: s(o.fleaMethod),
      last: s(o.fleaLast),
      date: s(o.fleaDate),
      photos: Array.isArray(o.fleaPhotos) ? o.fleaPhotos.filter((x): x is string => typeof x === "string") : [],
      updatedAt: s(o.fleaUpdatedAt),
    };
  } catch {
    return { photos: [] };
  }
}

/** รวมการ์ดยาเห็บหมัดเป็นขั้นหนึ่งในการ์ดขอข้อมูล (ปุ่มเดียวไล่ทีละหน้า) ไหม — ตั้งค่า › เปิด/ปิดฟีเจอร์ · ไม่ตั้ง = แยกแบบเดิม */
export function fleaInFlow(cfg: Pick<SiteConfig, "intakeRules"> | null | undefined): boolean {
  return cfg?.intakeRules?.fleaInFlow === true;
}

export const FLEA_FRESH_DAYS_DEFAULT = 30;

/** แจ้งมาแล้วภายในกี่วันไม่ขอซ้ำ (0 = ขอทุกครั้ง) */
export function fleaFreshDays(cfg: Pick<SiteConfig, "intakeRules"> | null | undefined): number {
  const v = cfg?.intakeRules?.fleaFreshDays;
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : FLEA_FRESH_DAYS_DEFAULT;
}

/** น้องตัวนี้แจ้งยาเห็บหมัดมาแล้วภายในช่วงที่ร้านตั้ง (ไม่ต้องขอซ้ำ) */
export function fleaIsFresh(stayInfo: string | null | undefined, days: number, now = Date.now()): boolean {
  if (days <= 0) return false;
  const info = parseFleaInfo(stayInfo);
  if (!info.method || !info.updatedAt) return false;
  const t = Date.parse(info.updatedAt);
  return Number.isFinite(t) && now - t < days * 86400_000;
}
