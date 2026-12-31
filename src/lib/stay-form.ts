import { CONTAGIOUS_FIELD, customFormFields, type GroomField, type GroomFormConfig } from "./groom-form";
import type { PetKind } from "./pet-kind";

/**
 * โครงคำถามฟอร์ม "ข้อมูลน้องก่อนเข้าพัก" — คนละชุดกับฟอร์มก่อนอาบน้ำ (เน้นการกิน การดูแล นิสัยตอนอยู่ห้อง)
 * ใช้ชนิดคำถามเดียวกับ groom-form (หน้าฟอร์มลูกค้าตัวเดียวกันแสดงได้ทั้งสองชุด)
 * key ห้ามเปลี่ยน (ข้อมูลเก่าอ้างอิงอยู่) · "medical" ข้ามให้ถ้าลูกค้าตอบไว้แล้วตอนสมัครสมาชิก
 */
/**
 * "ติดสัดไหม" (ยกจาก Catcha 2026-12-31) — ถามเฉพาะน้องที่ตอบไว้ชัดว่ายังไม่ทำหมัน
 * ปิดไว้เป็นค่าเริ่มต้น: ร้านเปิดเองที่ หลังบ้าน › การ์ด › ฟอร์มก่อนเข้าพัก (แก้คำถาม/ตัวเลือกได้)
 */
export const HEAT_FIELD: GroomField = {
  key: "heat",
  type: "single",
  label: "น้องยังไม่ได้ทำหมัน ช่วงนี้มีอาการติดสัดไหมคะ",
  required: true,
  enabled: false,
  adminNote: "ถามเฉพาะน้องที่ลูกค้าตอบไว้ว่ายังไม่ทำหมัน",
  options: [
    { key: "no", label: "✅ ไม่มีอาการ" },
    { key: "yes", label: "💕 มีอาการติดสัดอยู่" },
    { key: "unsure", label: "❓ ไม่แน่ใจ" },
  ],
};

/** ข้อที่ไม่ถามน้องตัวนี้ — "ติดสัดไหม" ถามเฉพาะตัวที่ตอบว่ายังไม่ทำหมัน (ทำหมันแล้ว / ยังไม่ตอบ = ไม่ถาม) */
export function stayFieldHidden(key: string, cat: { neutered?: boolean | null } | null | undefined): boolean {
  return key === "heat" && cat?.neutered !== false;
}

export const STAY_FORM_DEFAULTS: GroomField[] = [
  {
    key: "food",
    type: "text",
    label: "ปกติน้องกินอาหารอะไรคะ (ยี่ห้อ / เม็ด / เปียก) — รบกวนเตรียมอาหารมาเองนะคะ",
    placeholder: "เช่น Royal Canin เม็ด + อาหารเปียกมื้อเย็น",
    required: true,
    enabled: true,
    options: [],
  },
  {
    key: "meals",
    type: "text",
    label: "กินวันละกี่มื้อ มื้อละประมาณเท่าไหร่คะ",
    placeholder: "เช่น 2 มื้อ เช้า-เย็น มื้อละ 1/4 ถ้วย",
    required: true,
    enabled: true,
    options: [],
  },
  {
    key: "snacks",
    canSkip: true,
    type: "text",
    label: "ขนมที่ให้ได้ / ห้ามให้ (ถ้ามี)",
    placeholder: "เช่น ให้ขนมได้วันละ 1 ชิ้น",
    required: false,
    enabled: true,
    options: [],
  },
  {
    key: "likes",
    canSkip: true,
    type: "text",
    label: "น้องชอบอะไรคะ (ของเล่น / ให้อุ้ม / ที่นอนแบบไหน)",
    placeholder: "เช่น ชอบเล่นลูกบอล ชอบนอนในที่มืดๆ",
    required: false,
    enabled: true,
    options: [],
  },
  {
    key: "dislikes",
    canSkip: true,
    type: "text",
    label: "น้องไม่ชอบหรือกลัวอะไรคะ",
    placeholder: "เช่น ไม่ชอบให้จับท้อง กลัวเสียงดัง",
    required: false,
    enabled: true,
    options: [],
  },
  {
    key: "withOthers",
    type: "single",
    label: "อยู่กับน้องตัวอื่นได้ไหมคะ",
    required: true,
    // ปิดไว้เป็นค่าเริ่มต้น (เจ้าของระบบ 2026-10-25) — ร้านเปิดกลับได้ในหลังบ้าน › การ์ด › ฟอร์มก่อนเข้าพัก
    enabled: false,
    options: [
      { key: "ok", label: "🤝 เข้ากับตัวอื่นได้" },
      { key: "alone", label: "🏠 ชอบอยู่ตัวเดียว" },
      { key: "unknown", label: "❓ ไม่แน่ใจ" },
    ],
  },
  {
    key: "litter",
    canSkip: true,
    type: "text",
    label: "ทรายที่ใช้ / การขับถ่ายที่ควรรู้",
    placeholder: "เช่น ทรายเต้าหู้ ขับถ่ายปกติ",
    required: false,
    enabled: false,
    options: [],
  },
  { ...HEAT_FIELD },
  {
    key: "medical",
    canSkip: true,
    type: "textarea",
    label: "โรคประจำตัว / ยาที่ต้องกิน (ถ้าไม่มีเว้นว่างได้)",
    placeholder: "เช่น กินยาโรคไต เช้า-เย็น หลังอาหาร",
    required: false,
    enabled: true,
    options: [],
  },
  { ...CONTAGIOUS_FIELD },
  {
    key: "note",
    canSkip: true,
    type: "textarea",
    label: "อยากให้ดูแลอะไรเป็นพิเศษไหมคะ",
    placeholder: "เช่น ขอรูปอัปเดตทุกเย็น ช่วยแปรงขนให้หน่อย",
    required: false,
    enabled: true,
    options: [],
  },
];

/**
 * เข้าพัก + อาบก่อนกลับ = ฟอร์มเดียว: คำถามอาบน้ำที่ซ้ำกับฟอร์มเข้าพักไม่ถามซ้ำ
 * key ฝั่งอาบน้ำ → key ฝั่งเข้าพักที่ใช้คำตอบแทน (key ที่ชื่อตรงกันสองฟอร์มก็ถามครั้งเดียวเช่นกัน)
 */
export const BATH_SHARED_WITH_STAY: Record<string, string> = {
  note: "note",
};

/**
 * ฟอร์มรวมแบบสั้น (ยกจาก Catcha #306/#308) — เปิดรายร้านที่ automation.shortCombinedForm (ไม่มีค่า = ปิด เหมือนเดิม)
 * - "สุขภาพ" (อาบน้ำ) ไม่ถาม: ใช้คำตอบ "โรคประจำตัว / ยา" ของฝั่งเข้าพัก (หรือที่ตอบไว้ตอนสมัคร) แทน
 * - "แพ้อะไรไหม" (อาบน้ำ) ไม่ถาม ถ้าตอบประวัติการแพ้ไว้แล้วตอนสมัครสมาชิก
 * - "เคยเป่าขนแบบไหน" ข้ามให้ ถ้าตอบว่าอาบครั้งแรก
 * ฟอร์มอาบน้ำอย่างเดียว / เข้าพักอย่างเดียว ไม่เปลี่ยน
 */
function isNoneText(v: unknown): boolean {
  const s = String(v ?? "").trim().toLowerCase();
  return !s || ["-", "ไม่มี", "ไม่เคย", "no", "none", "ไม่", "ปกติ", "ไม่มีค่ะ", "ไม่มีครับ"].includes(s);
}

/** ข้อส่วนอาบน้ำที่ฟอร์มรวมแบบสั้นไม่ถาม (key ฝั่งอาบน้ำ ไม่มี prefix) */
export function shortCombinedSkips(opts: { knownAllergy?: boolean } = {}): string[] {
  return ["health", ...(opts.knownAllergy ? ["allergy"] : [])];
}

/** ข้อที่ซ่อนตามคำตอบข้ออื่น — อาบครั้งแรก ไม่ต้องถามว่าเคยเป่าขนแบบไหน */
export function combinedBathHidden(key: string, bathAnswers: Record<string, unknown>): boolean {
  return key === "dryMethod" && bathAnswers.bathedBefore === "no";
}

/** เติมข้อที่ฟอร์มรวมแบบสั้นไม่ได้ถาม จากคำตอบฝั่งเข้าพัก / ข้อมูลตอนสมัคร (ก่อน sanitize) */
export function shortCombinedFill(
  bath: Record<string, unknown>,
  stayInfo: Record<string, unknown>,
  cat: { medical?: string; allergy?: string } = {}
): { bath: Record<string, unknown>; healthOther?: string } {
  const out: Record<string, unknown> = { ...bath };
  let healthOther: string | undefined;
  const medical = String(stayInfo.medical ?? "").trim() || String(cat.medical ?? "").trim();
  if (isNoneText(medical)) out.health = ["healthy"];
  else {
    out.health = ["other"];
    healthOther = medical.slice(0, 300);
  }
  if (!String(out.allergy ?? "").trim() && cat.allergy?.trim()) out.allergy = cat.allergy.trim();
  if (combinedBathHidden("dryMethod", bath)) delete out.dryMethod;
  return { bath: out, healthOther };
}

const text = (key: string, label: string, placeholder: string, required = false): GroomField => ({
  key,
  type: "text",
  label,
  placeholder,
  required,
  enabled: true,
  options: [],
});

const WITH_OTHERS = STAY_FORM_DEFAULTS.find((d) => d.key === "withOthers")!;

/**
 * ฟอร์มทำประวัติน้องหมาก่อนเข้าพัก — ชุดของตัวเอง เรียงตามแบบฟอร์มที่ร้านใช้จริง (เจ้าของ → สุนัข → การดูแล)
 * ชื่อ-นามสกุล เบอร์หลัก ชื่อน้อง เพศ พันธุ์ อายุ โรคประจำตัว การชัก การแพ้ ทำหมัน ถามไปแล้วตอนสมัครสมาชิก ไม่ถามซ้ำ
 * key ที่ใช้ร่วมกับแมว (food/likes/withOthers/note) คงไว้ให้ข้อมูลเก่าอ่านได้
 */
const DOG_FORM: GroomField[] = [
  // เบอร์ติดต่อฉุกเฉิน (+ ความเกี่ยวข้อง) ย้ายไปถามที่หน้าสมัครสมาชิกที่เดียว เก็บที่ตัวลูกค้า (เจ้าของระบบ 2026-11-02)
  // คำตอบเก่าใน key emergencyContact/emergencyRelation ยังเก็บไว้และอ่านได้ — ดู lib/emergency-contact.ts
  // ประวัติสุนัข — กดเลือกให้มากที่สุด ลูกค้าพิมพ์น้อยที่สุด · ข้อที่ "ไม่มี" ได้ ไม่บังคับ
  {
    key: "temperament",
    type: "multi",
    label: "นิสัยน้อง (เลือกได้หลายข้อ)",
    required: true,
    enabled: true,
    allowOther: true,
    options: [
      { key: "friendly", label: "🙂 เป็นมิตร ให้จับง่าย" },
      { key: "clingy", label: "🥰 ขี้อ้อน" },
      { key: "playful", label: "😆 ขี้เล่น ซน" },
      { key: "fearful", label: "😨 ขี้กลัว ตกใจง่าย" },
      { key: "strangerShy", label: "🙈 ตื่นคนแปลกหน้า" },
      { key: "struggle", label: "🌀 ดิ้นเวลาโดนจับ" },
      { key: "bite", label: "😠 หวง/อาจงับ" },
      { key: "dogShy", label: "🐕 ไม่ถูกกับหมาตัวอื่น" },
    ],
  },
  {
    key: "cautions",
    type: "multi",
    label: "มีอะไรต้องระวังเป็นพิเศษไหมคะ (ไม่มีข้ามได้)",
    required: false,
    enabled: true,
    canSkip: true,
    allowOther: true,
    options: [
      { key: "paws", label: "🐾 ไม่ชอบให้จับเท้า" },
      { key: "nails", label: "✂️ ไม่ชอบตัดเล็บ" },
      { key: "ears", label: "👂 ไม่ชอบให้จับหู" },
      { key: "dryer", label: "💨 กลัวไดร์/เสียงดัง" },
      { key: "skin", label: "🫧 ผิวแพ้ง่าย" },
      { key: "joints", label: "🦴 ขา/ข้อไม่ดี อุ้มเบาๆ" },
      { key: "senior", label: "👵 สูงอายุ เหนื่อยง่าย" },
      // ร้านที่บังคับทุกข้อ ข้อนี้ต้องตอบ — ไม่มีอะไรต้องระวังก็กดข้อนี้ ไม่ต้องพิมพ์
      { key: "none", label: "✅ ไม่มี" },
    ],
  },
  // โรคติดต่อ/ผิวหนัง/เชื้อรา ตอนนี้ — ถามใหม่ทุกนัด (นัดอาบน้ำที่ใช้ฟอร์มประวัติก็ถามข้อนี้ด้วย)
  { ...CONTAGIOUS_FIELD },
  { ...text("likes", "อยากบอกอะไรเพิ่มไหมคะ (ไม่มีข้ามได้)", "เช่น ชอบลูกบอล ไม่ชอบให้จับหาง"), canSkip: true },
  {
    key: "fleaMethod",
    type: "single",
    label: "กำจัดเห็บหมัดแบบไหนคะ",
    required: true,
    enabled: true,
    options: [
      { key: "drop", label: "💧 หยด" },
      { key: "oral", label: "💊 ทานยา" },
      { key: "injection", label: "💉 ฉีดยา" },
      { key: "none", label: "❓ ไม่ได้ทำ / ไม่แน่ใจ" },
    ],
  },
  text("fleaLast", "ให้ยาเห็บหมัดครั้งล่าสุดเมื่อไหร่คะ", "เช่น 15 ต.ค. 2569 · ถ้าไม่ได้ทำพิมพ์ว่า ไม่ได้ทำ", true),
  // การดูแล
  text("food", "อาหาร ให้เวลาไหน อย่างไรบ้าง — รบกวนเตรียมอาหารมาเองนะคะ", "เช่น เม็ด Royal Canin เช้า 8 โมง เย็น 6 โมง มื้อละ 1 ถ้วย", true),
  { ...text("medicine", "การทานยา (หากมี)", "เช่น ยาโรคหัวใจ 1/2 เม็ด หลังอาหารเช้า"), canSkip: true },
  // ฟอร์มหมายังถามเรื่องเข้าสังคม (ข้อของแมวปิดไว้เป็นค่าเริ่มต้น)
  { ...WITH_OTHERS, label: "เข้าสังคมกับน้องตัวอื่นได้ไหมคะ", enabled: true },
  {
    key: "grass",
    type: "single",
    label: "วิ่งสนามหญ้าได้ไหมคะ",
    required: true,
    enabled: true,
    options: [
      { key: "yes", label: "✅ วิ่งได้" },
      { key: "no", label: "❌ ไม่ให้วิ่ง" },
      { key: "unknown", label: "❓ ไม่แน่ใจ" },
    ],
  },
  { ...HEAT_FIELD },
  {
    key: "note",
    canSkip: true,
    type: "textarea",
    label: "การดูแลเพิ่มเติม (request) — บอกได้เหมือนเลี้ยงที่บ้าน ทางร้านจะดูแลตามนี้ให้ได้มากที่สุด อาจปรับเล็กน้อยตามขอบเขตค่ะ",
    placeholder: "เช่น ก่อนนอนชอบให้เปิดเพลงเบาๆ ขอรูปอัปเดตทุกเย็น",
    required: false,
    enabled: true,
    options: [],
  },
];

const LITTER_BOTH: Pick<GroomField, "label" | "placeholder"> = {
  label: "ทรายที่ใช้ (แมว) / การขับถ่าย (หมา)",
  placeholder: "เช่น ทรายเต้าหู้ · หรือ ขับถ่ายแผ่นรองฉี่",
};

/** หมวดของคำถามในฟอร์มหมา — เจ้าของ → น้อง → การดูแล (ตามลำดับใน DOG_FORM) */
const DOG_SECTIONS: Record<string, GroomField["section"]> = {
  temperament: "pet",
  cautions: "pet",
  contagious: "pet",
  likes: "pet",
  fleaMethod: "pet",
  fleaLast: "pet",
};
for (const f of DOG_FORM) f.section = DOG_SECTIONS[f.key] ?? "care";

/** คำถามตามชนิดของน้อง — หมาใช้ฟอร์มของตัวเอง · ไม่รู้ชนิดถามข้อขับถ่ายรวม (หลังบ้านใช้เป็นค่าเริ่มต้นของตัวแก้ฟอร์ม) */
export function stayFormDefaults(kind?: PetKind): GroomField[] {
  return fieldsFor(kind);
}

function fieldsFor(kind?: PetKind): GroomField[] {
  if (kind === "dog") return DOG_FORM;
  if (kind === "both") return STAY_FORM_DEFAULTS.map((d) => (d.key === "litter" ? { ...d, ...LITTER_BOTH } : d));
  return STAY_FORM_DEFAULTS;
}

/**
 * บังคับตอบข้อนี้ (ร้านตั้ง "บังคับทุกข้อ") — ยกเว้นข้อที่ "ไม่มี" ได้ (canSkip) ไม่บังคับ ลูกค้าไม่ต้องพิมพ์ "ไม่มี"
 * (เจ้าของระบบ 2026-10-27)
 */
function requireAnswer(f: GroomField): GroomField {
  if (f.required) return f;
  // ข้อที่มีปุ่ม "ไม่มี" ให้กด บังคับได้ — ลูกค้ากดปุ่มเดียว ไม่ต้องพิมพ์ (Back Home 2026-11-04)
  if (f.canSkip && !f.options.some((o) => o.key === "none")) return f;
  if (f.canSkip) return { ...f, required: true, label: f.label.replace(/\s*\(ไม่มีข้ามได้\)/, " (ไม่มีกด ✅ ไม่มี)") };
  return { ...f, required: true };
}

/**
 * ฟอร์มประวัติ (หมวดเจ้าของ + น้อง) ของชนิดนี้ — ใช้กับนัดอาบน้ำ/นวดเมื่อร้านตั้งไว้
 * ชนิดที่ฟอร์มไม่ได้แบ่งหมวด (แมว) คืน null = ใช้ฟอร์มก่อนอาบน้ำตามเดิม
 */
export function resolveHistoryForm(
  kind?: PetKind,
  opts?: { allRequired?: boolean },
  config?: GroomFormConfig
): GroomField[] | null {
  const fs = resolveStayForm(config, kind, opts).filter((f) => f.section === "owner" || f.section === "pet");
  return fs.length ? fs : null;
}

/**
 * รวมค่าเริ่มต้นกับที่ร้านแก้เอง (หลังบ้าน › การ์ด › ฟอร์มก่อนเข้าพัก) — คืนรายการคำถามที่ใช้แสดงจริง
 * kind: ชนิดของน้องตัวนั้น (speciesOf) · ไม่รู้ชนิด = ชนิดที่ร้านรับ (petKindOf) · ไม่ส่ง = แมว
 */
export function resolveStayForm(
  config?: GroomFormConfig,
  kind?: PetKind,
  opts?: { allRequired?: boolean }
): GroomField[] {
  return fieldsFor(kind).map((d) => (opts?.allRequired ? requireAnswer(d) : d)).map((def) => {
    const c = config?.[def.key];
    if (!c) return def;
    return {
      ...def,
      enabled: c.enabled ?? def.enabled,
      required: c.required ?? def.required,
      label: c.label?.trim() || def.label,
      placeholder: c.placeholder ?? def.placeholder,
      askEveryTime: c.askEveryTime ?? def.askEveryTime,
      labelEn: c.labelEn?.trim() || undefined,
      placeholderEn: c.placeholderEn?.trim() || undefined,
      options: c.options && c.options.length > 0 ? c.options.filter((o) => o.key && o.label) : def.options,
    };
  }).concat(customFormFields(config)).filter((f) => f.enabled);
}
