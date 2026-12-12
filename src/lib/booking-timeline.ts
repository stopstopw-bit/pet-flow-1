/**
 * ไทม์ไลน์สถานะบนการ์ดนัด — เห็นทันทีว่านัดนี้อยู่ขั้นไหน และเก็บเงินถึงไหนแล้ว
 * (จองแล้ว → ยืนยัน → รับน้อง → พร้อมกลับบ้าน → ชำระเงิน → ปิดงาน)
 *
 * เปิดรายร้าน automation.bookingTimeline (ค่าเริ่มต้นปิด) · เปลี่ยนชื่อ/ซ่อนขั้นได้ใน ตั้งค่า › อัตโนมัติ
 * เก็บใน site_config.bookingTimeline (ไม่แตะตาราง)
 */

export type TimelineStepKey = "booked" | "confirmed" | "arrived" | "ready" | "payment" | "done";

/** ชื่อที่ร้านแก้ได้ — ขั้นชำระเงินมีหลายข้อความตามสถานะบิล */
export type TimelineLabelKey =
  | TimelineStepKey
  | "payNoBill"
  | "payPending"
  | "payDeposit"
  | "payPaid";

export type BookingTimelineConfig = {
  labels?: Partial<Record<TimelineLabelKey, string>>;
  /** ขั้นที่ร้านไม่อยากโชว์ (ขั้นชำระเงินซ่อนไม่ได้ — เป็นเหตุผลหลักของไทม์ไลน์) */
  hidden?: TimelineStepKey[];
  /** นัดเข้าพัก: ชำระให้ครบก่อนรับน้องเข้าพัก (ขั้นชำระเงินอยู่ก่อน "รับน้อง") — ไม่ได้ตั้ง = เปิด · อาบน้ำเรียงเหมือนเดิมเสมอ */
  stayPayFirst?: boolean;
};

export const TIMELINE_STEPS: TimelineStepKey[] = ["booked", "confirmed", "arrived", "ready", "payment", "done"];
/** เข้าพักแบบจ่ายก่อนเข้าพัก */
export const TIMELINE_STEPS_PAY_FIRST: TimelineStepKey[] = ["booked", "confirmed", "payment", "arrived", "ready", "done"];

export function stayPayFirstOn(cfg: BookingTimelineConfig | undefined): boolean {
  return cfg?.stayPayFirst !== false;
}

export const TIMELINE_LABEL_DEFAULTS: Record<TimelineLabelKey, string> = {
  booked: "จองแล้ว",
  confirmed: "ยืนยันแล้ว",
  arrived: "รับน้องแล้ว",
  ready: "พร้อมกลับบ้าน",
  payment: "ชำระเงิน",
  done: "ปิดงาน",
  payNoBill: "ยังไม่ออกบิล",
  payPending: "รอชำระ",
  payDeposit: "มัดจำแล้ว",
  payPaid: "ชำระแล้ว",
};

/** รายการช่องให้ร้านแก้ในหน้าตั้งค่า (ลำดับ = ลำดับที่โชว์) */
export const TIMELINE_LABEL_FIELDS: { key: TimelineLabelKey; label: string; hint?: string }[] = [
  { key: "booked", label: "ขั้น 1 · จองแล้ว" },
  { key: "confirmed", label: "ขั้น 2 · ยืนยันนัด" },
  { key: "arrived", label: "ขั้น 3 · น้องมาถึงร้าน", hint: "ขึ้นเองเมื่อถึงวัน/เวลานัด" },
  { key: "ready", label: "ขั้น 4 · พร้อมกลับบ้าน" },
  { key: "payment", label: "ขั้น 5 · ชำระเงิน (ชื่อขั้น)" },
  { key: "payNoBill", label: "ชำระเงิน: ยังไม่มีบิล" },
  { key: "payPending", label: "ชำระเงิน: ออกบิลแล้วรอเงิน", hint: "ต่อท้ายด้วยยอดค้างให้อัตโนมัติ" },
  { key: "payDeposit", label: "ชำระเงิน: รับมัดจำแล้ว", hint: "ต่อท้ายด้วยยอดค้างให้อัตโนมัติ" },
  { key: "payPaid", label: "ชำระเงิน: จ่ายครบ" },
  { key: "done", label: "ขั้น 6 · ปิดงาน" },
];

export function timelineLabel(cfg: BookingTimelineConfig | undefined, key: TimelineLabelKey): string {
  const v = cfg?.labels?.[key]?.trim();
  return v || TIMELINE_LABEL_DEFAULTS[key];
}

export type TimelineInvoice = {
  status: string;
  total: number;
  deposit?: number;
  depositReceivedAt?: string;
} | null;

export type TimelineStepState = "done" | "current" | "todo" | "warn";

export type TimelineStep = {
  key: TimelineStepKey;
  label: string;
  state: TimelineStepState;
};

export type TimelineInput = {
  /** effectiveBookingStatus ของการ์ด */
  stage: string;
  allConfirmed: boolean;
  /** ถึงวัน/เวลานัดแล้ว (bookingStarted) */
  started: boolean;
  /** undefined = ยังโหลดบิลไม่เสร็จ · null = ยังไม่มีบิล */
  invoice: TimelineInvoice | undefined;
  /** นัดเข้าพัก (ห้องพัก) — ใช้ลำดับจ่ายก่อนเข้าพักถ้าร้านเปิดไว้ */
  stay?: boolean;
};

/** ยอดค้างจริง (หักมัดจำที่รับแล้ว) */
export function invoiceDue(inv: NonNullable<TimelineInvoice>): number {
  return Math.max(0, inv.total - (inv.depositReceivedAt ? inv.deposit || 0 : 0));
}

/** ข้อความขั้นชำระเงินตามสถานะบิล */
export function paymentLabel(cfg: BookingTimelineConfig | undefined, inv: TimelineInvoice | undefined): string {
  if (inv === undefined) return timelineLabel(cfg, "payment");
  if (!inv) return timelineLabel(cfg, "payNoBill");
  if (inv.status === "paid") return timelineLabel(cfg, "payPaid");
  const due = invoiceDue(inv).toLocaleString();
  if (inv.depositReceivedAt && (inv.deposit || 0) > 0) return `${timelineLabel(cfg, "payDeposit")} · ค้าง ${due}฿`;
  return `${timelineLabel(cfg, "payPending")} ${due}฿`;
}

/**
 * คิดสถานะทุกขั้น — ขั้นชำระเงินเดินแยกจากงาน (รับมัดจำ/จ่ายก่อนก็ได้)
 * ขั้นแรกที่ยังไม่เสร็จ = "ตอนนี้" · พร้อมกลับบ้านแล้วแต่ยังไม่จ่าย = ชำระเงินขึ้นสีเตือน
 */
export function bookingTimeline(cfg: BookingTimelineConfig | undefined, x: TimelineInput): TimelineStep[] {
  const ready = x.stage === "ready" || x.stage === "done";
  const paid = x.invoice?.status === "paid";
  const billed = !!x.invoice;
  const doneMap: Record<TimelineStepKey, boolean> = {
    booked: true,
    confirmed: x.allConfirmed || x.started || ready || billed,
    arrived: x.started || ready,
    ready,
    payment: paid,
    done: x.stage === "done",
  };
  const hidden = new Set<TimelineStepKey>((cfg?.hidden || []).filter((k) => k !== "payment"));
  const payFirst = !!x.stay && stayPayFirstOn(cfg);
  const keys = (payFirst ? TIMELINE_STEPS_PAY_FIRST : TIMELINE_STEPS).filter((k) => !hidden.has(k));
  const firstTodo = keys.find((k) => !doneMap[k]);
  return keys.map((key) => {
    let state: TimelineStepState = doneMap[key] ? "done" : key === firstTodo ? "current" : "todo";
    // งานเสร็จแล้ว (พร้อมกลับ/ปิดงาน) แต่เงินยังไม่ครบ → เตือนที่ขั้นชำระเงิน
    // เข้าพักแบบจ่ายก่อน: ถึงวันเข้าพักแล้วยังไม่จ่ายครบ = เตือนเลย
    const late = ready || (payFirst && doneMap.arrived);
    if (key === "payment" && !paid && (late || billed)) state = late ? "warn" : state === "todo" ? "current" : state;
    return {
      key,
      label: key === "payment" ? paymentLabel(cfg, x.invoice) : timelineLabel(cfg, key),
      state,
    };
  });
}
