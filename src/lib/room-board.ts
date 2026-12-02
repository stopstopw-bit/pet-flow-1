/**
 * แผนผังห้องพัก — แปลง "นัดเข้าพัก" เป็นภาพว่าห้องไหนมีใครอยู่ ห้องไหนว่างจริง
 *
 * ห้องในระบบเก็บเป็น "ประเภท" (MiNi Meow, Mid Cozy, Catflix) พร้อมจำนวนยูนิต
 * ส่วนการจองเก็บเป็นรายตัวแมว — แมวหลายตัวนอนห้องเดียวกันได้ ระบบจึงจับแมวของ
 * "บ้านเดียวกัน ช่วงวันเดียวกัน" ลงห้องเดียวกันให้ก่อนจนเต็มความจุ แล้วค่อยขึ้นห้องใหม่
 * (เช่น มา 3 ตัว ห้องจุ 2 → ห้องแรก 2 ตัว ห้องถัดไป 1 ตัว)
 *
 * ถ้าอยากจัดเอง ใส่เลขห้องที่ roomUnit ของนัดนั้น ระบบจะยึดตามที่ระบุ
 *
 * นัดที่ย้ายห้องกลางทาง (roomSegments) ถูกแตกเป็นช่วงย่อยแล้วจัดห้องทีละช่วง
 * วันย้าย = ออกจากห้องเก่า + เข้าห้องใหม่ในวันเดียวกัน (ดู room-segments.ts)
 */
import { expandBySegments, type RoomSegment } from "./room-segments";
import { bangkokToday } from "./bangkok-date";

export type BoardRoomType = {
  id: string;
  name: string;
  /** จำนวนห้องจริง — ห้องเชื่อมเป็น 0 เพราะไม่ใช่ห้องของตัวเอง */
  count: number;
  /** จุแมวได้กี่ตัวต่อห้อง (ไม่ระบุ = 1) — รวมตัวที่จ่ายเพิ่มแล้ว เช่น "1–4 แมว · แมวที่ 5 +50" = 5 */
  maxCats?: number;
  /** ราคาห้องรวมแมวกี่ตัว ตัวที่เกินนี้คือ "ตัวเพิ่ม" ที่คิดเงินเพิ่ม (ไม่ระบุ = เท่ากับ maxCats) */
  baseCats?: number;
  /**
   * ห้องเชื่อมประกอบจากห้องจริงอะไรบ้าง — ตั้งได้ต่อร้านในหน้าตั้งค่า
   * strict = จัดตามผังห้องจริง (เปิดเองต่อร้าน ไม่ตั้ง = แบบเดิม): ห้องซ้อนหลายแบบใช้เลขห้องเดียวกัน
   * (เช่น S #n ซ้อนบน M #n) ห้องแบบเดียวกันหลายห้องต้องเป็นเลขติดกันเท่านั้น
   */
  composedOf?: { typeId: string; units: number; strict?: boolean }[];
  /** ช่วงที่ปิดห้อง (ซ่อม/ใช้งานไม่ได้) — ไม่รับแมวเข้าห้องนั้นในช่วงนี้ */
  closures?: RoomClosure[];
};

/**
 * ปิดห้องรายห้อง เช่น Mid Cozy #3 ซ่อมแอร์ — เก็บใน config.roomClosures
 * from/to เป็นวันที่ (YYYY-MM-DD) ปิดทั้งวัน to ว่าง = ปิดจนกว่าจะกดเปิด
 */
export type RoomClosure = {
  id: string;
  typeId: string;
  unit: number;
  from: string;
  to?: string;
  reason: string;
};

/** แนบช่วงปิดห้องเข้ากับประเภทห้องแต่ละแบบ (config.rooms + config.roomClosures) */
export function attachClosures<T extends { id: string }>(rooms: T[], closures?: RoomClosure[]): (T & { closures: RoomClosure[] })[] {
  return rooms.map((r) => ({ ...r, closures: (closures || []).filter((c) => c.typeId === r.id) }));
}

/** ห้องนี้ปิดอยู่ในวันนี้ไหม */
export function closureOn(closures: RoomClosure[] | undefined, unit: number, date: string) {
  return (closures || []).find((c) => c.unit === unit && c.from <= date && (!c.to || date <= c.to));
}

/** ช่วงปิดเป็น [เริ่ม, วันถัดจากวันสุดท้าย) ให้เทียบกับช่วงเข้าพักได้ */
function closureRange(c: RoomClosure): [string, string] {
  return [c.from, c.to ? nextDay(c.to) : "9999-12-31"];
}

/**
 * ห้องเชื่อม = เอาห้องจริงที่อยู่ติดกันมาเปิดทะลุถึงกัน ไม่ใช่ห้องเพิ่ม
 * จองห้องเชื่อม 1 ห้อง = กินห้องจริงไปหลายห้อง ต้องคิดที่ว่างจากห้องจริงเสมอ
 * ไม่งั้นจะขายเกินจำนวนห้องที่มี หรือซ่อนห้องที่ยังรับลูกค้าได้
 *
 * แต่ละร้านตั้งเองว่าห้องเชื่อมของตัวเองประกอบจากห้องไหนบ้าง (ตั้งค่า > ห้องพัก)
 */
export function compositionOf(
  typeId: string,
  rooms: BoardRoomType[]
): { typeId: string; units: number; strict?: boolean }[] | undefined {
  const parts = rooms.find((r) => r.id === typeId)?.composedOf;
  return parts && parts.length > 0 ? parts : undefined;
}

export type BoardBooking = {
  id: string;
  catName: string;
  customerName: string;
  customerId?: string;
  service: string;
  room?: string;
  roomUnit?: number;
  checkin?: string;
  checkout?: string;
  status?: string;
  arrivalTime?: string;
  pickupTime?: string;
  roomSegments?: RoomSegment[];
};

/** ช่วงย่อยของนัด (นัดที่ไม่ย้ายห้อง = ช่วงเดียว) — segKey ไม่ซ้ำกันแม้ id เดียวกัน */
type Piece = BoardBooking & { segKey: string };

export type UnitState = {
  typeId: string;
  typeName: string;
  unit: number;
  capacity: number;
  /** แมวที่นอนอยู่ในคืนของวันนี้ (ห้องเดียวอาจมีหลายตัวถ้าเป็นบ้านเดียวกัน) */
  staying: BoardBooking[];
  /** แมวที่เช็คเอาท์ออกวันนี้ — ห้องจะว่างหลังเขาออก */
  leaving: BoardBooking[];
  /** มีตัวที่เพิ่งเข้าวันนี้ */
  arriving: boolean;
  /** วันนี้มีทั้งคนออกและคนเข้าในห้องเดียวกัน — ต้องเคลียร์ห้องให้ทัน */
  turnover: boolean;
  /** ใส่แมวเกินความจุห้อง (ปักหมุดเอง) — เตือนไว้ ไม่บล็อก */
  overCapacity: boolean;
  /** ราคาห้องรวมแมวกี่ตัว (ห้องเชื่อม = ของห้องเชื่อม ไม่ใช่ห้องย่อย) */
  baseCats: number;
  /** แมวที่เกินราคาห้องแต่ยังอยู่ในความจุ — ตัวเพิ่มที่คิดเงินเพิ่ม ไม่ใช่เกินความจุ */
  extraCats: number;
  /** ห้องนี้ถูกใช้เป็นส่วนหนึ่งของห้องเชื่อม (เช่น Mini Duo) — ชื่อห้องเชื่อมที่ยึดอยู่ */
  partOf?: string;
  /** ห้องเชื่อม: ทุกห้องในชุดเดียวกัน (ห้องแรก = ห้องหลักที่มีชื่อแมว) — ใช้บอกว่า "คู่กับ #n" */
  linkUnits?: { typeId: string; typeName: string; unit: number }[];
  /** ห้องเชื่อม (ห้องที่ไม่ใช่ห้องหลัก): แมวที่พักอยู่ในชุดนี้ — โชว์ชื่อในทุกห้องของชุด */
  linkStay?: BoardBooking[];
  /** ห้องปิดอยู่วันนี้ (ซ่อม/ใช้งานไม่ได้) — ไม่นับเป็นห้องว่าง */
  closed?: RoomClosure;
};

export type RoomBoard = {
  units: UnitState[];
  byType: {
    typeId: string;
    typeName: string;
    total: number;
    /** ห้องที่มีแมวอยู่ (นับเป็นห้อง ไม่ใช่จำนวนตัว) */
    occupied: number;
    /** ห้องที่ปิดอยู่ (ซ่อม/ใช้งานไม่ได้) */
    closed: number;
    free: number;
    cats: number;
    units: UnitState[];
  }[];
  totalUnits: number;
  occupied: number;
  closed: number;
  free: number;
  /** จำนวนแมวที่พักอยู่ทั้งหมดในวันนั้น */
  cats: number;
  isFull: boolean;
  turnovers: UnitState[];
  /** จองเกินจำนวนห้องที่มี — ต้องเห็นทันที ไม่ใช่ปล่อยให้ห้องหาย */
  overflow: BoardBooking[];
};

const isLive = (b: BoardBooking) => b.status !== "cancelled" && b.status !== "no_show";

/**
 * ห้องนี้จุแมวได้กี่ตัว — ใช้ค่าที่ร้านตั้งไว้เท่านั้น ไม่ระบุ = 1
 * ไม่เดาจากข้อความโฆษณา เพราะแต่ละร้านเขียนคนละแบบ เดาต่ำไปจะรับลูกค้าได้น้อยกว่าที่ทำได้จริง
 */
export function roomCapacity(type: { maxCats?: number }): number {
  return type.maxCats && type.maxCats > 0 ? Math.floor(type.maxCats) : 1;
}

/**
 * ราคาห้องคิดเป็นรายห้อง: ราคาห้องรวมแมวได้ `base` ตัว ตัวที่เกินคิดเพิ่มตัวละ `extraPrice`
 * อ่านจากข้อความเดียวกับที่โชว์ลูกค้า เช่น cats "1–2 แมว" + extra "แมวที่ 3 +50"
 */
export function roomPricing(type: {
  maxCats?: number;
  cats?: { th?: string };
  extra?: { th?: string };
  /** ตั้งเป็นตัวเลขในหน้าตั้งค่าห้อง — มีแล้วใช้แทนการอ่านจากข้อความ extra */
  includedCats?: number;
  extraCatPrice?: number;
}) {
  const cap = roomCapacity(type);
  const extraTxt = type.extra?.th || "";
  const nth = /(\d+)/.exec(extraTxt.replace(/\+\s*\d+/g, ""));
  const plus = /\+\s*(\d+)/.exec(extraTxt);
  const nums = (type.cats?.th || "").match(/\d+/g);
  const base = nth ? Math.max(1, Number(nth[1]) - 1) : nums ? Math.max(...nums.map(Number)) : cap;
  const fromText = { base: Math.min(base, cap), extraPrice: plus ? Number(plus[1]) : 0 };
  if (type.includedCats == null && type.extraCatPrice == null) return { cap, ...fromText };
  return {
    cap,
    base: Math.max(1, type.includedCats ?? fromText.base),
    extraPrice: Math.max(0, type.extraCatPrice ?? fromText.extraPrice),
  };
}

/** ค่าห้องต่อคืนเมื่อมีแมว n ตัวอยู่ห้องเดียวกัน */
export function roomNightPrice(price: number, pricing: { base: number; extraPrice: number }, n: number) {
  return price + Math.max(0, n - pricing.base) * pricing.extraPrice;
}

/** นอนอยู่ในคืนของวันนี้ไหม (วันเช็คเอาท์ไม่นับ — เขาออกเช้าวันนั้น) */
export function isStayingOn(b: BoardBooking, date: string): boolean {
  const ci = b.checkin || "";
  const co = b.checkout || "";
  if (!ci) return false;
  return ci <= date && (co ? date < co : date === ci);
}

export function isLeavingOn(b: BoardBooking, date: string): boolean {
  return !!b.checkout && b.checkout === date;
}

/** บ้านเดียวกัน ช่วงวันเดียวกัน = นอนห้องเดียวกันได้ */
const householdKey = (b: BoardBooking) =>
  [b.customerId || b.customerName, b.checkin || "", b.checkout || ""].join("|");

/** วันถัดไป (YYYY-MM-DD) */
function nextDay(d: string) {
  const x = new Date(`${d}T12:00:00`);
  x.setDate(x.getDate() + 1);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(
    x.getDate()
  ).padStart(2, "0")}`;
}

/** ช่วงคืนที่ใช้ห้อง [เข้า, ออก) — ไม่มีวันออก = คืนเดียว */
function stayRange(b: BoardBooking): [string, string] {
  const ci = b.checkin || "";
  const co = b.checkout && b.checkout > ci ? b.checkout : nextDay(ci);
  return [ci, co];
}

const overlaps = (a: [string, string], b: [string, string]) => a[0] < b[1] && b[0] < a[1];

/**
 * ช่วงใช้ห้อง + เวลามาส่ง/มารับ — ใช้ตัดสินว่าสองนัดลงห้องเดียวกันต่อกันได้ไหม
 * dayCare = ฝากรายวัน (เข้า-ออกวันเดียว) ใช้ห้องแค่กลางวัน ไม่ได้ค้างคืน
 */
export type TimeSlot = { range: [string, string]; dayCare?: boolean; inTime?: string; outTime?: string };

/** Day Care x มารับก่อน (หรือตรงกับ) เวลาที่ y มาส่ง ในวันเดียวกัน — รู้เวลาทั้งคู่เท่านั้น */
const doneBefore = (x: TimeSlot, y: TimeSlot) =>
  !!x.dayCare && !!x.outTime && !!y.inTime && y.range[0] === x.range[0] && x.outTime <= y.inTime;

/**
 * สองช่วงชนกันจริงไหม — คืนไม่ทับกัน = ไม่ชน (วันเช็คเอาท์รับต่อได้อยู่แล้ว)
 * วันที่มี Day Care: ถ้ากรอกเวลาไว้แล้วไม่ทับกัน (เช่น ฝากรายวัน 09:00–12:00 แล้วอีกบ้านเข้า 14:00)
 * ก็ลงคิวต่อกันในห้องเดียวได้ · ไม่รู้เวลาฝั่งใดฝั่งหนึ่ง = ถือว่าชนเหมือนเดิม
 */
export function slotsClash(a: TimeSlot, b: TimeSlot) {
  if (!overlaps(a.range, b.range)) return false;
  return !(doneBefore(a, b) || doneBefore(b, a));
}

const isSameDay = (b: { checkin?: string; checkout?: string }) => !!b.checkin && b.checkout === b.checkin;

/** ช่วงของนัดที่กำลังจะจอง (ยังไม่มีในระบบ) */
export function requestSlot(checkin: string, checkout: string, times?: { inTime?: string; outTime?: string }): TimeSlot {
  const dayCare = !!checkin && (!checkout || checkout <= checkin);
  const out = checkout && checkout > checkin ? checkout : nextDay(checkin);
  return { range: [checkin, out], dayCare, inTime: times?.inTime || undefined, outTime: times?.outTime || undefined };
}

const typeMatches = (b: BoardBooking, type: { id: string; name: string }) => {
  const r = (b.room || "").trim();
  return r === type.id || r === type.name;
};

type Occupant = {
  /** ห้องเดี่ยวที่ระบบจัดเอง (ไม่ได้ปักหมุด) — ย้ายหลบให้ห้องเชื่อมแบบผังห้องจริงได้ */
  segKey?: string;
  /** ปักหมุดเลขห้องไว้ — ย้ายหลบได้เป็นทางสุดท้ายเท่านั้น (และเฉพาะนัดที่ยังไม่ถึงวันเข้า) */
  pinned?: boolean;
  range: [string, string];
  hh: string;
  composite: boolean;
  /** ฝากรายวัน (เข้า-ออกวันเดียว) */
  dayCare?: boolean;
  /** เวลาที่ลูกค้าแจ้งว่าจะมาส่ง (วันแรก) / มารับ (วันสุดท้าย) — ไม่แจ้ง = ว่าง */
  inTime?: string;
  outTime?: string;
};

/** เวลาเข้า/ออกของช่วงนี้ — ช่วงย้ายห้องกลางทางไม่มีเวลา (ไม่รู้ว่าย้ายกี่โมง) */
type Timed = BoardBooking & { segIndex?: number; segCount?: number };
const inTimeOf = (p: Timed) => (!p.segIndex ? p.arrivalTime || undefined : undefined);
const outTimeOf = (p: Timed) =>
  (p.segIndex ?? 0) === (p.segCount ?? 1) - 1 ? p.pickupTime || undefined : undefined;

/**
 * ห้องนี้ต้องรับต่อวันเดียวกันแบบเสี่ยงไหม — มีบ้านอื่นออกวันที่เราเข้า หรือเข้าวันที่เราออก
 * ถ้าลูกค้าแจ้งเวลามารับแล้ว ถือว่าห้องว่างหลังเวลานั้น (ไม่เสี่ยง) เว้นแต่เรารู้ว่าจะมาส่งก่อนเวลานั้น
 */
function riskyTurn(o: Occupant, range: [string, string], inTime?: string, outTime?: string) {
  if (o.range[1] === range[0]) return !o.outTime || (!!inTime && inTime < o.outTime);
  if (o.range[0] === range[1]) return !o.inTime || !outTime || o.inTime < outTime;
  return false;
}

export type StayAssignment = {
  /** ห้องจริงที่นัดนี้ใช้ทั้งการเข้าพัก (ห้องเชื่อม = หลายห้อง ห้องแรกคือห้องหลัก) */
  units: { typeId: string; unit: number }[];
  /** ชื่อห้องเชื่อม ถ้าเป็นห้องเชื่อม */
  partOf?: string;
  /** id ห้องเชื่อม — ใช้ความจุของห้องเชื่อม (เช่น Cat Tower จุ 5) แทนห้องย่อยที่เป็นห้องหลัก */
  compositeId?: string;
};

const assignCacheMoves = new WeakMap<
  BoardBooking[],
  {
    key: string;
    result: { assign: Map<string, StayAssignment>; overflow: Set<string>; occ: Map<string, Occupant[]> };
  }
>();
const assignCache = new WeakMap<
  BoardBooking[],
  {
    key: string;
    result: { assign: Map<string, StayAssignment>; overflow: Set<string>; occ: Map<string, Occupant[]> };
  }
>();

/**
 * จัดห้องให้ "ทั้งการเข้าพัก" ไม่ใช่รายวัน — เข้าห้องไหนอยู่ห้องนั้นจนออก ไม่ย้ายแมวกลางคัน
 *
 * เมื่อก่อนจัดห้องใหม่ทุกวัน วันที่มีแมวออกจากห้อง #1 ระบบก็ขยับแมวที่ยังพักอยู่ไปห้องอื่น
 * ทั้งที่ความจริงน้องต้องอยู่ห้องเดิม ตอนนี้จัดครั้งเดียวต่อการเข้าพัก:
 * 1) ห้องที่ปักหมุดเลขไว้ได้ก่อนเสมอ
 * 2) ที่เหลือเรียงตามวันเข้า (มาก่อนได้ก่อน) แล้วหาห้องที่ว่าง "ตลอดทั้งช่วง"
 *    แมวบ้านเดียวกันช่วงเดียวกันนอนรวมห้องจนเต็มความจุ
 * 3) ไม่รู้ว่าลูกค้าจะมารับกี่โมง — เลี่ยงห้องที่มีบ้านอื่นออกวันเดียวกับที่เราเข้า (หรือเข้าวันที่เราออก)
 *    ถ้าบ้านเก่าแจ้งเวลามารับแล้ว ถือว่าห้องว่างหลังเวลานั้น (เว้นแต่บ้านใหม่แจ้งว่าจะมาส่งก่อน)
 *    ให้ห้องที่ว่างจริงทั้งวันก่อน ห้องรับต่อวันเดียวกันใช้เป็นทางเลือกสุดท้ายเมื่อไม่มีห้องอื่นแล้ว
 */
export function assignStays(
  rooms: BoardRoomType[],
  bookings: BoardBooking[],
  /** allowMoves = ลองย้ายนัดที่ยังไม่ถึงวันเข้าเพื่อเปิดทางให้ห้องเชื่อม — ใช้คำนวณข้อเสนอเท่านั้น ผังจริงไม่ย้ายเอง */
  opts: { allowMoves?: boolean } = {}
) {
  const allowMoves = !!opts.allowMoves;
  const cache = allowMoves ? assignCacheMoves : assignCache;
  const today = bangkokToday();
  // ร้านที่เปิด "จัดตามผังห้องจริง" — แมวที่เข้าพักแล้วห้ามย้าย นัดอนาคตย้ายหลบได้ (ร้านอื่นเหมือนเดิม)
  const realLayout = rooms.some((r) => r.composedOf?.some((c) => c.strict));
  const key = today + "/" + rooms
    .map((r) => `${r.id}:${r.count}:${r.maxCats || 1}:${(r.composedOf || []).map((c) => `${c.typeId}*${c.units}${c.strict ? "!" : ""}`).join("+")}:${(r.closures || []).map((c) => `${c.unit}@${c.from}-${c.to || ""}`).join("|")}`)
    .join(",");
  const cached = cache.get(bookings);
  if (cached && cached.key === key) return cached.result;

  const physical = rooms.filter((r) => (r.count || 0) > 0);
  const capOf = new Map(physical.map((r) => [r.id, Math.max(1, r.maxCats || 1)]));
  const occ = new Map<string, Occupant[]>(); // "typeId#unit" → ผู้ใช้ห้องตามช่วง
  const slot = (t: string, u: number) => `${t}#${u}`;
  const add = (t: string, u: number, o: Occupant) => {
    const k = slot(t, u);
    const list = occ.get(k);
    if (list) list.push(o);
    else occ.set(k, [o]);
  };
  // ห้องนี้รับบ้านนี้ได้ตลอดช่วงไหม (ว่าง หรือมีแต่บ้านเดียวกันและยังไม่เต็ม)
  const fits = (t: string, u: number, me: TimeSlot, hh: string, exclusive: boolean) => {
    const cap = capOf.get(t) || 1;
    let same = 0;
    for (const o of occ.get(slot(t, u)) || []) {
      if (!slotsClash(o, me)) continue;
      if (exclusive || o.composite || o.hh !== hh) return false;
      same++;
    }
    return same < cap;
  };
  // ห้องนี้มีบ้านอื่นออกวันที่เราเข้า หรือเข้าวันที่เราออก — ต้องเคลียร์ห้องรับต่อวันเดียวกัน
  // (ลูกค้าแจ้งเวลามารับแล้ว = ห้องว่างหลังเวลานั้น ไม่นับว่าเสี่ยง)
  const tight = (t: string, u: number, range: [string, string], hh: string, inTime?: string, outTime?: string) =>
    (occ.get(slot(t, u)) || []).some(
      (o) => o.hh !== hh && o.hh !== "__closed__" && riskyTurn(o, range, inTime, outTime)
    );

  const assign = new Map<string, StayAssignment>();
  const overflow = new Set<string>();

  const isFree = (t: string, u: number, me: TimeSlot) =>
    u >= 1 && u <= (physical.find((x) => x.id === t)?.count || 0) && !(occ.get(slot(t, u)) || []).some((o) => slotsClash(o, me));
  // ห้องเชื่อมแบบผังห้องจริง — คะแนน "ขายห้องนี้เดี่ยวแล้วห้องเชื่อมขายยากขึ้นแค่ไหน" ต่ำ = ดี
  const strictComps = rooms.filter((r) => r.composedOf?.some((c) => c.strict) && r.composedOf.length > 0);
  const packScore = (t: string, u: number, me: TimeSlot) => {
    let score = 0;
    for (const r of strictComps) {
      const comp = r.composedOf!;
      const mine = comp.find((p) => p.typeId === t);
      if (!mine) continue;
      if (comp.length > 1 && comp.every((p) => p.units === 1)) {
        if (comp.every((p) => p.typeId === t || isFree(p.typeId, u, me))) score += 1;
      } else if (mine.units > 1) {
        if (isFree(t, u - 1, me)) score += 1;
        if (isFree(t, u + 1, me)) score += 1;
      }
    }
    return score;
  };
  // ห้องเชื่อมหาชุดว่างไม่ได้ — ลองย้ายห้องเดี่ยวที่ระบบจัดเอง (ไม่ปักหมุด) ไปห้องอื่นแบบเดียวกันเพื่อเปิดทาง
  const tryClear = (cells: { typeId: string; unit: number }[], me: TimeSlot, allowPinned = false): boolean => {
    if (!allowMoves) return false;
    const removed: { typeId: string; unit: number; o: Occupant }[] = [];
    for (const c of cells) {
      for (const o of occ.get(slot(c.typeId, c.unit)) || []) {
        if (!slotsClash(o, me)) continue;
        if (!o.segKey || o.composite || (o.pinned && !allowPinned)) return false;
        removed.push({ ...c, o });
      }
    }
    if (removed.length === 0) return false;
    const take = (t: string, u: number, o: Occupant) => {
      const l = occ.get(slot(t, u));
      if (l) l.splice(l.indexOf(o), 1);
    };
    for (const r of removed) take(r.typeId, r.unit, r.o);
    const hold: Occupant = { ...me, hh: "__hold__", composite: true };
    for (const c of cells) add(c.typeId, c.unit, hold);
    const moved: { typeId: string; from: number; to: number; o: Occupant }[] = [];
    let ok = true;
    for (const r of removed) {
      const count = physical.find((x) => x.id === r.typeId)?.count || 0;
      let to = 0;
      // บ้านเดียวกันย้ายไปด้วยกันได้เฉพาะที่อยู่ห้องเดียวกันมาแต่แรก — จองแยกห้องห้ามจับรวม (ยกจาก Catcha #286)
      for (const m of moved)
        if (!to && m.typeId === r.typeId && m.from === r.unit && m.o.hh === r.o.hh && fits(r.typeId, m.to, r.o, r.o.hh, false)) to = m.to;
      let bestScore = Infinity;
      for (let v = 1; v <= count && !to; v++) {
        // ย้ายไปได้เฉพาะห้องที่ว่างจริงตลอดช่วง
        if (!isFree(r.typeId, v, r.o)) continue;
        const sc = packScore(r.typeId, v, r.o);
        if (sc < bestScore) {
          bestScore = sc;
          to = v;
        }
      }
      if (!to) {
        ok = false;
        break;
      }
      add(r.typeId, to, r.o);
      moved.push({ typeId: r.typeId, from: r.unit, to, o: r.o });
    }
    for (const c of cells) take(c.typeId, c.unit, hold);
    if (!ok) {
      for (const m of moved) take(m.typeId, m.to, m.o);
      for (const r of removed) add(r.typeId, r.unit, r.o);
      return false;
    }
    for (const m of moved) assign.set(m.o.segKey!, { units: [{ typeId: m.typeId, unit: m.to }] });
    return true;
  };
  const live: Piece[] = expandBySegments(
    bookings.filter((b) => b.service === "room" && isLive(b) && b.checkin)
  );

  // 0) ห้องที่ปิดอยู่ — กันไว้ก่อน ไม่ให้ระบบจัดแมวลงห้องนี้ในช่วงที่ปิด
  for (const t of physical) {
    for (const c of t.closures || []) {
      if (c.unit >= 1 && c.unit <= t.count) add(t.id, c.unit, { range: closureRange(c), hh: "__closed__", composite: true });
    }
  }

  // 1) ปักหมุด — ห้องเดี่ยวที่ระบุเลขห้องไว้
  const rest: Piece[] = [];
  for (const b of live) {
    const type = physical.find((t) => typeMatches(b, t));
    const u = b.roomUnit;
    if (type && u && u >= 1 && u <= type.count) {
      const notYet = realLayout && !!b.checkin && b.checkin > today && !b.segKey.includes("@");
      add(type.id, u, { segKey: notYet ? b.segKey : undefined, pinned: true, range: stayRange(b), hh: householdKey(b), composite: false, dayCare: isSameDay(b), inTime: inTimeOf(b), outTime: outTimeOf(b) });
      assign.set(b.segKey, { units: [{ typeId: type.id, unit: u }] });
    } else rest.push(b);
  }

  // 2) ที่เหลือ — มาก่อนได้ก่อน (เรียงวันเข้า แล้ว id เพื่อให้ผลเหมือนเดิมทุกครั้ง)
  const started = (b: Piece) => !!b.checkin && b.checkin <= today;
  rest.sort(
    (a, b) =>
      (realLayout ? Number(started(b)) - Number(started(a)) : 0) ||
      (a.checkin || "").localeCompare(b.checkin || "") ||
      a.segKey.localeCompare(b.segKey)
  );
  for (const b of rest) {
    const range = stayRange(b);
    const hh = householdKey(b);
    const inT = inTimeOf(b);
    const outT = outTimeOf(b);
    const dayCare = isSameDay(b);
    const me: TimeSlot = { range, dayCare, inTime: inT, outTime: outT };
    const type = physical.find((t) => typeMatches(b, t));
    if (type) {
      // แมวบ้านเดียวกันที่จัดไปแล้ว อยู่ห้องไหน → ลองห้องนั้นก่อน
      let picked = 0;
      for (let u = 1; u <= type.count && !picked; u++) {
        const hasHousemate = (occ.get(slot(type.id, u)) || []).some(
          (o) => o.hh === hh && overlaps(o.range, range)
        );
        if (hasHousemate && fits(type.id, u, me, hh, false)) picked = u;
      }
      // ห้องว่างจริงทั้งวันก่อน แล้วค่อยห้องที่ต้องรับต่อวันเดียวกัน
      // ร้านที่เปิด "จัดตามผังห้องจริง": ในกลุ่มเดียวกันเลือกห้องที่ไม่ขวางห้องเชื่อมก่อน (ร้านอื่นคะแนนเท่ากันหมด = แบบเดิม)
      if (!picked) {
        const ok = Array.from({ length: type.count }, (_, i) => i + 1).filter((u) => fits(type.id, u, me, hh, false));
        const best = (list: number[]) =>
          list.reduce((a, u) => (a && packScore(type.id, a, me) <= packScore(type.id, u, me) ? a : u), 0);
        picked = best(ok.filter((u) => !tight(type.id, u, range, hh, inT, outT))) || best(ok);
      }
      if (picked) {
        add(type.id, picked, { segKey: (realLayout && started(b)) || b.segKey.includes("@") ? undefined : b.segKey, range, hh, composite: false, dayCare, inTime: inT, outTime: outT });
        assign.set(b.segKey, { units: [{ typeId: type.id, unit: picked }] });
      } else overflow.add(b.segKey);
      continue;
    }

    const compType = rooms.find((t) => compositionOf(t.id, rooms) && typeMatches(b, t));
    const parts = compType ? compositionOf(compType.id, rooms) : undefined;
    if (!compType || !parts) continue;

    // ห้องเชื่อม — บ้านเดียวกันช่วงเดียวกันที่จองห้องเชื่อมนี้ไปแล้ว ใช้ชุดเดิม
    const mate = rest.find(
      (x) => x.segKey !== b.segKey && assign.has(x.segKey) && householdKey(x) === hh && typeMatches(x, compType)
    );
    if (mate) {
      assign.set(b.segKey, assign.get(mate.segKey)!);
      continue;
    }

    const claimed: { typeId: string; unit: number }[] = [];
    let ok = true;
    const strict = parts.some((p) => p.strict);
    if (strict && parts.length > 1 && parts.every((p) => p.units === 1)) {
      // ผังห้องจริง: ห้องซ้อนบน-ล่าง ทุกส่วนต้องเป็นเลขห้องเดียวกัน (ห้องที่ไม่ต้องรับต่อวันเดียวกันได้ก่อน)
      const maxU = Math.min(...parts.map((p) => physical.find((x) => x.id === p.typeId)?.count || 0));
      const cols: number[] = [];
      for (let u = 1; u <= maxU; u++) {
        if (parts.every((p) => fits(p.typeId, u, me, hh, true))) cols.push(u);
      }
      const colTight = (u: number) => parts.some((p) => tight(p.typeId, u, range, hh, inT, outT));
      let u = cols.find((c) => !colTight(c)) ?? cols[0];
      for (const allowPinned of [false, true]) {
        for (let c = 1; c <= maxU && !u; c++) {
          if (tryClear(parts.map((p) => ({ typeId: p.typeId, unit: c })), me, allowPinned)) u = c;
        }
      }
      if (!u) {
        overflow.add(b.segKey);
        continue;
      }
      claimed.push(...parts.map((p) => ({ typeId: p.typeId, unit: u })));
      for (const c of claimed) add(c.typeId, c.unit, { range, hh, composite: true, dayCare, inTime: inT, outTime: outT });
      assign.set(b.segKey, { units: claimed, partOf: compType.name, compositeId: compType.id });
      continue;
    }
    for (const part of parts) {
      const t = physical.find((x) => x.id === part.typeId);
      const free: number[] = [];
      for (let u = 1; u <= (t?.count || 0); u++) {
        if (
          !claimed.some((c) => c.typeId === part.typeId && c.unit === u) &&
          fits(part.typeId, u, me, hh, true)
        )
          free.push(u);
      }
      // ห้องเชื่อมต้องเป็นห้องติดกัน (เปิดทะลุถึงกันได้จริง) — ไม่มีชุดติดกันค่อยเอาที่ว่าง
      // ในแต่ละแบบ ห้องที่ไม่ต้องรับต่อวันเดียวกันได้ก่อน
      const isTight = (u: number) => tight(part.typeId, u, range, hh, inT, outT);
      const relaxed = free.filter((u) => !isTight(u)).concat(free.filter(isTight));
      let pick = relaxed.slice(0, part.units);
      if (part.units > 1) {
        let best: number[] | null = null;
        for (let i = 0; i + part.units - 1 < free.length; i++) {
          const w = free.slice(i, i + part.units);
          if (!w.every((u, j) => j === 0 || u === w[j - 1] + 1)) continue;
          if (!w.some(isTight)) {
            best = w;
            break;
          }
          best = best || w;
        }
        // ผังห้องจริง: ต้องเป็นห้องเลขติดกันเท่านั้น ไม่มีชุดติดกัน = ไม่มีห้อง
        if (best) pick = best;
        else if (strict) {
          // ไม่มีชุดติดกันว่าง — ย้ายห้องเดี่ยวหลบให้
          for (const allowPinned of [false, true]) {
            for (let st = 1; st + part.units - 1 <= (t?.count || 0) && !best; st++) {
              const w = Array.from({ length: part.units }, (_, j) => st + j);
              if (w.some((u) => claimed.some((c) => c.typeId === part.typeId && c.unit === u))) continue;
              if (tryClear(w.map((unit) => ({ typeId: part.typeId, unit })), me, allowPinned)) best = w;
            }
          }
          pick = best || [];
        }
      }
      if (pick.length < part.units) {
        ok = false;
        break;
      }
      claimed.push(...pick.map((unit) => ({ typeId: part.typeId, unit })));
    }
    if (!ok) {
      overflow.add(b.segKey);
      continue;
    }
    for (const c of claimed) add(c.typeId, c.unit, { range, hh, composite: true, dayCare, inTime: inT, outTime: outT });
    assign.set(b.segKey, { units: claimed, partOf: compType.name, compositeId: compType.id });
  }

  const result = { assign, overflow, occ };
  cache.set(bookings, { key, result });
  return result;
}

/**
 * สร้างผังห้องของวันหนึ่ง — อ่านจากการจัดห้องทั้งการเข้าพัก (assignStays)
 * แมวจึงอยู่ห้องเดิมทุกวันตั้งแต่เข้าจนออก
 * @param rooms ประเภทห้อง + จำนวนยูนิต + ความจุ (จาก config)
 * @param bookings นัดทั้งหมด (กรอง service/ยกเลิก ให้เองข้างใน)
 */
export function buildRoomBoard(
  rooms: BoardRoomType[],
  bookings: BoardBooking[],
  date: string
): RoomBoard {
  const { assign, overflow: overflowIds } = assignStays(rooms, bookings);
  // ช่วงย่อยของนัดที่ย้ายห้อง — จัดห้องตามช่วง แต่ใส่ "นัดจริง" ลงผัง (กดเปิดแก้ไขได้ตามเดิม)
  const origOf = new Map(bookings.map((b) => [b.id, b]));
  const relevant = expandBySegments(
    bookings.filter((b) => b.service === "room" && isLive(b))
  ).filter((p) => isStayingOn(p, date) || isLeavingOn(p, date));

  const units: UnitState[] = [];
  const byType: RoomBoard["byType"] = [];
  const overflow: BoardBooking[] = [];

  const physical = rooms.filter((r) => (r.count || 0) > 0);
  const unitsByType = new Map<string, UnitState[]>();
  for (const type of physical) {
    const count = Math.max(0, type.count || 0);
    const capacity = Math.max(1, type.maxCats || 1);
    const baseCats = Math.min(capacity, Math.max(1, type.baseCats || capacity));
    const typeUnits: UnitState[] = Array.from({ length: count }, (_, i) => ({
      typeId: type.id,
      typeName: type.name,
      unit: i + 1,
      capacity,
      staying: [],
      leaving: [],
      arriving: false,
      turnover: false,
      overCapacity: false,
      baseCats,
      extraCats: 0,
      closed: closureOn(type.closures, i + 1, date),
    }));
    unitsByType.set(type.id, typeUnits);
    units.push(...typeUnits);
  }

  const sorted = [...relevant].sort((a, b) => a.segKey.localeCompare(b.segKey));
  for (const p of sorted) {
    const b = origOf.get(p.id) || p;
    const a = assign.get(p.segKey);
    if (!a || overflowIds.has(p.segKey)) {
      if (overflowIds.has(p.segKey) && !overflow.includes(b)) overflow.push(b);
      continue;
    }
    const leaving = isLeavingOn(p, date);
    const [first, ...others] = a.units;
    const host = unitsByType.get(first.typeId)?.[first.unit - 1];
    if (!host) continue;
    if (leaving) host.leaving.push(b);
    else {
      host.staying.push(b);
      if (p.checkin === date) host.arriving = true;
      // ห้องเชื่อม: ห้องที่เปิดทะลุถูกยึดไว้ด้วยตลอดการเข้าพัก
      if (a.partOf) {
        host.partOf = a.partOf;
        // แมวทั้งบ้านนอนห้องเชื่อม (เช่น Cat Tower = S+M) — เทียบกับความจุห้องเชื่อม ไม่ใช่ห้อง S ห้องเดียว
        const comp = rooms.find((r) => r.id === a.compositeId);
        if (comp) {
          host.capacity = Math.max(1, comp.maxCats || 1);
          host.baseCats = Math.min(host.capacity, Math.max(1, comp.baseCats || host.capacity));
        }
        const nameOf = (id: string) => rooms.find((r) => r.id === id)?.name || id;
        const linkUnits = a.units.map((x) => ({ typeId: x.typeId, typeName: nameOf(x.typeId), unit: x.unit }));
        host.linkUnits = linkUnits;
        for (const o of others) {
          const u = unitsByType.get(o.typeId)?.[o.unit - 1];
          if (u) {
            u.partOf = a.partOf;
            u.linkUnits = linkUnits;
            // ใช้ array เดียวกับห้องหลัก — แมวตัวต่อๆ ไปของบ้านเดียวกันจะตามมาเอง
            u.linkStay = host.staying;
          }
        }
      }
    }
  }

  for (const type of physical) {
    const typeUnits = unitsByType.get(type.id) || [];
    for (const s of typeUnits) {
      // ห้องย่อยของห้องเชื่อมที่มีคนออกวันนี้ก็ต้องรับต่อเหมือนกัน
      s.turnover = s.leaving.length > 0 && (s.staying.length > 0 || !!s.partOf);
      // คนที่ออกวันนี้ต่างบ้านกันไม่ได้อยู่พร้อมกัน (ออกเช้า/Day Care ที่กรอกเวลาต่อคิวกัน) — นับทีละบ้าน
      const leavingByHousehold = new Map<string, number>();
      for (const x of s.leaving) leavingByHousehold.set(householdKey(x), (leavingByHousehold.get(householdKey(x)) || 0) + 1);
      const leavingMax = Math.max(0, ...leavingByHousehold.values());
      s.overCapacity = s.staying.length > s.capacity || leavingMax > s.capacity;
      s.extraCats = s.overCapacity ? 0 : Math.max(0, s.staying.length - s.baseCats);
    }
    // ห้องที่ถูกห้องเชื่อมยึดไว้ ถือว่าไม่ว่าง แม้แถวนั้นจะไม่มีชื่อแมว
    const occupied = typeUnits.filter((s) => s.staying.length > 0 || s.partOf).length;
    // ห้องปิดที่ยังมีแมวค้างอยู่ (ปักหมุดไว้ก่อนปิด) นับเป็นห้องที่ใช้อยู่ ไม่นับซ้ำ
    const closed = typeUnits.filter((s) => s.closed && !(s.staying.length > 0 || s.partOf)).length;
    byType.push({
      typeId: type.id,
      typeName: type.name,
      total: type.count || 0,
      occupied,
      closed,
      free: (type.count || 0) - occupied - closed,
      cats: typeUnits.reduce((n, s) => n + s.staying.length, 0),
      units: typeUnits,
    });
  }

  const totalUnits = units.length;
  const occupied = units.filter((s) => s.staying.length > 0 || s.partOf).length;
  const closed = units.filter((s) => s.closed && !(s.staying.length > 0 || s.partOf)).length;
  return {
    units,
    byType,
    totalUnits,
    occupied,
    closed,
    free: totalUnits - occupied - closed,
    cats: units.reduce((n, s) => n + s.staying.length, 0),
    isFull: totalUnits > 0 && occupied + closed >= totalUnits,
    turnovers: units.filter((s) => s.turnover),
    overflow,
  };
}

/**
 * ห้องประเภทนี้ว่างพอสำหรับช่วงวันที่ขอไหม — เช็คทุกคืนตั้งแต่เข้าถึงก่อนออก
 * คืนคืนที่แน่นที่สุดกลับไปด้วย จะได้บอกได้ว่าติดวันไหน
 */
export function typeAvailability(
  rooms: BoardRoomType[],
  bookings: BoardBooking[],
  typeId: string,
  checkin: string,
  checkout: string,
  ignoreBookingId?: string,
  /** เวลามาส่ง/มารับของนัดที่กำลังจอง — มีแล้วห้องที่ Day Care ใช้เสร็จก่อนก็นับเป็นว่าง */
  times?: { inTime?: string; outTime?: string }
): { free: number; total: number; tightestDate: string } {
  const type = rooms.find((r) => r.id === typeId);
  const parts = compositionOf(typeId, rooms);
  const pool = ignoreBookingId ? bookings.filter((b) => b.id !== ignoreBookingId) : bookings;

  // ห้องเชื่อมขายได้กี่ชุด = ห้องจริงที่ว่างหารด้วยจำนวนห้องที่ต้องใช้ (ส่วนประกอบที่ตึงที่สุด)
  const strict = !!parts?.some((p) => p.strict);
  const unitFree = (s: UnitState | undefined) => !!s && s.staying.length === 0 && !s.partOf && !s.closed;
  const totalFor = (board: RoomBoard | null) => {
    if (!parts) return type?.count || 0;
    if (strict && parts.length > 1 && parts.every((p) => p.units === 1)) {
      // ห้องซ้อนบน-ล่าง: นับเฉพาะเลขห้องที่ว่างครบทุกชั้น
      const maxU = Math.min(...parts.map((p) => rooms.find((r) => r.id === p.typeId)?.count || 0));
      if (!board) return Math.max(0, maxU);
      let n = 0;
      for (let u = 1; u <= maxU; u++) {
        if (parts.every((p) => unitFree(board.byType.find((x) => x.typeId === p.typeId)?.units[u - 1]))) n++;
      }
      return n;
    }
    return Math.min(
      ...parts.map((p) => {
        const t = board
          ? board.byType.find((x) => x.typeId === p.typeId)
          : undefined;
        const avail = board
          ? t?.free ?? 0
          : rooms.find((r) => r.id === p.typeId)?.count || 0;
        if (!strict || !board || p.units <= 1 || !t) return Math.floor(avail / p.units);
        // ผังห้องจริง: นับชุดห้องว่างที่อยู่ติดกันจริง (ว่าง #4 กับ #6 ไม่นับเป็น 1 ชุด)
        let sets = 0;
        let run = 0;
        for (const s of t.units) {
          if (unitFree(s)) run++;
          else {
            sets += Math.floor(run / p.units);
            run = 0;
          }
        }
        return sets + Math.floor(run / p.units);
      })
    );
  };

  const total = totalFor(null);
  let free = total;
  let tightestDate = checkin;
  const me = requestSlot(checkin, checkout, times);
  const occ = parts ? null : assignStays(rooms, pool).occ;
  const nights = nightsBetween(checkin, checkout);
  for (const d of nights) {
    // ห้องเดี่ยว: นับห้องที่ไม่มีใครชนในคืนนี้ — Day Care ที่กรอกเวลาไว้ไม่ทับกัน ลงคิวต่อกันได้
    const meTonight: TimeSlot = {
      range: [d, nextDay(d)],
      dayCare: me.dayCare,
      inTime: d === checkin ? me.inTime : undefined,
      outTime: d === nights[nights.length - 1] ? me.outTime : undefined,
    };
    const f = parts
      ? totalFor(buildRoomBoard(rooms, pool, d))
      : Array.from({ length: type?.count || 0 }, (_, i) => i + 1).filter(
          (u) => !(occ!.get(`${typeId}#${u}`) || []).some((o) => slotsClash(o, meTonight))
        ).length;
    if (f < free) {
      free = f;
      tightestDate = d;
    }
  }
  if (parts && strict && total > 0) {
    // ผังห้องจริง: ลองจองหลอกทีละห้องดูว่าจัดได้จริงกี่ห้อง (ระบบย้ายห้องเดี่ยวหลบให้ได้)
    const base = assignStays(rooms, pool, { allowMoves: true }).overflow.size;
    let sim = 0;
    for (let k = 1; k <= total; k++) {
      const probes: BoardBooking[] = Array.from({ length: k }, (_, i) => ({
        id: `__probe${i}`,
        catName: "",
        customerName: `__probe${i}`,
        service: "room",
        room: typeId,
        checkin,
        checkout,
        arrivalTime: times?.inTime,
        pickupTime: times?.outTime,
      }));
      if (assignStays(rooms, [...pool, ...probes], { allowMoves: true }).overflow.size > base) break;
      sim = k;
    }
    free = sim;
  }
  return { free, total, tightestDate };
}

/**
 * เลขห้องจริง (unit) ของประเภทนี้ที่ว่างตลอดทั้งช่วงที่ขอ — ไว้ให้พนักงานเลือกห้องตรงๆ
 * ตอนจอง (เฉพาะห้องเดี่ยว ไม่ใช่ห้องเชื่อม เพราะห้องเชื่อมไม่มีเลขห้องของตัวเอง)
 * เรียงห้องที่ว่างจริงทั้งวันก่อน ห้องที่ต้องรับต่อวันเดียวกัน (turnoverUnitsForRange) ไว้ท้าย
 */
export function freeUnitsForRange(
  rooms: BoardRoomType[],
  bookings: BoardBooking[],
  typeId: string,
  checkin: string,
  checkout: string,
  ignoreBookingId?: string,
  /** เวลามาส่ง/มารับของนัดที่กำลังจอง — ใช้ตัดสินว่าต่อคิวกับ Day Care ในวันเดียวกันได้ไหม */
  times?: { inTime?: string; outTime?: string }
): number[] {
  const type = rooms.find((r) => r.id === typeId);
  if (!type || compositionOf(typeId, rooms)) return [];
  const pool = ignoreBookingId ? bookings.filter((b) => b.id !== ignoreBookingId) : bookings;
  if (!checkin)
    return Array.from({ length: type.count || 0 }, (_, i) => i + 1).filter((u) => !closureOn(type.closures, u, checkin));

  // ห้องที่ไม่มีใคร (รวมห้องปิด/ห้องที่ห้องเชื่อมยึดไว้) ชนกับช่วงที่ขอเลย
  const { occ } = assignStays(rooms, pool);
  const me = requestSlot(checkin, checkout, times);
  const free = Array.from({ length: type.count || 0 }, (_, i) => i + 1).filter(
    (u) => !(occ.get(`${typeId}#${u}`) || []).some((o) => slotsClash(o, me))
  );
  // ว่างทั้งวัน → ว่างหลังเวลาที่แจ้ง → รับต่อแบบไม่รู้เวลา
  const turn = turnoverUnitsForRange(rooms, pool, typeId, checkin, checkout, undefined, times);
  const rank = (u: number) => (!turn.has(u) ? 0 : turn.get(u) ? 1 : 2);
  return free.sort((a, b) => rank(a) - rank(b) || a - b);
}

/**
 * เลขห้องของประเภทนี้ที่มีบ้านอื่นออกวันที่เราเข้า หรือเข้าวันที่เราออก (ต้องรับต่อวันเดียวกัน)
 * ค่าใน Map = เวลาที่ห้องว่าง ("" = ลูกค้ายังไม่แจ้งเวลามารับ → ควรเป็นทางเลือกสุดท้าย)
 * ห้องที่บ้านเก่าแจ้งเวลามารับแล้ว ถือว่าว่างหลังเวลานั้น
 */
export function turnoverUnitsForRange(
  rooms: BoardRoomType[],
  bookings: BoardBooking[],
  typeId: string,
  checkin: string,
  checkout: string,
  ignoreBookingId?: string,
  times?: { inTime?: string; outTime?: string }
): Map<number, string> {
  const units = new Map<number, string>();
  if (!checkin) return units;
  const pool = ignoreBookingId ? bookings.filter((b) => b.id !== ignoreBookingId) : bookings;
  const { assign } = assignStays(rooms, pool);
  const me = requestSlot(checkin, checkout, times);
  const out = me.range[1];
  for (const p of expandBySegments(pool.filter((b) => b.service === "room" && isLive(b) && b.checkin))) {
    const [ci, co] = stayRange(p);
    const them: TimeSlot = { range: [ci, co], dayCare: isSameDay(p), inTime: inTimeOf(p), outTime: outTimeOf(p) };
    // ออกวันที่เราเข้า → ว่างหลังเวลามารับ · เข้าวันที่เราออก → เราต้องออกก่อนเขามา (นับว่ายังไม่รู้เวลา)
    // Day Care วันเดียวกันที่กรอกเวลาต่อคิวกันได้ → เขามาก่อน = ว่างหลังเวลาเขามารับ · เรามาก่อน = รับต่อ
    const after =
      co === checkin
        ? outTimeOf(p) || ""
        : ci === out
          ? ""
          : overlaps(them.range, me.range) && !slotsClash(them, me)
            ? doneBefore(them, me)
              ? them.outTime || ""
              : ""
            : null;
    if (after === null) continue;
    for (const u of assign.get(p.segKey)?.units || []) {
      if (u.typeId !== typeId) continue;
      const prev = units.get(u.unit);
      // หลายบ้านในห้องเดียว — เอาเวลาช้าสุด ไม่รู้เวลาสักบ้าน = ไม่รู้
      units.set(u.unit, prev === "" || after === "" ? "" : prev && prev > after ? prev : after);
    }
  }
  return units;
}

/** ป้ายต่อท้ายปุ่มเลือกห้อง — "" = ห้องว่างทั้งวัน */
export function turnoverLabel(turn: Map<number, string> | undefined, unit: number) {
  if (!turn?.has(unit)) return "";
  const t = turn.get(unit);
  return t ? `ว่างหลัง ${t} น.` : "รับต่อ";
}

/** คืนที่ต้องใช้ห้องจริง — วันเช็คเอาท์ไม่นับ (พัก 27→29 = ใช้ห้องคืน 27 กับ 28) */
export function nightsBetween(checkin: string, checkout: string): string[] {
  if (!checkin) return [];
  if (!checkout || checkout <= checkin) return [checkin];
  const out: string[] = [];
  const d = new Date(`${checkin}T12:00:00`);
  const end = new Date(`${checkout}T12:00:00`);
  while (d < end) {
    out.push(
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
        d.getDate()
      ).padStart(2, "0")}`
    );
    d.setDate(d.getDate() + 1);
  }
  return out;
}

export type RoomMove = {
  bookingId: string;
  catName: string;
  customerName: string;
  typeId: string;
  typeName: string;
  from: number;
  to: number;
  checkin?: string;
};

/**
 * ข้อเสนอย้ายห้อง — ห้องเชื่อม (Duo / Cat Tower) จองไว้แต่ไม่มีชุดห้องว่าง
 * แต่ถ้าย้ายนัดที่ยังไม่ถึงวันเข้าไปห้องอื่นแบบเดียวกันจะได้ห้อง → ให้ร้านเห็นแล้วกดย้ายเอง
 * กดย้าย = ปักหมุดเลขห้องใหม่ให้นัดในรายการ (moves) ระบบไม่ย้ายเองเงียบๆ
 * คืน null ถ้าไม่มีอะไรต้องย้าย หรือย้ายแล้วก็ไม่ช่วย
 */
export function suggestRoomMoves(
  rooms: BoardRoomType[],
  bookings: BoardBooking[]
): { moves: RoomMove[]; fixes: BoardBooking[] } | null {
  const base = assignStays(rooms, bookings);
  if (base.overflow.size === 0) return null;
  const plan = assignStays(rooms, bookings, { allowMoves: true });
  if (plan.overflow.size >= base.overflow.size) return null;
  const byId = new Map(bookings.map((b) => [b.id, b]));
  const typeName = (id: string) => rooms.find((r) => r.id === id)?.name || id;
  const moves: RoomMove[] = [];
  for (const [segKey, a] of plan.assign) {
    if (a.partOf || a.units.length !== 1 || segKey.includes("@")) continue;
    const before = base.assign.get(segKey);
    const b = byId.get(segKey);
    if (!b || !before || before.units.length !== 1) continue;
    const [p] = a.units;
    const [q] = before.units;
    if (p.typeId !== q.typeId || p.unit === q.unit) continue;
    moves.push({
      bookingId: b.id,
      catName: b.catName,
      customerName: b.customerName,
      typeId: p.typeId,
      typeName: typeName(p.typeId),
      from: q.unit,
      to: p.unit,
      checkin: b.checkin,
    });
  }
  if (moves.length === 0) return null;
  // ตรวจว่าปักหมุดตามนี้แล้ว (ไม่ย้ายอัตโนมัติ) ห้องเชื่อมได้ห้องจริง
  const moved = new Map(moves.map((m) => [m.bookingId, m.to]));
  const after = assignStays(
    rooms,
    bookings.map((b) => (moved.has(b.id) ? { ...b, roomUnit: moved.get(b.id) } : b))
  );
  if (after.overflow.size >= base.overflow.size) return null;
  const fixes = bookings.filter((b) => {
    const k = [...base.overflow].some((s) => s === b.id || s.startsWith(`${b.id}@`));
    return k && ![...after.overflow].some((s) => s === b.id || s.startsWith(`${b.id}@`));
  });
  moves.sort((x, y) => (x.checkin || "").localeCompare(y.checkin || "") || x.catName.localeCompare(y.catName));
  return { moves, fixes };
}

export type NearestUnitSet = {
  /** ชุดห้องที่ใกล้ว่างที่สุด เช่น "#2+#3" (Cat Tower = "#2" บน+ล่าง) */
  label: string;
  /** จำนวนคืนที่ยังติดคนอื่นอยู่ */
  blockedNights: number;
  /** ใครยึดห้องไว้ คืนไหนบ้าง */
  blockers: { unitLabel: string; names: string[]; nights: string[] }[];
};

/**
 * การ์ด "เกินห้อง": ลองทุกชุดห้องที่นัดนี้ใช้ได้ (ห้องเดี่ยว / Cat Tower เลขเดียวกัน / Duo เลขติดกัน)
 * ดูทุกคืนจากผังของบ้านอื่น แล้วเลือกชุดที่ติดคนอื่นน้อยคืนที่สุด — จะได้รู้ว่าต้องย้ายใครหรือเลื่อนวันไหน
 */
export function nearestUnitSet(
  rooms: BoardRoomType[],
  bookings: BoardBooking[],
  household: BoardBooking[]
): NearestUnitSet | null {
  const first = household[0];
  if (!first?.checkin) return null;
  const roomId = first.room || "";
  // เปิดเองต่อร้าน: ใช้เฉพาะร้านที่ตั้ง "จัดตามผังห้องจริง" (strict) ไว้
  if (!rooms.some((r) => r.composedOf?.some((c) => c.strict))) return null;
  const parts = compositionOf(roomId, rooms);
  if (parts && !parts.some((p) => p.strict)) return null;
  const countOf = (id: string) => rooms.find((r) => r.id === id)?.count || 0;
  const nameOf = (id: string) => rooms.find((r) => r.id === id)?.name || id;

  type Cand = { label: string; units: { typeId: string; unit: number }[] };
  const cands: Cand[] = [];
  if (!parts) {
    for (let u = 1; u <= countOf(roomId); u++) cands.push({ label: `#${u}`, units: [{ typeId: roomId, unit: u }] });
  } else if (parts.length > 1 && parts.every((p) => p.units === 1)) {
    const maxU = Math.min(...parts.map((p) => countOf(p.typeId)));
    for (let u = 1; u <= maxU; u++) cands.push({ label: `#${u}`, units: parts.map((p) => ({ typeId: p.typeId, unit: u })) });
  } else if (parts.length === 1) {
    const p = parts[0];
    for (let st = 1; st + p.units - 1 <= countOf(p.typeId); st++) {
      const us = Array.from({ length: p.units }, (_, j) => st + j);
      cands.push({ label: us.map((u) => `#${u}`).join("+"), units: us.map((unit) => ({ typeId: p.typeId, unit })) });
    }
  }
  if (cands.length === 0) return null;

  const ids = new Set(household.map((b) => b.id));
  const pool = bookings.filter((b) => !ids.has(b.id));
  const nights = nightsBetween(first.checkin, first.checkout || "");
  const boards = nights.map((d) => ({ d, board: buildRoomBoard(rooms, pool, d) }));
  const multiType = new Set(cands[0].units.map((x) => x.typeId)).size > 1;

  let best: NearestUnitSet | null = null;
  for (const c of cands) {
    const blockers = new Map<string, { unitLabel: string; names: Set<string>; nights: string[] }>();
    let blockedNights = 0;
    for (const { d, board } of boards) {
      let blocked = false;
      for (const x of c.units) {
        const s = board.byType.find((t) => t.typeId === x.typeId)?.units[x.unit - 1];
        if (!s) continue;
        const who = s.staying.length > 0 ? s.staying : s.linkStay || [];
        if (!who.length && !s.partOf && !s.closed) continue;
        blocked = true;
        const unitLabel = multiType ? `${nameOf(x.typeId)} #${x.unit}` : `#${x.unit}`;
        const k = `${x.typeId}#${x.unit}`;
        const e = blockers.get(k) || { unitLabel, names: new Set<string>(), nights: [] };
        if (who.length) who.forEach((w) => e.names.add(w.catName));
        else if (s.closed) e.names.add(`ปิด${s.closed.reason ? ` ${s.closed.reason}` : ""}`);
        if (!e.nights.includes(d)) e.nights.push(d);
        blockers.set(k, e);
      }
      if (blocked) blockedNights++;
    }
    if (!best || blockedNights < best.blockedNights) {
      best = {
        label: c.label,
        blockedNights,
        blockers: [...blockers.values()].map((e) => ({ unitLabel: e.unitLabel, names: [...e.names], nights: e.nights })),
      };
    }
  }
  return best;
}

/** "30/12–2/1" — ช่วงคืนแบบสั้น */
export function shortNightRange(nights: string[]) {
  if (!nights.length) return "";
  const f = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
  const a = f(nights[0]);
  const b = f(nights[nights.length - 1]);
  return a === b ? a : `${a}–${b}`;
}
