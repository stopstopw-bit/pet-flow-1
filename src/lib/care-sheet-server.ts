import { listBookings, type StoredBooking } from "@/lib/bookings-store";
import { bookingMatchesCustomer } from "@/lib/booking-customer-match";
import { stayForGroom } from "@/lib/booking-group";
import { catNameKey } from "@/lib/cat-name-replace";
import { getSiteConfig } from "@/lib/config-store";
import { listCustomers, type CatRecord, type CustomerRecord } from "@/lib/customers-store";
import { parseGroomInfo } from "@/lib/groom-info";
import { roomOn } from "@/lib/room-segments";
import {
  attachClosures,
  buildRoomBoard,
  compositionOf,
  roomCapacity,
  roomPricing,
} from "@/lib/room-board";
import { catCautions } from "@/lib/today-brief";
import {
  analyzeAnswers,
  resolveCareSheet,
  type CareCol,
  type CareSheet,
  type CareSheetCat,
  type CareSheetSection,
} from "@/lib/care-sheet";

/**
 * ใบเช็กลิสต์ดูแลน้องรายวัน — 1 ใบ = 1 บ้าน 1 รอบเข้าพัก
 * ดึงคำตอบลูกค้า (ฟอร์มก่อนเข้าพัก + หน้าสมัคร + โน้ตร้าน) มาย่อเป็นหัวข้อสั้นๆ: อาหาร · การดูแล · สุขภาพ
 */

/** คำตอบที่แปลว่า "ไม่มี" */
function isNone(v?: string | null) {
  const s = String(v ?? "").trim().toLowerCase();
  return !s || ["-", "ไม่มี", "ไม่เคย", "no", "none", "ไม่", "ปกติ", "ไม่มีค่ะ", "ไม่มีครับ"].includes(s);
}

/** ตัดช่องว่าง/ขึ้นบรรทัดซ้ำ + ไม่ให้ยาวเกินกล่อง */
function short(v: unknown, max = 140): string {
  const s = String(v ?? "").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function parseObj(json?: string | null): Record<string, unknown> | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json);
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function findCat(cats: CatRecord[] | undefined, name: string): CatRecord | undefined {
  const key = catNameKey(name || "");
  const exact = cats?.find((c) => catNameKey(c.name) === key);
  if (exact) return exact;
  const bare = (n: string) => catNameKey(n).replace(/^น้อง/, "");
  return bare(name) ? cats?.find((c) => bare(c.name) === bare(name)) : undefined;
}

/** ย่อคำตอบของน้อง 1 ตัวเป็นหัวข้อ */
export function catSections(cat: CatRecord | undefined): { sections: CareSheetSection[]; hasMeds: boolean } {
  const stay = parseObj(cat?.stayInfo) || {};
  const groom = parseGroomInfo(cat?.groomHealthInfo);
  const pick = (k: string) => (isNone(String(stay[k] ?? "")) ? "" : short(stay[k]));

  const food = [pick("food"), pick("meals")].filter(Boolean);
  const snacks = pick("snacks");
  if (snacks) food.push(`ขนม: ${snacks}`);

  const care: string[] = [];
  if (pick("note")) care.push(pick("note"));
  // ลูกค้าพิมพ์ "ชอบ…" มาเองแล้ว ไม่ต้องเติมหัวซ้ำ
  const tagged = (label: string, v: string, starts: RegExp) => (starts.test(v) ? v : `${label}: ${v}`);
  if (pick("likes")) care.push(tagged("ชอบ", pick("likes"), /^ชอบ/));
  if (pick("dislikes")) care.push(tagged("ไม่ชอบ/กลัว", pick("dislikes"), /^(ไม่|กลัว)/));
  if (pick("litter")) care.push(`ทราย/ขับถ่าย: ${pick("litter")}`);
  if (cat?.staffNote?.trim()) care.push(`โน้ตร้าน: ${short(cat.staffNote)}`);

  const medical = Array.from(new Set([cat?.medical, String(stay.medical ?? "")].filter((m) => !isNone(m)).map((m) => short(m))));
  const allergy = Array.from(new Set([cat?.allergy, groom?.allergy].filter((a) => !isNone(a)).map((a) => short(a))));
  const seizure = !isNone(cat?.seizureHistory) ? short(cat?.seizureHistory) : "";
  const vacc = String(stay.vaccinated ?? groom?.vaccinated ?? "");
  const health: string[] = [];
  health.push(medical.length ? `โรค/ยา: ${medical.join(" · ")}` : "ไม่มีโรคประจำตัว");
  if (seizure) health.push(`เคยชัก/ช็อก: ${seizure}`);
  else if (cat?.seizureHistory !== undefined) health.push("ไม่เคยชักหรือช็อก");
  health.push(allergy.length ? `แพ้: ${allergy.join(" · ")}` : "ไม่แพ้");
  if (vacc === "yes") health.push("วัคซีนครบ");
  if (vacc === "no") health.push("วัคซีนยังไม่ครบ");
  if (cat?.neutered === false) health.push(String(stay.heat ?? "") === "yes" ? "ยังไม่ทำหมัน · กำลังติดสัด" : "ยังไม่ทำหมัน");

  const sections: CareSheetSection[] = [];
  sections.push({ title: "อาหาร", lines: food.length ? food : ["ลูกค้ายังไม่ได้ตอบ — ถามตอนรับน้อง"] });
  if (care.length) sections.push({ title: "การดูแล", lines: care });
  sections.push({ title: "สุขภาพที่ลูกค้าแจ้ง", lines: health });
  return { sections, hasMeds: medical.length > 0 };
}

const live = (b: StoredBooking) => b.status !== "cancelled" && b.status !== "no_show";

/** ข้อมูลดิบของบ้าน (ให้ AI ย่อ) — คำตอบลูกค้าทั้งหมดของน้องแต่ละตัว */
export type CareSheetRaw = { sheet: CareSheet; raw: { cat: string; answers: Record<string, string> }[] };

/** ทุกบ้านที่พักอยู่ในวันนั้น (รวมวันเข้าและวันออก) */
export async function buildCareSheets(date: string): Promise<CareSheetRaw[]> {
  const [all, customers, cfg] = await Promise.all([
    listBookings(),
    listCustomers().catch(() => [] as CustomerRecord[]),
    getSiteConfig(),
  ]);
  const bookings = all.filter(live);
  const sheetCfg = resolveCareSheet(cfg.careSheetLayout);
  const roomName = (id?: string) => cfg.rooms.find((r) => r.id === id)?.name || id || "";
  const customerOf = (b: StoredBooking) =>
    customers.find((c) => !!b.lineUserId && (c.lineUserId === b.lineUserId || (c.lineUserIds || []).includes(b.lineUserId))) ||
    customers.find((c) => bookingMatchesCustomer(b, c));

  // ห้องจริงที่น้องอยู่วันนั้น — อ่านจากผังห้องเดียวกับหน้าตารางนัด › ห้อง (ป้ายแปะหน้าห้อง จึงต้องตรงกัน)
  const boardRooms = attachClosures(cfg.rooms, cfg.roomClosures).map((r) => ({
    id: r.id,
    name: r.name,
    count: r.count || 0,
    maxCats: roomCapacity(r),
    baseCats: roomPricing(r).base,
    composedOf: r.composedOf,
    closures: r.closures,
  }));
  const unitOf = new Map<string, string>();
  try {
    const board = buildRoomBoard(boardRooms, bookings, date);
    for (const u of board.units) {
      for (const b of [...u.staying, ...u.leaving]) {
        if (unitOf.has(b.id)) continue;
        const own = all.find((x) => x.id === b.id);
        const composite = own?.room && compositionOf(own.room, boardRooms);
        unitOf.set(
          b.id,
          composite ? `${roomName(own!.room)} #${u.unit}` : `${u.typeName || roomName(u.typeId)} #${u.unit}`
        );
      }
    }
  } catch (e) {
    console.error("[care-sheet] room board:", e instanceof Error ? e.message : e);
  }
  const roomLabel = (b: StoredBooking) => {
    const hit = unitOf.get(b.id);
    if (hit) return hit;
    const o = roomOn(b, date);
    return o.room ? `${roomName(o.room)}${o.roomUnit ? ` #${o.roomUnit}` : ""}` : "";
  };

  // 1 ใบ = 1 ห้อง (บ้านเดียวกันอยู่หลายห้อง = หลายใบ) — เจ้าของขอ: ป้ายแปะตามห้อง
  const groups = new Map<string, StoredBooking[]>();
  for (const b of bookings) {
    if (b.service !== "room") continue;
    const cin = b.checkin || b.date;
    const cout = b.checkout || cin;
    if (!cin || cin > date || cout < date) continue;
    const who = customerOf(b)?.id || b.lineUserId || b.customerName;
    const k = [who, cin, cout, roomLabel(b)].join("|");
    groups.set(k, [...(groups.get(k) || []), b]);
  }

  const out: CareSheetRaw[] = [];
  for (const [key, rows] of Array.from(groups.entries())) {
    const first = rows[0];
    const customer = customerOf(first);
    const checkin = first.checkin || first.date || date;
    const checkout = first.checkout || checkin;
    const names = Array.from(new Set(rows.map((r) => r.catName)));
    const multi = names.length > 1;
    const room = roomLabel(first);

    const alerts: string[] = [];
    const addAlert = (t: string) => {
      if (t && !alerts.includes(t)) alerts.push(t);
    };
    const cats: CareSheetCat[] = [];
    const raw: CareSheetRaw["raw"] = [];
    const mealPlans: CareCol[][] = [];
    const groomFound: string[] = [];
    for (const name of names) {
      const cat = findCat(customer?.cats, name);
      for (const c of catCautions(cat, "stay")) {
        if (c.tone === "info") continue;
        if (c.text.startsWith("ไม่ชอบ/กลัว:")) continue; // อยู่ในกล่องการดูแลแล้ว
        addAlert(multi ? `${name}: ${c.text}` : c.text);
      }
      const { sections, hasMeds } = catSections(cat);
      const stay = parseObj(cat?.stayInfo) || {};
      const sv = (k: string) => String(stay[k] ?? "").trim() || undefined;
      const careNote = rows.find((r) => r.catName === name && r.careNote?.trim())?.careNote;
      const plan = analyzeAnswers(
        {
          food: sv("food"),
          meals: sv("meals"),
          snacks: sv("snacks"),
          note: sv("note"),
          likes: sv("likes"),
          dislikes: sv("dislikes"),
          medical: [sv("medical"), cat?.medical].filter((m) => !isNone(m)).join(" | ") || undefined,
          staffNote: cat?.staffNote,
          careNote,
        },
        sheetCfg
      );
      const fallback: CareCol[] = sheetCfg.meals.map((m) => ({ label: m.label, time: m.time || undefined }));
      const meals = sheetCfg.autoFromAnswers && plan.meals.length ? plan.meals : fallback;
      const care: CareCol[] = sheetCfg.autoFromAnswers
        ? plan.care
        : sheetCfg.medColumn && hasMeds
          ? [{ label: "ยา" }]
          : [];
      for (const x of sheetCfg.extraColumns) if (!care.some((c) => c.label === x)) care.push({ label: x });
      for (const g of plan.groom) if (!groomFound.includes(g)) groomFound.push(g);
      mealPlans.push(meals);
      cats.push({ name, photo: cat?.photoDataUrl || undefined, hasMeds, sections, cols: care });
      const answers: Record<string, string> = {};
      for (const [k, v] of Object.entries(stay)) if (!isNone(String(v ?? ""))) answers[k] = short(v, 400);
      if (cat?.medical && !isNone(cat.medical)) answers.registerMedical = short(cat.medical, 400);
      if (cat?.allergy && !isNone(cat.allergy)) answers.allergy = short(cat.allergy, 400);
      if (cat?.seizureHistory && !isNone(cat.seizureHistory)) answers.seizure = short(cat.seizureHistory, 400);
      if (cat?.staffNote?.trim()) answers.staffNote = short(cat.staffNote, 400);
      raw.push({ cat: name, answers });
    }
    for (const n of Array.from(new Set(rows.map((r) => r.careNote?.trim()).filter(Boolean)))) addAlert(`ลูกค้าฝาก: ${short(n)}`);
    for (const n of Array.from(new Set(rows.map((r) => r.notes?.trim()).filter(Boolean)))) addAlert(`โน้ตนัด: ${short(n)}`);

    // อาหารเหมือนกันทุกตัว → ติ๊กรวมช่องเดียว · ไม่เหมือนกัน (หรือร้านตั้งให้แยก) → แยกช่องรายตัว
    const sig = (m: CareCol[]) => m.map((x) => x.label).join("|");
    const same = mealPlans.every((m) => sig(m) === sig(mealPlans[0] || []));
    let shared: CareCol[] = [];
    if (!sheetCfg.mealsPerCat && same) shared = mealPlans[0] || [];
    else cats.forEach((c, i) => (c.cols = [...(mealPlans[i] || []), ...c.cols]));
    const groomItems =
      sheetCfg.groomTable === "off"
        ? []
        : sheetCfg.groomTable === "always"
          ? sheetCfg.groomItems
          : groomFound;

    const bath = bookings.find((g) => g.service === "groom" && rows.some((r) => stayForGroom(g, bookings)?.id === r.id));

    out.push({
      sheet: {
        key,
        customerName: customer?.name || first.customerName,
        room: room || undefined,
        checkin,
        checkout,
        pickupTime: rows.find((r) => r.pickupTime)?.pickupTime || undefined,
        cats,
        alerts,
        bathDate: bath?.date || undefined,
        shared,
        groomItems,
      },
      raw,
    });
  }
  return out.sort(
    (a, b) =>
      (a.sheet.room || "~").localeCompare(b.sheet.room || "~", "th", { numeric: true }) ||
      a.sheet.checkin.localeCompare(b.sheet.checkin)
  );
}
