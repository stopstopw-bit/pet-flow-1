import type { CareSheetConfig } from "./care-sheet";
import type { BelongingsConfig } from "./belongings-shared";
import type { FormPostersConfig } from "./form-posters";
import type { CustomerTextConfig } from "./customer-text";
import type { SpeciesDef } from "./pet-kind";
import type { IntakeRules } from "./intake-rules";
import type { RoomType } from "./business";
import type { GroomFormConfig } from "./groom-form";
import type { SameCareConfig } from "./same-care";
import type { RegisterFormConfig } from "./register-form";
import type { CustomerField } from "./customer-fields";
import type { GroomProgram } from "./grooming-prices";
import type { RoomClosure } from "./room-board";
import type { RoomSeasonConfig } from "./room-seasons";
import type { LinePromo } from "./line-discount";
import type { Branch } from "./branches";

/** บล็อกเนื้อหาหน้ากฎระเบียบการฝาก — ใส่ได้ทั้งรูปและ/หรือข้อความ เรียงตามลำดับที่ตั้งไว้ */
export type BookingDepositConfig = {
  enabled?: boolean;
  /** ยอดมัดจำคิวอาบน้ำ (บาท) — 0/ไม่ตั้ง = ไม่เก็บมัดจำอาบน้ำ */
  groomAmount?: number;
  /** ยอดมัดจำห้องพัก (บาท) — 0/ไม่ตั้ง = ไม่เก็บมัดจำห้องพัก */
  roomAmount?: number;
  /**
   * มัดจำเป็น % ของค่าบริการ (แทนยอดบาท) — ตั้ง > 0 = ใช้ % ของบริการนั้น
   * ตอนออกบิลปุ่ม % นี้ขึ้นเป็นค่าของร้าน · จองเองในแอปยังไม่รู้ยอดจริง เลยไม่เรียกมัดจำตอนจอง
   * (ร้านส่งการ์ดเรียกมัดจำตามบิลหลังยืนยันคิว)
   */
  groomPercent?: number;
  roomPercent?: number;
};

export type BoardingRuleBlock = {
  id: string;
  /** URL รูป หรือ data: URL ที่อัปโหลดไว้ — ไม่ใส่ก็ได้ถ้าบล็อกนี้มีแต่ข้อความ */
  image?: string;
  text?: string;
};

export type LocalizedLines = { th: string[]; en: string[] };

export type PointsRewardConfig = {
  id: string;
  points: number;
  reward: { th: string; en: string };
  imageUrl?: string;
  /** มูลค่าส่วนลด (บาท) ของรางวัลนี้ — ถ้าไม่ตั้งไว้ ระบบจะลองอ่านจากชื่อรางวัลแทน */
  discount?: number;
};

export type GroomingConfig = {
  menus: Record<string, unknown>;
  specials: { th: { name: string; price: string }[]; en: { name: string; price: string }[] };
  notes: LocalizedLines;
  sizeLabels: { th: Record<string, string>; en: Record<string, string> };
};

export type CrmConfig = {
  /** จำนวนวันที่ไม่มาใช้บริการ = ถือว่าหายไป */
  inactiveDays: number;
  /** ไม่ส่งตามซ้ำภายในกี่วัน */
  followUpCooldownDays: number;
  /** ข้อความตามลูกค้า — ใช้ {name} {days} {pets} (เดิม {cats} ยังใช้ได้) {shop} */
  followUpMessage: string;
  /** tier ที่ตั้งเองได้ในโปรไฟล์ลูกค้า */
  tierPresets: string[];
  /** เงื่อนไขอัปเกรดระดับลูกค้าอัตโนมัติ (ตั้งเองได้) */
  tierRules: TierRulesConfig;
};

/** เงื่อนไขเลื่อนระดับลูกค้า — ถึงระดับเมื่อ "ครบครั้ง" หรือ "ยอดถึง" (อย่างใดอย่างหนึ่ง) */
export type TierRulesConfig = {
  /** มาใช้บริการกี่ครั้งขึ้นไป = ลูกค้าประจำ */
  regularMinVisits: number;
  /** มาใช้บริการกี่ครั้งขึ้นไป = VIP */
  vipMinVisits: number;
  /** ยอดสะสมรวมกี่บาทขึ้นไป = VIP (0 = ปิด ไม่ใช้เงื่อนไขยอด) */
  vipMinSpend: number;
};

/** ข้อความ (plain text) ที่ส่งหาลูกค้า — แก้ได้ในหน้าตั้งค่า > ข้อความ */
export type MessagesConfig = {
  /** เตือนยอดคงเหลือ 7 วันก่อนเข้าพัก — {shop} {pet} {checkin} {deposit} {remaining} {bank} {accountNumber} {accountName} */
  depositReminder: string;
  /** รายละเอียด 3 วันก่อนเข้าพัก — {shop} {pet} {checkin} {checkout} {room} (เก่า/สำรอง) */
  prestayReminder: string;
  /** การ์ดเข้าพัก — ประโยคทักทายเปิด — {shop} {pet} */
  prestayIntro: string;
  /** การ์ดเข้าพัก — ประโยคเกริ่นก่อนลิสต์ของที่ต้องเตรียม */
  prestayPrepIntro: string;
  /** การ์ดเข้าพัก — รายการของที่ต้องเตรียม (บรรทัดละ 1 ข้อ) */
  prestayPrepItems: string[];
  /** การ์ดเข้าพัก — ประโยคปิดชวนแจ้งการดูแลพิเศษ — {pet} */
  prestayCareNote: string;
  /** การ์ดเข้าพัก — กล่อง "ทางร้านเตรียมให้" (หลายบรรทัด) ว่าง = ไม่โชว์ */
  prestayProvidedNote?: string;
  /** การ์ดเข้าพัก — ข้อความเตือนให้เตรียมทราย (เข้าพักสั้นกว่าเกณฑ์แถมฟรี) — {min} */
  prestayLitterNote: string;
  /** เตือนเช็คอิน ก่อนเข้าพัก — {shop} {pet} {checkin} {room} */
  checkinReminder: string;
  /** เตือนเช็คเอาท์ ก่อนออก — {shop} {pet} {checkout} */
  checkoutReminder: string;
  /** ขอรีวิวหลังเช็คเอาท์ — {shop} {pet} */
  reviewRequest: string;
  /** สอบถามประวัติน้องก่อนอาบน้ำ — {shop} {pet} */
  groomInfoIntro: string;
  /** ข้อความชวนกดยอมรับข้อตกลงก่อนเข้าพัก (แนบลิงก์) — {shop} {pet} {url} */
  consentInvite: string;
  /** หัวเรื่องหน้ายอมรับข้อตกลงก่อนเข้าพัก */
  consentTitle: string;
  /** ข้อตกลงก่อนเข้าพัก — บรรทัดละ 1 ข้อ */
  consentTerms: string[];
  /** หัวเรื่องข้อตกลงก่อนอาบน้ำ (นัดอาบน้ำ) */
  groomConsentTitle: string;
  /** ข้อตกลงก่อนอาบน้ำ — บรรทัดละ 1 ข้อ ("หัวข้อ — เนื้อหา" ได้) */
  groomConsentTerms: string[];
  /** ข้อตกลงนวด — นัดนวดอย่างเดียวเห็นชุดนี้ชุดเดียว · บ้านที่มีทั้งอาบน้ำและนวด = ต่อท้ายข้อตกลงอาบน้ำ (คนจองแค่อาบน้ำไม่เห็น) */
  massageConsentTerms?: string[];
  /** หัวเรื่องข้อตกลงนวด (นัดนวดอย่างเดียว) — ไม่ตั้ง = ใช้หัวเรื่องอาบน้ำ */
  massageConsentTitle?: string;
  massageConsentTermsEn?: string[];
  /**
   * ข้อตกลงภาษาอังกฤษ (ลูกค้าที่เลือก EN) — ไม่ตั้ง: ถ้าร้านใช้ข้อตกลงของระบบ = ใช้ฉบับอังกฤษของระบบ
   * ถ้าร้านแก้ข้อตกลงภาษาไทยเองแต่ไม่ได้ใส่ภาษาอังกฤษ = แสดงภาษาไทยของร้าน
   */
  consentTitleEn?: string;
  consentTermsEn?: string[];
  groomConsentTitleEn?: string;
  groomConsentTermsEn?: string[];
  /** การ์ดเรียกเก็บมัดจำ (ส่งก่อนลูกค้าโอน) — หัวเรื่อง */
  depositRequestTitle: string;
  /** การ์ดเรียกเก็บมัดจำ — ข้อความ ({name} {pet} {amount}) */
  depositRequestBody: string;
  /** การ์ดขอบคุณตอนรับมัดจำ — หัวเรื่อง */
  depositThanksTitle: string;
  /** การ์ดขอบคุณตอนรับมัดจำ — ข้อความ ({name} {pet} {amount}) */
  depositThanksBody: string;
  /** เงื่อนไขมัดจำในการ์ด — บรรทัดละ 1 ข้อ */
  depositTerms: string[];
  /** อวยพรวันเกิดแมวอัตโนมัติ — {shop} {name} {pet} */
  birthdayGreeting: string;
  /** วันเกิดเจ้าของ — คนละข้อความกับวันเกิดน้องแมว */
  birthdayGreetingOwner: string;
  /** แจ้งลูกค้าทันทีที่ร้านกดยืนยันคิว — ยืนยันว่าได้คิววันที่จองมาแล้ว
   * (คนละอันกับ checkinReminder ที่เตือนล่วงหน้าก่อนถึงวันจริง)
   * — {shop} {pet} {when} (วันที่+เวลา+ประเภทนัด จัดรูปแบบมาแล้วจาก bookingScheduleText) */
  bookingApprovedText: string;
};

/** ตั้งค่าระบบส่งอัตโนมัติ — เปิด/ปิด + กี่วันก่อน (แก้ได้ในหน้าตั้งค่า > อัตโนมัติ) */
export type AutomationConfig = {
  /** ลูกค้าส่งสลิปในแชท LINE / แนบในหน้าจ่ายเงิน → ตรวจกับธนาคาร (EasySlip) ลงบิล + ส่งใบเสร็จเอง — ค่าเริ่มต้นปิด (ต้องเปิด + ใส่คีย์ EasySlip ของร้าน) ดู src/lib/slip-auto.ts */
  slipAutoEnabled?: boolean;
  /** อ่าน QR ในรูปเองก่อน — รูปไม่มี QR สลิปไม่ส่ง EasySlip ไม่เสียโควต้า · ต้องเป็น true ถึงเปิด (ค่าเริ่มต้นปิด) */
  slipQrPrecheck?: boolean;
  /** ส่งการ์ดยืนยันนัดอัตโนมัติ */
  confirmTomorrowEnabled: boolean;
  /** ส่งการ์ดยืนยันนัด ล่วงหน้ากี่วัน (1 = พรุ่งนี้) */
  confirmDaysBefore: number;
  /** เตือนยอดคงเหลือก่อนเข้าพัก */
  depositReminderEnabled: boolean;
  /** กี่วันก่อนเข้าพัก ที่จะเตือนยอดคงเหลือ */
  depositReminderDays: number;
  /** แจ้งรายละเอียดเข้าพัก + เงื่อนไข ก่อนเข้าพัก */
  prestayReminderEnabled: boolean;
  /** กี่วันก่อนเข้าพัก ที่จะแจ้งรายละเอียด+เงื่อนไข */
  prestayReminderDays: number;
  /** เตือนเช็คอิน ก่อนวันเข้าพัก */
  checkinReminderEnabled: boolean;
  /** กี่วันก่อนเข้าพัก ที่จะเตือนเช็คอิน (0 = วันเข้าพักเลย) */
  checkinReminderDays: number;
  /** เวลาที่จะส่ง (ตามรอบ cron ที่มี: "08:00" | "12:00" | "18:00") */
  checkinReminderTime?: string;
  /** เตือนเช็คเอาท์ ก่อนวันออก */
  checkoutReminderEnabled: boolean;
  /** กี่วันก่อนเช็คเอาท์ ที่จะเตือน (0 = วันเช็คเอาท์เลย) */
  checkoutReminderDays: number;
  /** เวลาที่จะส่ง (ตามรอบ cron ที่มี: "08:00" | "12:00" | "18:00") */
  checkoutReminderTime?: string;
  /** ขอรีวิวอัตโนมัติ หลังลูกค้าเช็คเอาท์ (ห้องพัก) */
  reviewRequestEnabled: boolean;
  /** ส่งขอรีวิวหลังเช็คเอาท์ (วัน) */
  reviewRequestDaysAfter: number;
  /** ตอนกดรับชำระเงิน ถามร้านว่าจะส่งใบเสร็จ (การ์ด LINE) ให้ลูกค้าเลยไหม — ไม่มีค่า = ไม่ถาม (ร้านเดิมทำงานเหมือนเดิม ต้องเปิดเองรายร้าน) */
  receiptAskOnPaid?: boolean;
  /** การ์ด LINE ภาษาอังกฤษ — ลูกค้าเลือกภาษาตอนสมัคร / ร้านเลือกตอนส่ง · ไม่มีค่า = ปิด (ร้านเดิมส่งไทยเหมือนเดิม ต้องเปิดเองรายร้าน) */
  englishCards?: boolean;
  /** นัดอาบน้ำขอสมุดวัคซีนครั้งเดียว (น้องมีรูปในบัญชีแล้วไม่ขออีก) เข้าพักยังขอทุกรอบ — ไม่มีค่า = ขอทุกนัดเหมือนเดิม ต้องเปิดเองรายร้าน */
  groomVaccineOnce?: boolean;
  /** ฟอร์มก่อนอาบน้ำ: ลูกค้าตอบว่าอาบครั้งแรก → ไม่ถามวิธีเป่าขน — ไม่มีค่า = ถามเหมือนเดิม ต้องเปิดเองรายร้าน */
  groomFirstBathSkipDry?: boolean;
  /** สรุป Telegram ส่งรูปสมุดวัคซีน/บัตรประชาชนที่ลูกค้าแนบตามไปด้วย — ไม่มีค่า = ไม่ส่งรูป (ร้านเดิมเหมือนเดิม ต้องเปิดเองรายร้าน) */
  telegramDocPhotos?: boolean;
  /** บอก "งานเพิ่มในบิล" (บริการที่ใส่ในบิลนอกจากค่าห้อง/รับ-ส่ง) ใน Telegram + หน้าวันนี้ + ปฏิทิน/ผังห้อง — ไม่มีค่า = ปิด (ร้านเดิมเหมือนเดิม ต้องเปิดเองรายร้าน) */
  billExtras?: boolean;
  /** การ์ดคาดการณ์รายได้เดือนนี้ในหน้ารายรับ-รายจ่าย (เงินเข้าแล้ว + บิลรอชำระ + นัดที่ยังไม่ออกบิล) — ไม่มีค่า = ปิด ต้องเปิดเองรายร้าน */
  revenueForecast?: boolean;
  /** โน้ตบ้านต่อรอบเข้าพักบนการ์ดนัด + เตือนโน้ตรอบที่แล้วเมื่อบ้านเดิมมาใหม่ — ไม่มีค่า = ปิด (ร้านเดิมเหมือนเดิม ต้องเปิดเองรายร้าน) */
  stayNotes?: boolean;
  /** ของฝากลูกค้า: ถ่ายรูปของบนการ์ดนัด + ปุ่มคืนครบแล้ว + เตือน/รูปใน Telegram — ไม่มีค่า = ปิด (ต้องเปิดเองรายร้าน) */
  belongings?: boolean;
  /** การ์ด LINE ที่ร้านสร้างเอง (ส่งเอง/ส่งหลายคน/ส่งอัตโนมัติก่อน-หลังนัด) ดู src/lib/custom-cards.ts — ไม่มีค่า = เปิด (ไม่สร้างการ์ด = ไม่มีอะไรส่ง) · false = ปิด */
  customCards?: boolean;
  /** อาบน้ำระหว่างพักที่เพิ่มหลังบิลค่าห้องจ่ายจบแล้ว → ออกบิลอาบน้ำแยก — ไม่มีค่า = ปิด (รวมบิลค่าห้องเหมือนเดิม ต้องเปิดเองรายร้าน) */
  bathSeparateBill?: boolean;
  /** กันลืมใส่ค่าอาบน้ำ: มีอาบระหว่างพักแต่บิลค่าห้องที่ยังเปิดอยู่ไม่มีค่าอาบ → ป้ายเตือนบนการ์ดนัด + ถามก่อนปิดบิล — ไม่มีค่า = ปิด (ต้องเปิดเองรายร้าน) */
  bathBillCheck?: boolean;
  /** การ์ดนัดเข้าพัก: น้องบ้านเดียวกันอยู่คนละห้อง → โชว์ครบทุกห้องพร้อมชื่อน้อง — ไม่มีค่า = ปิด (โชว์ห้องของตัวแรกเหมือนเดิม ต้องเปิดเองรายร้าน) */
  householdRooms?: boolean;
  /** ไทม์ไลน์สถานะบนการ์ดนัด (จองแล้ว › ยืนยัน › รับน้อง › พร้อมกลับ › ชำระเงิน › ปิดงาน) — ไม่มีค่า = ปิด (ต้องเปิดเองรายร้าน) · ชื่อขั้นอยู่ใน SiteConfig.bookingTimeline */
  bookingTimeline?: boolean;
  /** ฟอร์มรวม เข้าพัก + อาบก่อนกลับ แบบสั้น: ไม่ถามสุขภาพ (ใช้โรคประจำตัว) / แพ้ที่ตอบตอนสมัครแล้ว / วิธีเป่าขนถ้าอาบครั้งแรก — ไม่มีค่า = ปิด (ฟอร์มเหมือนเดิม ต้องเปิดเองรายร้าน) */
  shortCombinedForm?: boolean;
  /** พิมพ์เช็กลิสต์ดูแลน้องรายวัน (ตารางนัด › พิมพ์เช็กลิสต์ดูแล) จากคำตอบลูกค้า — ไม่มีค่า = ปิด (ต้องเปิดเองรายร้าน) */
  careSheet?: boolean;
  /** ปุ่ม "เพิ่มแมว" ในนัด = แผ่นติ๊กเลือกน้องจากรายชื่อลูกค้า (พิมพ์ชื่อใหม่ได้) — ไม่มีค่า = ปิด (กล่องพิมพ์ชื่อเหมือนเดิม ต้องเปิดเองรายร้าน) */
  addPetPicker?: boolean;
  /** เติมเครดิต Member ยอดเท่าไหร่ก็ได้ แถมตามขั้นโปรเครดิตในขายคอร์ส (บิล + หน้าลูกค้า) — ไม่มีค่า = ปิด (เหมือนเดิม ต้องเปิดเองรายร้าน) */
  creditAnyAmount?: boolean;
  /** "ยกเลิกนัด เก็บยอดเป็นเครดิต" ติ๊กเลือกบางรายการได้ (เช่น ยกเลิกแค่อาบน้ำ ห้องยังพัก) — ไม่มีค่า = ปิด (ทั้งบิลเหมือนเดิม ต้องเปิดเองรายร้าน) */
  cancelCreditPerItem?: boolean;
  /** หน้าเอกสารบิล: ปุ่มแก้วันที่ / ครบกำหนด / ยืนราคาถึง รายใบ + ตั้งจำนวนวันครบกำหนด — ไม่มีค่า = ปิด (เอกสารเหมือนเดิม ต้องเปิดเองรายร้าน) */
  docDatesEdit?: boolean;
  /** บอกรับ-ส่งในสรุป Telegram + เตือนอีกครั้งก่อนเวลานัด ~3 ชม. (cron upcoming) — ไม่มีค่า = ปิด (ร้านเดิมเหมือนเดิม ต้องเปิดเองรายร้าน) */
  transportReminders?: boolean;
  /** การ์ด LINE ยืนยันคิว หลังร้านบันทึกจองให้ลูกค้า — ไม่มีค่า = ปิด (ร้านเดิมเหมือนเดิม ต้องเปิดเองรายร้าน) */
  bookedCard?: boolean;
  /** เปิดการ์ดยืนยันคิวแล้ว: ติ๊ก "ส่งการ์ดยืนยันคิว" ไว้ให้ในหน้าบันทึกจอง — ไม่มีค่า = ติ๊กไว้ */
  bookedCardOnSave?: boolean;
  /** ส่งการ์ดสอบถามประวัติน้องก่อนอาบน้ำ (พ่วงกับยืนยันนัด) */
  groomInfoEnabled: boolean;
  /**
   * ถามข้อมูลก่อนรับน้องอัตโนมัติ (ข้อมูลก่อนเข้าพัก / สมุดวัคซีน / บัตรประชาชน / กฎ + กดยินยอม)
   * ส่งเฉพาะใบที่ลูกค้ายังไม่ได้ส่ง — ไม่มีค่า = เปิด
   */
  intakeAutoEnabled?: boolean;
  /** เข้าพักกี่คืนขึ้นไป ถึงแถมทรายฟรี (ถ้าน้อยกว่านี้ ให้ลูกค้าเตรียมทรายมาเอง) */
  freeLitterMinNights: number;
  /** อวยพรวันเกิดแมวอัตโนมัติ */
  birthdayEnabled: boolean;
  /** แจกคูปองวันเกิดอัตโนมัติ (แมว/เจ้าของ) */
  birthdayCouponEnabled: boolean;
  /** มูลค่าคูปองวันเกิด (บาท) */
  birthdayCouponAmount: number;
  /** ส่งข้อความยืนยันคิวทันทีตอนร้านกดยืนยัน (คนละอันกับเตือนล่วงหน้าก่อนถึงวัน) */
  bookingApprovedEnabled: boolean;
};

/**
 * สไตล์การ์ด LINE ต่อใบ — ตั้งค่าจากหน้า "ปรับแต่งการ์ด LINE" (มีพรีวิวสด)
 * ทุกฟิลด์ optional: ไม่ตั้ง = ใช้หน้าตาเดิมของระบบ
 */
export type CardStyleConfig = {
  /** สีแถบหัวการ์ด */
  headerColor?: string;
  /** สีตัวหนังสือบนแถบหัว */
  headerTextColor?: string;
  /** สีปุ่มกดในการ์ด */
  buttonColor?: string;
  /** สีไฮไลท์ (ยอดเงิน/ตัวเลขเด่น) */
  accentColor?: string;
  /** ข้อความปิดท้ายการ์ด (แทนของเดิม) */
  closing?: string;
  /** ขนาดตัวอักษรหัวข้อการ์ด */
  titleSize?: "sm" | "md" | "lg" | "xl";
  /** เปิด/ปิดส่วนประกอบในการ์ด — key ตามการ์ดแต่ละใบ, ไม่ตั้ง = แสดง */
  show?: Record<string, boolean>;
  /** ข้อความในการ์ดที่แก้เองได้ — key ตามการ์ดแต่ละใบ, ไม่ตั้ง = ใช้ข้อความเดิม */
  texts?: Record<string, string>;
  /**
   * รูปที่ส่งทาง LINE ไปก่อนการ์ด (ตอนนี้ใช้กับการ์ดรวมขอข้อมูล: stay | stayBath | groom)
   * ไม่ตั้ง/ว่าง = ไม่ส่งรูป — ดู src/lib/intake-card-images.ts
   */
  images?: Record<string, string[]>;
};

export type SiteConfig = {
  /** ไทม์ไลน์สถานะบนการ์ดนัด — ชื่อขั้น/ขั้นที่ซ่อน ดู src/lib/booking-timeline.ts */
  bookingTimeline?: import("./booking-timeline").BookingTimelineConfig;
  version: number;
  updatedAt: string;
  /**
   * เปิด/ปิดฟีเจอร์รายร้าน (key ตาม FeatureKey ใน src/lib/features.ts)
   * false = ปิด · ไม่มี key = เปิด (ร้านเดิมใช้งานได้เหมือนเดิม)
   */
  features?: Partial<Record<string, boolean>>;
  /** ฟีเจอร์ defaultOff ที่ร้านนี้ "ไม่ได้ตั้ง = เปิด" — ระบบเติมให้ตอนอ่าน (ดู featureDefaultsOnFor) ไม่ได้บันทึกใน config */
  featureDefaultsOn?: string[];
  /** ชวนเพื่อนรับคูปอง — มูลค่าคูปองต่อคน/อายุคูปอง (ไม่ตั้ง = 100 บาท · 60 วัน) ดู src/lib/referral.ts */
  referral?: { amount?: number; expiresInDays?: number };
  /** ค่าระบบที่ร้านปรับเองได้ (ตั้งค่า › ค่าระบบ) — ไม่ตั้ง = ใช้ค่าเริ่มต้น ดู src/lib/shop-rules.ts */
  rules?: ShopRules;
  /** AI ตอบแชท LINE ลูกค้า (ChatGPT) — ดู src/lib/ai-chat.ts · ไม่มีค่า = ปิด */
  aiChat?: import("./ai-chat-defaults").AiChatConfig;
  crm: CrmConfig;
  messages: MessagesConfig;
  automation: AutomationConfig;
  /** การ์ด LINE ที่ร้านสร้างเอง ดู src/lib/custom-cards.ts (ปิดได้ด้วย automation.customCards = false) */
  customCards?: import("./custom-cards").CustomCard[];
  business: {
    name: string;
    tagline: { th: string; en: string };
    lineOa: string;
    phones: string[];
    maps: string;
    facebook: string;
    nameEn?: string;
    instagram?: string;
    tiktok?: string;
    openHours?: string;
    /** ลิงก์ให้ลูกค้ารีวิว (แยกจากลิงก์แผนที่) */
    reviewUrl: string;
    /** คำในปุ่มรีวิว */
    reviewButtonText: string;
    /**
     * ร้านรับเฉพาะลูกค้าที่จองล่วงหน้าไหม — เปิดแล้วจะขึ้นป้ายบอกในหน้าบริการ/ห้องพัก/อาบน้ำ
     * ปิดไว้เป็นค่าเริ่มต้น เพราะหลายร้านรับ walk-in ตามปกติ
     */
    byAppointmentOnly?: boolean;
    /** ข้อความในป้าย (ไม่ใส่ = ใช้ข้อความมาตรฐาน) */
    byAppointmentNote?: { th: string; en: string };
    location: { th: string; en: string };
    /** ร้านดูแลน้องอะไร (ดู lib/pet-kind.ts) — ไม่ตั้ง = แมว · ตั้งจากแบบสอบถามเปิดร้านหรือหน้าตั้งค่า › ร้าน */
    petKind?: "cat" | "dog" | "both";
    pointsRate: number;
    /**
     * จ่ายด้วยเครดิต Member แล้วไม่ต้องให้แต้ม — ลูกค้าได้ส่วนลดตอนซื้อเครดิตไปแล้ว
     * ถ้าให้แต้มอีกจะเท่ากับได้ประโยชน์ซ้ำสองรอบจากเงินก้อนเดียว
     */
    noPointsOnMemberCredit?: boolean;
    /**
     * ให้แต้มตอนลูกค้าเติมเครดิต Member — คิดจากยอดเงินที่จ่ายจริง ไม่รวมเครดิตแถม
     * ใช้คู่กับ noPointsOnMemberCredit เพื่อให้แต้มรอบเดียวตอนเติม ไม่ให้ซ้ำตอนใช้
     */
    pointsOnMemberTopup?: boolean;
    /** เลขประจำตัวผู้เสียภาษี — โชว์บนเอกสารรายได้/ใบสำคัญจ่าย (ไม่บังคับ) */
    taxId?: string;
    /** อีเมลที่จะเชิญเป็น "เจ้าของ" ปฏิทินนัดของร้านนี้ — เฉพาะร้านนี้เห็น ร้านอื่นไม่เห็น */
    calendarOwnerEmails?: string[];
    /** ชื่อนิติบุคคล/ชื่อตามทะเบียนที่โชว์บนเอกสารทางการ (ไม่ตั้ง = ใช้ชื่อร้าน) */
    legalName?: string;
    /** สาขาตามทะเบียนภาษี เช่น "สำนักงานใหญ่" หรือ "สาขา 00001" */
    taxBranch?: string;
    /** จดทะเบียนภาษีมูลค่าเพิ่มแล้ว — เปิดแล้วใบเสร็จจะเป็น "ใบเสร็จรับเงิน/ใบกำกับภาษี" และแยก VAT */
    vatRegistered?: boolean;
    /** อัตรา VAT (%) — ไม่ตั้ง = 7 · ราคาที่ร้านตั้งถือว่ารวม VAT แล้ว */
    vatRate?: number;
    /** ใบแจ้งหนี้: ครบกำหนดชำระกี่วันหลังวันที่เอกสาร — ไม่ตั้ง = 7 (ใช้เมื่อเปิด automation.docDatesEdit) */
    invoiceDueDays?: number;
    /** ใบเสนอราคา: ยืนราคากี่วัน — ไม่ตั้ง = 30 (ใช้เมื่อเปิด automation.docDatesEdit) */
    quoteValidDays?: number;
    /** แพ็กห้องรายเดือน: ส่วนลดจากราคาเต็ม (%) — ไม่ตั้ง = 30 */
    roomPlanDiscountPct?: number;
    /** แพ็กห้องรายเดือน: รวมกี่คืนขึ้นไปถึงได้ส่วนลด — ไม่ตั้ง = 30 */
    roomPlanMinNights?: number;
  };
  payment: {
    bankName: string;
    accountNumber: string;
    accountName: string;
    /** พร้อมเพย์ (เบอร์มือถือ 10 หลัก หรือเลขผู้เสียภาษี/บัตร 13 หลัก) — ใช้สร้าง QR ที่หน้าขาย POS */
    promptpayId?: string;
    /**
     * ช่องทางรับเงินอื่นที่ร้านเพิ่มเอง เช่น "บัตรเครดิต", "ShopeePay" — โผล่เป็นปุ่มตอนรับเงิน
     * (หน้าคิดเงิน / ขายหน้าร้าน) ลงบัญชีเป็นเงินไม่ใช่เงินสด และจดชื่อช่องทางไว้ในรายการรายรับ
     */
    extraMethods?: string[];
  };
  /**
   * มัดจำตอนลูกค้าจองเอง (หน้า /app/book) — ไม่ตั้ง/ปิด = จองได้เหมือนเดิม ไม่มีขั้นมัดจำ
   * ยอดเป็นบาทต่อ 1 การจอง (ทั้งบ้านที่จองพร้อมกัน = 1 ยอด ไม่คูณจำนวนตัว)
   */
  bookingDeposit?: BookingDepositConfig;
  /** โปรลดเฉพาะรายการ (เช่น ลด 5% เฉพาะห้องพัก/อาบน้ำ ไม่ลดค่ารับ-ส่ง) — เลือกตอนออกบิล */
  linePromos?: LinePromo[];
  /** ข้อความหัวเรื่อง/ปิดท้าย ของสรุปที่ก๊อป/ส่งให้ลูกค้า (แก้ได้ในตั้งค่า) */
  billing: {
    summaryBookingTitle: string;
    summaryDepositTitle: string;
    summaryFullTitle: string;
    summaryClosing: string;
  };
  roomInventory: {
    total: number;
    miniMeow: number;
    midCozy: number;
    catflix: number;
  };
  rooms: RoomType[];
  /**
   * สาขาของร้าน — ว่าง/มีสาขาเดียว = ร้านสาขาเดียว (หน้าตาเหมือนเดิมทุกอย่าง)
   * ตัวแรกคือสาขาหลัก: ข้อมูลเก่าที่ยังไม่มีสาขา และสาขาที่ถูกลบ จะนับเป็นสาขาแรกเสมอ
   */
  branches?: Branch[];
  /** จำนวนสาขาที่แพ็กเกจของร้านใช้ได้ — ระบบเติมให้ตอนอ่าน (ดู tenantBranchLimit) ไม่ได้บันทึกใน config */
  branchLimit?: number;
  /** ปิดห้องรายห้อง (ซ่อม/ใช้งานไม่ได้) — ตั้งจากผังห้องในตารางนัด */
  roomClosures?: RoomClosure[];
  /** ราคาห้องตาม Low / High season (ร้านกรอกช่วงวันเอง) — ไม่ตั้ง/ปิด = ราคาห้องปกติ */
  roomSeasons?: RoomSeasonConfig;
  /**
   * ตารางราคาโปรแกรมอาบน้ำ — ไม่ตั้ง/ว่าง = ใช้ค่าเริ่มต้นของระบบ (GROOM_PROGRAMS)
   * ร้านเพิ่ม/ลบ/แก้โปรแกรมเองได้ในหลังบ้าน แทนที่การฝังในโค้ด
   */
  groomPricePrograms?: GroomProgram[];
  /** เนื้อหาหน้ากฎระเบียบการฝาก (ฝั่งลูกค้า) — ไม่ตั้ง = ยังไม่มีหน้านี้ */
  boardingRules?: BoardingRuleBlock[];
  /** เนื้อหาเสริมท้ายหน้าห้องพัก (หน้าห้องพักในแอปลูกค้า) */
  roomsPageBlocks?: BoardingRuleBlock[];
  /** เนื้อหาเสริมท้ายหน้าอาบน้ำ (หน้าอาบน้ำในแอปลูกค้า) */
  groomingPageBlocks?: BoardingRuleBlock[];
  groomSlots: string[];
  /** จำนวนคิวที่รับพร้อมกันต่อสล็อต (key = เวลาใน groomSlots) — ไม่ตั้งไว้ = ใช้ groomSlotDefaultCapacity */
  groomSlotCapacity?: Record<string, number>;
  /** จำนวนคิวเริ่มต้นต่อสล็อต เมื่อไม่ได้ตั้งไว้ใน groomSlotCapacity */
  groomSlotDefaultCapacity?: number;
  /** รอบเวลานวด (คิวแยกจากอาบน้ำ) — ไม่ตั้ง = ใช้รอบเดียวกับอาบน้ำ (groomSlots) */
  massageSlots?: string[];
  /** นวดรับพร้อมกันได้กี่ตัวต่อรอบ — ไม่ตั้ง = 1 */
  massageSlotCapacity?: number;
  /**
   * บริการนอกสถานที่ (ช่างไปอาบน้ำ/นวดให้ที่บ้านลูกค้า) — เปิดที่ เปิด/ปิดฟีเจอร์ › บริการนอกสถานที่
   * ตั้งค่าที่ ตั้งค่า › บริการนอกสถานที่ (ร้านหลายสาขาตั้งแยกสาขาได้) · ดู src/lib/home-service.ts
   */
  homeService?: HomeServiceConfig;
  /**
   * คิดเวลาอาบน้ำตามจำนวนแมวของบ้านเดียวกัน — ตั้ง firstCatMinutes > 0 = เปิดใช้
   * บ้านที่มา N ตัว เริ่มพร้อมกันเวลาเดียว ใช้เวลา first + (N-1) × extra นาที
   * และกันคิวทุกรอบที่อยู่ในช่วงนั้น (แทนการกระจายน้องไปรอบถัดๆ ไปทั้งวัน)
   */
  groomDuration?: { firstCatMinutes: number; extraCatMinutes?: number };
  /** วันหยุดประจำสัปดาห์ (0=อาทิตย์ … 6=เสาร์) — ลูกค้าจองคิวเอง/ห้องพักเองในวันนี้ไม่ได้ */
  closedWeekdays?: number[];
  /** วันหยุดเฉพาะวัน (ปีใหม่, ปิดพักร้อน ฯลฯ) — เพิ่ม/ลบได้ในหลังบ้าน */
  closedDates?: { date: string; note?: string }[];
  /** งานดูแลรายวันของน้องที่เข้าพัก (เช็คลิสต์) — ไม่ตั้ง = ใช้ DEFAULT_CARE_TASKS */
  careTasks?: { id: string; label: string }[];
  /** ป้ายช่วงน้ำหนักของไซส์อาบน้ำ (เช่น "0–4 กก.") — ไม่ตั้ง = ใช้ค่าใน GROOM_SIZES */
  groomSizeLabels?: Partial<Record<"kitten" | "m" | "l", string>>;
  transport: LocalizedLines;
  pointsRewards: PointsRewardConfig[];
  /**
   * ป้ายบอกในบิล/การ์ด LINE/เอกสาร เมื่อส่วนลดมาจากการแลกแต้ม — {points} = จำนวนแต้ม, {left} = แต้มคงเหลือ, {baht} = ยอดลด
   * ไม่ตั้ง/ว่าง = ปิด (ค่าเริ่มต้น) · ร้านเปิดเองที่ ตั้งค่า › แต้ม
   */
  pointsDiscountLabel?: string;
  grooming: GroomingConfig;
  /** ตัวเลือก/รายการที่แก้ได้ในหลังบ้าน (แทนที่การฝังในโค้ด) */
  options: {
    /** บริการเสริมในหน้าคิดเงิน (ชื่อ + ราคา) */
    servicePresets: { label: string; amount: number }[];
    /** ของแถม (ฟรี) — ชื่ออย่างเดียว */
    freebies: string[];
    /**
     * หัวข้อที่ร้านเพิ่มเองในช่องเลือกหมวดของหน้าคิดเงิน (เช่น "อาหาร", "ฝากดูแลพิเศษ")
     * แต่ละหัวข้อมีรายการ + ราคาของตัวเอง — ลงบิลเป็นรายการประเภทบริการ
     */
    billCategories?: BillCategory[];
    /** เทมเพลตบรอดแคสต์ที่ร้านบันทึกไว้เอง (หน้าโปร) — โชว์ก่อนตัวอย่างของระบบ */
    broadcastTemplates?: { label: string; title: string; body: string; suggestedActions?: string[] }[];
    /** สายพันธุ์หมา/แมว (หน้าลงทะเบียน + ตัวกรอง broadcast) */
    catBreeds: string[];
    /**
     * ชนิดสัตว์ที่ร้านรับ + ชื่อ/อีโมจิ/สายพันธุ์ของแต่ละชนิด (เช่น แมว · กระต่าย · แกสบี้)
     * ไม่ได้ตั้ง/ว่าง = ตาม business.petKind — ดู speciesListOf ใน src/lib/pet-kind.ts
     */
    petSpecies?: SpeciesDef[];
    /** รู้จักร้านจากไหน (referral) — หน้าลงทะเบียน */
    referralOptions: string[];
  };
  /** สไตล์การ์ด LINE รายใบ — key: bookingConfirm | billSummary | depositRequest | receipt | review | groomInfo */
  cards?: Record<string, CardStyleConfig>;
  /** คำถาม/ตัวเลือกในฟอร์มประวัติน้องก่อนอาบน้ำ — แก้เองได้ในหลังบ้าน */
  groomForm?: GroomFormConfig;
  /** คำถามในฟอร์มข้อมูลน้องก่อนเข้าพัก (รวมฟอร์มประวัติ) — แก้เองได้ในหลังบ้าน */
  stayForm?: GroomFormConfig;
  /** "การดูแลเหมือนน้องอีกตัว" — ข้อที่คัดลอกได้ (ไม่ตั้ง = ค่าเริ่มต้น, ดู src/lib/same-care.ts) · เปิด/ปิดที่ features.sameCare */
  sameCare?: SameCareConfig;
  /** ช่องในฟอร์มสมัครสมาชิก — เปิด/ปิด บังคับ แก้ชื่อช่องได้ในหลังบ้าน */
  registerForm?: RegisterFormConfig;
  /** ข้อมูลลูกค้าเพิ่มเติมที่ร้านตั้งช่องเอง (เช่น เลขไอดีกล้องวงจรปิด) — ดู src/lib/customer-fields.ts */
  customerFields?: CustomerField[];
  /** รูปโปสเตอร์ของฟอร์มลูกค้า (ก่อนอาบน้ำ / ก่อนเข้าพัก / สมัครสมาชิก) — ร้านตั้งเองใน การ์ด & ฟอร์ม · ไม่ตั้ง = ไม่มีรูป */
  formPosters?: FormPostersConfig;
  /** ชื่ออังกฤษของชื่อโปร/คอร์ส/แพ็กเกจที่ร้านพิมพ์เป็นไทย (key = ข้อความไทย) — ร้านตั้งในหน้าโปร/แพ็กเกจ · ไม่ตั้ง = ลูกค้า English เห็นชื่อไทย */
  textEn?: Record<string, { en: string; manual?: boolean }>;
  /** ขอข้อมูลอะไรบ้างตามบริการ (การ์ดในนัดอาบน้ำ, ฟอร์มที่ใช้, บังคับตอบ) — ดู src/lib/intake-rules.ts */
  intakeRules?: IntakeRules;
  /** สีประจำร้าน — แต่ละร้านปรับเองได้ ไม่ตั้ง = ใช้โทนสีเริ่มต้นของ PetFlow */
  /** ฟอนต์/ขนาด/สีตัวอักษรหน้าลูกค้า (ดู customer-text.ts) — ไม่ตั้ง = เหมือนเดิม */
  customerText?: CustomerTextConfig;
  branding?: {
    /** สีหลัก (ปุ่ม, ลิงก์เด่น) */
    primary: string;
    /** สีไฮไลท์ (พื้นหลังนุ่ม ๆ, แถบ, badge) */
    accent: string;
    /** สีตัวอักษรหัวข้อ/โลโก้ */
    heading: string;
    /** สีพื้นหลังหลักทั้งเว็บ (ใช้เป็นค่าตั้งต้น/สีทึบเมื่อไม่ได้เปิดไล่เฉด) */
    background: string;
    /** จุดเริ่มไล่สีพื้นหลัง — ใส่คู่กับ backgroundGradientTo เพื่อเปิดพื้นหลังไล่เฉด */
    backgroundGradientFrom?: string;
    /** จุดจบไล่สีพื้นหลัง */
    backgroundGradientTo?: string;
    /** สีพื้นการ์ด/กล่อง (ทับพื้นหลังหลัก) */
    surface: string;
    /** สีตัวอักษรเนื้อหาทั่วไป */
    text: string;
    /** โลโก้ร้าน — data URL หรือ URL รูป, ไม่ตั้ง = ใช้โลโก้ PetFlow เริ่มต้น */
    logoUrl?: string;
  };
  /** โครงใบเช็กลิสต์ดูแลน้องรายวัน (มื้อ รอบขับถ่าย ช่องเพิ่ม) — ตั้งในหน้าพิมพ์เช็กลิสต์ดูแล › ตั้งค่าแบบฟอร์ม */
  careSheetLayout?: CareSheetConfig;
  /** ของฝากลูกค้า — ปุ่มลัดชื่อของ + การแจ้งเตือน (ใช้เมื่อเปิด automation.belongings) ตั้งที่ ตั้งค่า › รายการ */
  belongings?: BelongingsConfig;
};

/** หัวข้อรายการที่ร้านสร้างเองในหน้าคิดเงิน (ตั้งที่ ตั้งค่า › คิดเงิน) */
export type BillCategory = {
  id: string;
  name: string;
  items: { label: string; amount: number }[];
};

/** ค่าระบบที่ร้านปรับเองได้ — ทุกช่อง optional ไม่ตั้ง = ค่าเริ่มต้นใน src/lib/shop-rules.ts */
export type ShopRules = {
  /** Day Care คิดกี่ % ของราคาห้องต่อคืน (ค่าเริ่มต้น 50) */
  dayCarePercent?: number;
  /** คิวอาบน้ำ 1 คิวใช้เวลากี่นาที — เวลาสิ้นสุดในปฏิทิน (ค่าเริ่มต้น 90) */
  groomDurationMin?: number;
  /** เตือน "คิวชน" เมื่อเวลานัดห่างกันไม่ถึงกี่นาที (ค่าเริ่มต้น 60) */
  groomClashWindowMin?: number;
  /** เลือกไซส์อาบน้ำจากน้ำหนัก: ไม่เกิน smallMaxKg = ไซส์เล็ก · ต่ำกว่า mediumMaxKg = ไซส์กลาง · นอกนั้นใหญ่ */
  groomSizeKg?: { smallMaxKg?: number; mediumMaxKg?: number };
  /** เหตุผลปิดห้อง (ผังห้อง) */
  roomClosureReasons?: string[];
  /** แท็ก "เรื่องที่ช่างต้องรู้" — สุขภาพ/โรคประจำตัว และ นิสัย/พฤติกรรม */
  staffNoteTags?: { medical?: string[]; behavior?: string[] };
  /** ห้องที่แถมทรายฟรีเฉพาะเมื่อพักถึงจำนวนคืนขั้นต่ำ (id ห้อง) — ห้องอื่นแถมทุกคืน */
  litterMinNightsRooms?: string[];
};

/** โซนพื้นที่ให้บริการนอกสถานที่ — ค่าเดินทางต่างกันตามระยะทาง */
export type HomeServiceZone = {
  id: string;
  /** ชื่อโซนที่ลูกค้าเห็น เช่น "ในเมือง (ไม่เกิน 5 กม.)" */
  name: string;
  /** ค่าเดินทางต่อครั้ง (ต่อบ้าน ไม่ใช่ต่อตัว) */
  fee: number;
};

export type HomeServiceConfig = {
  /** ชื่อบริการที่ลูกค้าเห็น — ไม่ตั้ง = "บริการที่บ้าน" */
  label?: string;
  /** คำอธิบายพื้นที่ให้บริการ/เงื่อนไข ที่ลูกค้าเห็นตอนเลือก (เช่น "เฉพาะในเขตอำเภอเมือง ต้องมีที่ล้างน้ำ") */
  note?: string;
  /** โซนและค่าเดินทาง — ว่าง = ไม่แยกโซน ใช้ fee เดียว */
  zones?: HomeServiceZone[];
  /** ค่าเดินทางต่อครั้ง (ใช้เมื่อไม่ได้แยกโซน) */
  fee?: number;
  /** ชื่อรายการในบิล — ไม่ตั้ง = "ค่าบริการนอกสถานที่" */
  feeLabel?: string;
  /** รอบเวลาที่ออกไปบริการได้ (คิวแยกจากหน้าร้าน) — ว่าง = ใช้รอบอาบน้ำหน้าร้าน */
  slots?: string[];
  /** ออกบริการพร้อมกันได้กี่บ้านต่อรอบ (จำนวนทีม/รถ) — ไม่ตั้ง = 1 */
  capacity?: number;
  /** ให้จองนวดที่บ้านได้ด้วย (ไม่ตั้ง = ได้ ถ้าร้านเปิดนวด) */
  massage?: boolean;
};

