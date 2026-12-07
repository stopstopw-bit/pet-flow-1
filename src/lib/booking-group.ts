/**
 * รวมนัดของ "บ้านเดียวกัน นัดเดียวกัน" เข้าเป็นกลุ่มเดียว
 *
 * ระบบเก็บนัดเป็น 1 แถวต่อ 1 ตัว (เพราะแต่ละตัวมีประวัติ/บริการของตัวเอง)
 * แต่เวลาแสดงผลและตอนคิดเงิน เจ้าของคนเดียวพาแมวมา 7 ตัวในวันเดียว
 * ควรเห็นเป็น "1 นัด 7 ตัว" และออกบิลใบเดียว
 *
 * คนละวัน / คนละบริการ = คนละกลุ่มเสมอ (ตรงตามที่ร้านใช้งานจริง:
 * ถ้าแยกวันกันมา ก็ลงนัดตามชื่อแมวที่มาวันนั้น)
 */

export type GroupableBooking = {
  id: string;
  customerId?: string;
  customerName: string;
  catName: string;
  service?: string;
  date?: string;
  time?: string;
  checkin?: string;
  checkout?: string;
  status?: string;
  /** เวลาที่ลงนัด (ISO) — ใช้ดูว่าอาบน้ำถูกเพิ่มหลังออกบิลค่าห้องไปแล้วหรือไม่ */
  createdAt?: string;
};

export type GroupOptions = {
  /**
   * อาบน้ำ: รวมทั้งบ้านในวันเดียวกันแม้คนละรอบเวลา — สล็อตรับทีละตัว แมว 3 ตัวของบ้านเดียวกัน
   * จึงได้คนละเวลา แต่ยังควรออกบิลใบเดียว (ตารางนัดยังแยกตามเวลาเหมือนเดิม)
   */
  groomByDay?: boolean;
};

/** กุญแจจัดกลุ่ม — ลูกค้าคนเดียวกัน บริการเดียวกัน และช่วงเวลาตรงกันทุกช่อง */
export function bookingGroupKey(b: GroupableBooking, opts: GroupOptions = {}) {
  const ignoreTime = opts.groomByDay && b.service === "groom";
  return [
    b.customerId || b.customerName,
    b.service || "",
    b.date || "",
    ignoreTime ? "" : b.time || "",
    b.checkin || "",
    b.checkout || "",
  ].join("|");
}

/** จัดกลุ่มโดยคงลำดับเดิมของรายการแรกในแต่ละกลุ่มไว้ */
export function groupBookings<T extends GroupableBooking>(
  list: T[],
  opts: GroupOptions = {}
): T[][] {
  const groups = new Map<string, T[]>();
  for (const b of list) {
    const k = bookingGroupKey(b, opts);
    const arr = groups.get(k);
    if (arr) arr.push(b);
    else groups.set(k, [b]);
  }
  return Array.from(groups.values());
}

/** ชื่อแมวทุกตัวในกลุ่ม เช่น "ลาล่า, บาซ่า, ซิมบ้า" */
export function groupCatNames(group: GroupableBooking[]) {
  // ตัวเดียวกันมีทั้งนัดเข้าพักและอาบน้ำก่อนกลับได้ (กลุ่มบิล) — ชื่อไม่ซ้ำ
  return Array.from(new Set(group.map((b) => b.catName))).join(", ");
}

/**
 * จัดกลุ่มตอน "ออกบิล" — เหมือน groupBookings แบบอาบน้ำรวมทั้งวัน
 * แต่อาบน้ำก่อนกลับ (อาบระหว่างพัก) ไปอยู่กลุ่มเดียวกับการเข้าพักครั้งนั้น → บิลใบเดียวกับค่าห้อง
 */
export function groupForBilling<T extends GroupableBooking>(
  list: T[],
  /** อาบก่อนกลับที่ต้องออกบิลแยก (ค่าห้องปิดบิลไปแล้ว) — ดู separateBathIds */
  separate?: Set<string>
): T[][] {
  const inStay = new Map<string, T>();
  for (const b of list) {
    if (separate?.has(b.id)) continue;
    const stay = stayForGroom(b, list);
    if (stay) inStay.set(b.id, stay);
  }
  const out = groupBookings(
    list.filter((b) => !inStay.has(b.id)),
    { groomByDay: true }
  );
  for (const [id, stay] of inStay) {
    const g = out.find((x) => x.some((y) => y.id === stay.id));
    const b = list.find((x) => x.id === id)!;
    if (g) g.push(b);
    else out.push([b]);
  }
  return out;
}

const isLive = (b: GroupableBooking) => b.status !== "cancelled" && b.status !== "no_show";

/**
 * นัดอาบน้ำที่อยู่ระหว่างการเข้าพักของน้องตัวเดียวกัน (ปกติคืออาบวันออกก่อนกลับบ้าน)
 * → คืนนัดเข้าพักที่มันเป็นส่วนหนึ่ง ใช้รวมบิล/การ์ดเป็นนัดเดียว และไม่ส่งยืนยันนัดอาบน้ำแยก
 * (ลูกค้าไม่ต้องพาน้องมา น้องอยู่ที่ร้านอยู่แล้ว) · คิวอาบน้ำยังเป็นนัดของตัวเองเพื่อกันเวลาช่าง
 */
export function stayForGroom<T extends GroupableBooking>(b: T, list: T[]): T | undefined {
  if (b.service !== "groom" || !b.date || !isLive(b)) return undefined;
  const d = b.date.slice(0, 10);
  const who = b.customerId || b.customerName;
  return list.find(
    (s) =>
      s.service === "room" &&
      isLive(s) &&
      (s.customerId || s.customerName) === who &&
      s.catName === b.catName &&
      !!s.checkin &&
      s.checkin.slice(0, 10) <= d &&
      d <= (s.checkout || s.checkin).slice(0, 10)
  );
}

/** บิลแบบย่อที่ใช้ตัดสินว่าอาบน้ำก่อนกลับต้องออกบิลแยกไหม */
export type BathBillLike = {
  bookingId?: string;
  status?: string;
  createdAt?: string;
  deletedAt?: string;
  items?: { kind?: string; qty?: number; label?: string }[];
};

/**
 * อาบก่อนกลับที่ "ออกบิลแยก" จากค่าห้อง
 *
 * ปกติอาบระหว่างพักรวมบิลเดียวกับค่าห้อง แต่ถ้าบิลค่าห้องจ่ายจบ (ปิดบิล) ไปแล้ว
 * แล้วร้านเพิ่มอาบน้ำทีหลัง บิลเดิมแก้ไม่ได้ → อาบน้ำที่เพิ่มต้องออกบิลใหม่ของตัวเอง
 * เปิดรายร้านที่ automation.bathSeparateBill (ไม่มีค่า = ปิด → รวมบิลค่าห้องเสมอเหมือนเดิม)
 * (เมื่อก่อนกดออกบิลจากนัดอาบน้ำ ระบบดึงไปรวมกับค่าห้องแล้วขึ้น "ชำระแล้ว" ออกบิลไม่ได้)
 *
 * นับว่าแยกเมื่อ:
 * - นัดอาบน้ำนั้นมีบิลผูกของตัวเองอยู่แล้ว (บิลที่ไม่มีค่าห้อง) หรือ
 * - บิลของการเข้าพักครั้งนั้นจ่ายจบหมดแล้ว (ไม่มีบิลค้าง) + นัดอาบน้ำถูกลงหลังบิลนั้นออก
 *   + บิลเดิมมีรายการอาบน้ำไม่ครบจำนวนนัดอาบ (ถ้าครบแปลว่าพนักงานใส่ค่าอาบในบิลแล้ว)
 */
export function separateBathIds<T extends GroupableBooking>(list: T[], bills: BathBillLike[]): Set<string> {
  const out = new Set<string>();
  const live = bills.filter((i) => !i.deletedAt && i.bookingId);
  // บิลที่ผูกกับนัดอาบน้ำเองและไม่มีค่าห้อง = บิลอาบน้ำแยก (บิลรวมค่าห้องผูกกับนัดไหนก็ยังนับรวม)
  const ownBill = new Set(
    live.filter((i) => !(i.items || []).some((it) => it.kind === "room")).map((i) => i.bookingId as string)
  );
  for (const group of groupForBilling(list)) {
    const baths = group.filter((b) => b.service !== "room" && !!stayForGroom(b, list));
    if (baths.length === 0) continue;
    for (const b of baths) if (ownBill.has(b.id)) out.add(b.id);
    const rest = baths.filter((b) => !out.has(b.id));
    if (rest.length === 0) continue;
    const ids = new Set(group.filter((b) => !out.has(b.id)).map((b) => b.id));
    const stayBills = live.filter((i) => ids.has(i.bookingId as string));
    if (stayBills.length === 0 || stayBills.some((i) => i.status !== "paid")) continue;
    const billedAt = stayBills.map((i) => i.createdAt || "").sort().pop() || "";
    const covered = stayBills.reduce(
      (n, i) => n + (i.items || []).filter((it) => it.kind === "grooming").reduce((m, it) => m + (it.qty || 1), 0),
      0
    );
    if (covered >= rest.length) continue;
    for (const b of rest) if (billedAt && b.createdAt && b.createdAt > billedAt) out.add(b.id);
  }
  return out;
}

/** รายการในบิลที่นับเป็น "ค่าอาบน้ำ" — โปรแกรมอาบน้ำ หรือรายการพิมพ์เองที่มีคำว่าอาบ (ไม่นับขายคอร์ส/สินค้า) */
function isBathLine(it: { kind?: string; label?: string }): boolean {
  if (it.kind === "grooming") return true;
  if (it.kind === "package" || it.kind === "product" || it.kind === "room") return false;
  return /อาบ/.test(it.label || "");
}

/**
 * กันลืมใส่ค่าอาบน้ำ — บิลค่าห้องที่ยังเปิดอยู่ (ยังไม่ปิดบิล) แต่มีนัดอาบระหว่างพัก
 * มากกว่ารายการอาบน้ำในบิล (ร้านมักเพิ่มค่าอาบทีหลัง เพราะตอนออกบิลยังไม่รู้ว่าลูกค้าจะอาบโปรแกรมไหน)
 * เปิดรายร้านที่ automation.bathBillCheck (ไม่มีค่า = ปิด)
 *
 * คืน Map: id นัดทุกตัวในบ้าน/การเข้าพักนั้น (ทั้งนัดเข้าพักและนัดอาบ) → จำนวนตัวที่ยังไม่มีค่าอาบในบิล
 * ไม่นับ: ยังไม่ได้ออกบิลเลย (ออกบิลจากนัดจะดึงอาบน้ำเข้าเอง), บิลปิดหมดแล้ว
 */
export function bathsMissingFromBill<T extends GroupableBooking>(
  list: T[],
  bills: BathBillLike[],
  /** อาบก่อนกลับที่ออกบิลแยก (ใช้ชุดเดียวกับหน้าจอ — ดู separateBathIds) */
  separate?: Set<string>
): Map<string, number> {
  const out = new Map<string, number>();
  const live = bills.filter((i) => !i.deletedAt && i.bookingId);
  for (const group of groupForBilling(list, separate)) {
    const baths = group.filter((b) => b.service !== "room" && !!stayForGroom(b, list));
    if (baths.length === 0) continue;
    const ids = new Set(group.map((b) => b.id));
    const groupBills = live.filter((i) => ids.has(i.bookingId as string));
    if (!groupBills.some((i) => i.status !== "paid")) continue;
    const covered = groupBills.reduce(
      (n, i) => n + (i.items || []).filter(isBathLine).reduce((m, it) => m + (it.qty || 1), 0),
      0
    );
    const missing = baths.length - covered;
    if (missing <= 0) continue;
    for (const id of ids) out.set(id, missing);
  }
  return out;
}
