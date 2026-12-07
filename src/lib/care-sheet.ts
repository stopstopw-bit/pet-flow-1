/**
 * ใบเช็กลิสต์ดูแลน้องรายวัน (พิมพ์ติดหน้าห้อง) — โครงที่ร้านตั้งเองได้ทั้งหมดในหลังบ้าน
 * หน้า: หลังบ้าน › ตารางนัด › พิมพ์เช็กลิสต์ดูแล (/admin/schedule/care-sheet) › ตั้งค่าแบบฟอร์ม
 * เก็บใน site_config.careSheet (ไม่ต้องแก้ฐานข้อมูล) · ไฟล์นี้ใช้ได้ทั้งฝั่งหน้าเว็บและเซิร์ฟเวอร์
 */

export type CareSheetMeal = { label: string; time?: string };

/** คำในคำตอบลูกค้า → ช่องติ๊กเพิ่ม (ร้านแก้รายการเองได้) — words คั่นด้วย , */
export type CareKeywordRule = { words: string; label: string; target: "daily" | "groom" };

export type CareSheetConfig = {
  /** หัวตาราง */
  title?: string;
  /**
   * จัดช่องตารางตามคำตอบลูกค้าแต่ละบ้าน (มื้อ เวลา เม็ด/เปียก/บาร์ฟ ยา ขนม ฯลฯ) — ปิด = ทุกบ้านใช้มื้อด้านล่างเหมือนกัน
   * ถ้าอ่านคำตอบไม่ออก ก็ใช้มื้อด้านล่างแทน
   */
  autoFromAnswers?: boolean;
  /** มื้ออาหารมาตรฐาน + เวลา — ใช้เป็นเวลาของแต่ละช่วง (เช้า/เที่ยง/เย็น/ก่อนนอน) ตอนจัดตามคำตอบด้วย */
  meals?: CareSheetMeal[];
  /** ช่องอาหารแยกรายตัว (ไม่ติ๊ก = บ้านเดียวกันติ๊กรวม) */
  mealsPerCat?: boolean;
  /** รอบเช็กขับถ่าย เช่น เช้า / เย็น */
  toiletSlots?: string[];
  trackPoop?: boolean;
  trackPee?: boolean;
  /** น้องที่ลูกค้าแจ้งว่ามียา/โรคประจำตัว → เพิ่มช่อง "ยา" ให้น้องตัวนั้น */
  medColumn?: boolean;
  /** ช่องติ๊กเพิ่มต่อตัวทุกวัน เช่น หยอดหู (ร้านพิมพ์เอง) */
  extraColumns?: string[];
  /** ตารางย่อยดูแลขนและตา — แต่ละวันมีช่องตามรายการนี้ */
  groomItems?: string[];
  /** ตารางดูแลขนและตา: auto = เฉพาะบ้านที่ลูกค้าขอ (เจอคำตามกฎ) · always = ทุกบ้าน · off = ไม่แสดง */
  groomTable?: "auto" | "always" | "off";
  /** @deprecated ใช้ groomTable */
  showGroomTable?: boolean;
  /** คำที่เจอในคำตอบลูกค้า → เพิ่มช่องติ๊กให้น้องตัวนั้น */
  keywordRules?: CareKeywordRule[];
  showPhotos?: boolean;
  /** กล่องสรุปคำตอบลูกค้า (อาหาร / การดูแล / สุขภาพ) */
  showSummary?: boolean;
  /** จำนวนบรรทัดบันทึกเพิ่มเติม */
  noteLines?: number;
  /** ข้อความท้ายใบ เช่น ของแถมที่ให้ในห้อง */
  footer?: string;
};

export const CARE_KEYWORD_DEFAULTS: CareKeywordRule[] = [
  { words: "หยอดหู, ยาหยอดหู", label: "หยอดหู", target: "daily" },
  { words: "เช็ดหู", label: "เช็ดหู", target: "daily" },
  { words: "หยอดตา", label: "หยอดตา", target: "daily" },
  { words: "แปรงฟัน", label: "แปรงฟัน", target: "daily" },
  { words: "ส่งรูป, ขอรูป, รูปอัปเดต, อัปเดตรูป", label: "ส่งรูป", target: "daily" },
  { words: "แปรงขน, หวีขน", label: "หวีขน", target: "groom" },
  { words: "เช็ดตา, ขี้ตา", label: "เช็ดตา", target: "groom" },
];

export const CARE_SHEET_DEFAULTS: Required<Omit<CareSheetConfig, "showGroomTable">> & { showGroomTable: boolean } = {
  title: "เช็กลิสต์ดูแลรายวัน",
  autoFromAnswers: true,
  meals: [
    { label: "มื้อเช้า", time: "08:00" },
    { label: "มื้อเที่ยง", time: "12:00" },
    { label: "มื้อเย็น", time: "18:00" },
  ],
  mealsPerCat: false,
  toiletSlots: ["เช้า", "เย็น"],
  trackPoop: true,
  trackPee: true,
  medColumn: true,
  extraColumns: [],
  groomItems: ["หวีขน", "เช็ดตา"],
  groomTable: "auto",
  showGroomTable: true,
  keywordRules: CARE_KEYWORD_DEFAULTS,
  showPhotos: true,
  showSummary: true,
  noteLines: 2,
  footer: "",
};

const cleanList = (v: unknown): string[] =>
  Array.isArray(v) ? v.map((s) => String(s ?? "").trim()).filter(Boolean) : [];

/** รวมค่าเริ่มต้นกับที่ร้านตั้งไว้ */
export type ResolvedCareSheet = typeof CARE_SHEET_DEFAULTS;

export function resolveCareSheet(c?: CareSheetConfig | null): ResolvedCareSheet {
  const d = CARE_SHEET_DEFAULTS;
  const meals = Array.isArray(c?.meals)
    ? c!.meals!.map((m) => ({ label: String(m?.label ?? "").trim(), time: String(m?.time ?? "").trim() })).filter((m) => m.label)
    : d.meals;
  const bool = (v: unknown, def: boolean) => (typeof v === "boolean" ? v : def);
  return {
    title: c?.title?.trim() || d.title,
    autoFromAnswers: bool(c?.autoFromAnswers, d.autoFromAnswers),
    meals,
    mealsPerCat: bool(c?.mealsPerCat, d.mealsPerCat),
    toiletSlots: Array.isArray(c?.toiletSlots) ? cleanList(c!.toiletSlots) : d.toiletSlots,
    trackPoop: bool(c?.trackPoop, d.trackPoop),
    trackPee: bool(c?.trackPee, d.trackPee),
    medColumn: bool(c?.medColumn, d.medColumn),
    extraColumns: Array.isArray(c?.extraColumns) ? cleanList(c!.extraColumns) : d.extraColumns,
    groomItems: Array.isArray(c?.groomItems) ? cleanList(c!.groomItems) : d.groomItems,
    groomTable:
      c?.groomTable === "auto" || c?.groomTable === "always" || c?.groomTable === "off"
        ? c.groomTable
        : c?.showGroomTable === false
          ? "off"
          : d.groomTable,
    showGroomTable: true,
    keywordRules: Array.isArray(c?.keywordRules)
      ? c!.keywordRules!
          .map((r) => ({
            words: String(r?.words ?? "").trim(),
            label: String(r?.label ?? "").trim(),
            target: (r?.target === "groom" ? "groom" : "daily") as CareKeywordRule["target"],
          }))
          .filter((r) => r.words && r.label)
      : d.keywordRules,
    showPhotos: bool(c?.showPhotos, d.showPhotos),
    showSummary: bool(c?.showSummary, d.showSummary),
    noteLines: Math.max(0, Math.min(8, Number.isFinite(Number(c?.noteLines)) ? Math.round(Number(c?.noteLines)) : d.noteLines)),
    footer: typeof c?.footer === "string" ? c.footer : d.footer,
  };
}

/** สรุปคำตอบ 1 หัวข้อ เช่น "อาหาร" → ["Royal Canin เปียก + เม็ด", "เช้า เที่ยง เย็น มื้อละ 1/4"] */
export type CareSheetSection = { title: string; lines: string[] };

/** ช่องติ๊ก 1 ช่องต่อวัน — top = เวลา (ถ้ามี) */
export type CareCol = { label: string; time?: string };

export type CareSheetCat = {
  name: string;
  photo?: string;
  /** ลูกค้าแจ้งว่ามียา/โรคประจำตัว */
  hasMeds: boolean;
  sections: CareSheetSection[];
  /** ช่องติ๊กรายวันของน้องตัวนี้ (ไม่รวมอึ/ฉี่) — จัดจากคำตอบลูกค้า */
  cols: CareCol[];
};

export type CareSheet = {
  /** บ้าน + รอบเข้าพัก */
  key: string;
  customerName: string;
  room?: string;
  checkin: string;
  checkout: string;
  pickupTime?: string;
  cats: CareSheetCat[];
  /** แถบเหลืองด้านบน — เรื่องที่ต้องระวังที่สุด */
  alerts: string[];
  /** วันอาบน้ำก่อนกลับ (ถ้ามี) */
  bathDate?: string;
  /** ช่องอาหารที่ทุกตัวในบ้านเหมือนกัน (ติ๊กรวม) */
  shared: CareCol[];
  /** ช่องในตารางดูแลขนและตา (ว่าง = ไม่แสดง) */
  groomItems: string[];
  /** สรุปที่ AI ย่อให้ (ถ้ากดย่อ) — แทน sections ทั้งบ้าน */
  aiSummary?: CareSheetSection[];
};

/** วันที่ทุกวันตั้งแต่เข้าจนออก (รวมวันออก) */
export function stayDays(checkin: string, checkout: string): string[] {
  const out: string[] = [];
  const start = Date.parse(`${checkin}T12:00:00Z`);
  const end = Date.parse(`${(checkout || checkin)}T12:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return [checkin];
  for (let t = start; t <= end && out.length < 62; t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

/* ───────────── จัดช่องตารางจากคำตอบลูกค้า ───────────── */

const SLOTS: { key: string; label: string; re: RegExp }[] = [
  { key: "เช้า", label: "เช้า", re: /เช้า|morning/i },
  { key: "เที่ยง", label: "เที่ยง", re: /เที่ยง|กลางวัน|noon|lunch/i },
  { key: "บ่าย", label: "บ่าย", re: /บ่าย|afternoon/i },
  { key: "เย็น", label: "เย็น", re: /เย็น|ค่ำ|evening|dinner/i },
  { key: "ก่อนนอน", label: "ก่อนนอน", re: /ก่อนนอน|ดึก|กลางคืน|night|bedtime/i },
];
const BUFFET = /บุฟ|buffet|วางทิ้ง|ทิ้งไว้|ทั้งวัน|ตลอดวัน|ตลอดเวลา|free.?feed/i;
const WET = /เปียก|กระป๋อง|ซอง|\bwet\b|\bpouch(es)?\b|\bcan(s|ned)?\b/i;
const BARF = /บาร์ฟ|\bbarf\b|\braw\b/i;
const DRY = /เม็ด|\bdry\b|kibble/i;

function slotsIn(text: string): string[] {
  return SLOTS.filter((s) => s.re.test(text)).map((s) => s.key);
}

/** "วันละ 2 มื้อ" ที่ไม่บอกช่วงเวลา → เดาช่วง */
function slotsFromCount(text: string): string[] {
  const m = text.match(/(\d)\s*(?:มื้อ|meal)/i) || text.match(/วันละ\s*(\d)/);
  const n = m ? Number(m[1]) : 0;
  if (n === 1) return ["เย็น"];
  if (n === 2) return ["เช้า", "เย็น"];
  if (n === 3) return ["เช้า", "เที่ยง", "เย็น"];
  if (n >= 4) return ["เช้า", "เที่ยง", "เย็น", "ก่อนนอน"];
  return [];
}

const slotOrder = (label: string) => {
  if (BUFFET.test(label)) return -1;
  const i = SLOTS.findIndex((s) => s.re.test(label));
  return i < 0 ? 9 : i;
};

/** เวลาของช่วงนั้นจากมื้อมาตรฐานที่ร้านตั้ง (เช่น มื้อเช้า 08:00) */
function timeFor(slot: string, meals: CareSheetMeal[]): string | undefined {
  const re = SLOTS.find((s) => s.key === slot)?.re;
  return re ? meals.find((m) => re.test(m.label))?.time || undefined : undefined;
}

const NONE = /^(-|ไม่มี|ไม่|no|none|ไม่ให้|ห้าม.*)$/i;
const has = (v?: string) => !!v && !NONE.test(v.trim());

export type CareAnswers = {
  food?: string;
  meals?: string;
  snacks?: string;
  note?: string;
  likes?: string;
  dislikes?: string;
  medical?: string;
  staffNote?: string;
  careNote?: string;
};

/**
 * อ่านคำตอบน้อง 1 ตัว → ช่องอาหาร (เรียงตามเวลา) + ช่องดูแลเพิ่ม + รายการดูแลขน
 * อ่านไม่ออกเลย = คืน meals ว่าง (ให้ใช้มื้อมาตรฐานของร้าน)
 */
export function analyzeAnswers(a: CareAnswers, cfg: ResolvedCareSheet): { meals: CareCol[]; care: CareCol[]; groom: string[] } {
  const foodText = [a.food, a.meals].filter(Boolean).join(" | ");
  const clauses = foodText.split(/[|\n,;/]+|\s\+\s|\s{2,}/).map((x) => x.trim()).filter(Boolean);
  const meals: CareCol[] = [];
  const add = (label: string, slot?: string) => {
    if (!meals.some((m) => m.label === label)) meals.push({ label, time: slot ? timeFor(slot, cfg.meals) : undefined });
  };
  const buffet = BUFFET.test(foodText);
  if (buffet) add(BARF.test(foodText) && !DRY.test(foodText) ? "บาร์ฟบุฟเฟต์" : "เม็ดบุฟเฟต์");
  const covered = new Set<string>();
  let wetNoSlot = false;
  const generic: string[] = [];
  for (const c of clauses) {
    const sl = slotsIn(c);
    const kind = BARF.test(c) ? "บาร์ฟ" : WET.test(c) ? "เปียก" : DRY.test(c) ? "เม็ด" : "";
    if (kind === "เม็ด" && buffet) continue;
    if (kind && sl.length) {
      for (const s of sl) {
        add(`${kind}${s}`, s);
        covered.add(s);
      }
    } else if (kind === "เปียก" || kind === "บาร์ฟ") {
      if (buffet) wetNoSlot = true;
      else generic.push(...sl);
      if (!sl.length && buffet) continue;
    } else {
      generic.push(...sl);
    }
  }
  let gen = Array.from(new Set(generic));
  if (!gen.length && !meals.length) gen = slotsFromCount(foodText);
  for (const s of gen) if (!covered.has(s)) add(`มื้อ${s}`, s);
  if (wetNoSlot && !meals.some((m) => /เปียก|บาร์ฟ/.test(m.label))) add(BARF.test(foodText) ? "บาร์ฟ" : "เปียก");
  meals.sort((x, y) => slotOrder(x.label) - slotOrder(y.label));

  const care: CareCol[] = [];
  const addCare = (label: string, slot?: string) => {
    if (!care.some((m) => m.label === label)) care.push({ label, time: slot ? timeFor(slot, cfg.meals) : undefined });
  };
  if (cfg.medColumn && has(a.medical)) {
    const sl = slotsIn(a.medical || "");
    if (sl.length) for (const s of sl) addCare(`ยา${s}`, s);
    else addCare("ยา");
  }
  if (has(a.snacks) && !/ห้าม|ไม่ให้|งด/.test(a.snacks || "")) addCare("ขนม");
  const all = [a.food, a.meals, a.snacks, a.note, a.likes, a.medical, a.staffNote, a.careNote].filter(Boolean).join(" | ");
  const groom: string[] = [];
  for (const r of cfg.keywordRules) {
    const words = r.words.split(/[,\n]/).map((w) => w.trim()).filter(Boolean);
    const hit = words.find((w) => all.toLowerCase().includes(w.toLowerCase()));
    if (!hit) continue;
    if (r.target === "groom") {
      if (!groom.includes(r.label)) groom.push(r.label);
    } else {
      // ช่วงเวลาในประโยคเดียวกัน เช่น "ส่งรูปทุกเย็น" → ส่งรูปเย็น
      const sentence = all.split(/[|\n.]/).find((x) => x.toLowerCase().includes(hit.toLowerCase())) || "";
      const sl = slotsIn(sentence);
      if (sl.length === 1) addCare(`${r.label}${sl[0]}`, sl[0]);
      else addCare(r.label);
    }
  }
  return { meals, care, groom };
}

/** จัดช่องอาหารรวม/แยกรายตัวใหม่ (ใช้ตอน AI จัดช่องให้) */
export function arrangeColumns(
  sheet: CareSheet,
  plans: { name: string; meals: CareCol[]; care: CareCol[] }[],
  mealsPerCat: boolean
): CareSheet {
  const byName = (n: string) => plans.find((p) => p.name === n);
  const meals = sheet.cats.map((c) => byName(c.name)?.meals || []);
  const sig = (m: CareCol[]) => m.map((x) => x.label).join("|");
  const same = meals.every((m) => sig(m) === sig(meals[0] || []));
  const useShared = !mealsPerCat && same;
  return {
    ...sheet,
    shared: useShared ? meals[0] || [] : [],
    cats: sheet.cats.map((c, i) => ({
      ...c,
      cols: [...(useShared ? [] : meals[i]), ...(byName(c.name)?.care || [])],
    })),
  };
}
