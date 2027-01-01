/**
 * ของที่ลูกค้าฝากมากับน้อง (หวี ของเล่น ผ้าห่ม ชามข้าว ยา …) — กันลืมคืนตอนน้องกลับบ้าน
 * - วันรับน้อง: ถ่ายรูปของรวมกัน 1 รูป (แตะชื่อของ/พิมพ์เพิ่มได้ ไม่บังคับ)
 * - วันน้องกลับ: การ์ดนัดโชว์รูปให้เห็นก่อน กด "คืนครบแล้ว" ปุ่มเดียว
 * - ยังไม่กดคืน = ป้ายส้มบนการ์ดนัด / ลูกค้าวันนี้ / Telegram
 *
 * ไฟล์นี้ใช้ได้ทั้งหน้าเว็บและเซิร์ฟเวอร์ (ไม่เรียกฐานข้อมูล)
 * ร้านเปิดเองที่ ตั้งค่า › อัตโนมัติ (automation.belongings ไม่มีค่า = ปิด)
 */

export type BelongingsEntry = {
  id: string;
  /** id นัด (1 แถวต่อ 1 ตัว) ของรอบนี้ทั้งบ้าน */
  ids: string[];
  customerName: string;
  catNames?: string;
  service?: string;
  /** วันเริ่มรอบ YYYY-MM-DD */
  from: string;
  /** วันน้องกลับ YYYY-MM-DD */
  to?: string;
  photos: string[];
  /** ของที่แตะเลือกจากปุ่มลัด */
  items: string[];
  text?: string;
  createdAt: string;
  updatedAt: string;
  returnedAt?: string;
};

export type BelongingsConfig = {
  /** ปุ่มลัดชื่อของ (แตะเลือก) — ไม่ตั้ง = ค่าเริ่มต้น */
  chips?: string[];
  /** ใช้กับนัดอาบน้ำด้วย (ปกติใช้แค่เข้าพัก) */
  groom?: boolean;
  /** ส่งรูปเข้า Telegram ทันทีที่ถ่ายรูปของ */
  telegramOnSave?: boolean;
  /** แจ้ง Telegram ตอนกดคืนครบ */
  telegramOnReturn?: boolean;
  /** สรุปเช้า: บ้านที่ต้องคืนของวันนี้ + รูป และบ้านที่กลับไปแล้วแต่ยังไม่กดคืน */
  morningReminder?: boolean;
  /** ลูกค้าวันนี้: เตือนให้ถ่ายรูปของตอนรับน้อง */
  checkinTodo?: boolean;
};

export const BELONGINGS_CHIPS_DEFAULT = [
  "หวี/แปรง",
  "ของเล่น",
  "ผ้าห่ม/ที่นอน",
  "ชาม",
  "อาหาร",
  "ขนม",
  "ยา",
  "ทราย",
  "กระบะทราย",
  "ตะกร้า/กระเป๋า",
  "สายจูง/ปลอกคอ",
];

export function resolveBelongings(c?: BelongingsConfig | null) {
  const chips = (c?.chips || []).map((s) => s.trim()).filter(Boolean);
  return {
    chips: c?.chips ? chips : BELONGINGS_CHIPS_DEFAULT,
    groom: c?.groom ?? false,
    telegramOnSave: c?.telegramOnSave ?? true,
    telegramOnReturn: c?.telegramOnReturn ?? false,
    morningReminder: c?.morningReminder ?? true,
    checkinTodo: c?.checkinTodo ?? true,
  };
}

/** บันทึกของฝากของรอบนี้ (ตรงกับ id นัดตัวใดตัวหนึ่งของบ้าน) */
export function belongingsFor(entries: BelongingsEntry[], ids: string[]) {
  const set = new Set(ids);
  return entries.find((e) => e.ids.some((id) => set.has(id)));
}

export function hasBelongings(e?: BelongingsEntry | null) {
  return !!e && (e.photos.length > 0 || e.items.length > 0 || !!e.text?.trim());
}

/** ข้อความสั้นของรายการของ เช่น "หวี/แปรง, ของเล่น · ผ้าลายแมว 1 ผืน" */
export function belongingsSummary(e: BelongingsEntry) {
  const parts = [e.items.join(", "), e.text?.trim()].filter(Boolean);
  return parts.join(" · ") || (e.photos.length ? "ดูในรูป" : "");
}
