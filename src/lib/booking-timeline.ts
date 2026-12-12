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
  | "payPaid"
  | "unpaidAlert";

export type BookingTimelineConfig = {
  labels?: Partial<Record<TimelineLabelKey, string>>;
  /** ขั้นที่ร้านไม่อยากโชว์ (ขั้นชำระเงินซ่อนไม่ได้ — เป็นเหตุผลหลักของไทม์ไลน์) */
  hidden?: TimelineStepKey[];
  /** ป้ายเตือน "ยังไม่ได้เก็บเงิน" บนการ์ดเมื่อน้องมาถึงแล้วแต่ยังไม่ออกบิล/ยังไม่จ่ายครบ — ไม่ได้ตั้ง = เปิด */
  unpaidAlert?: boolean;
};

export const TIMELINE_STEPS: TimelineStepKey[] = ["booked", "confirmed", "arrived", "ready", "payment", "done"];
/** เคสที่จ่ายครบก่อนน้องมาถึง — ขั้นชำระเงินสลับขึ้นไปก่อน "รับน้อง" */
export const TIMELINE_STEPS_PAID_FIRST: TimelineStepKey[] = ["booked", "confirmed", "payment", "arrived", "ready", "done"];

export function unpaidAlertOn(cfg: BookingTimelineConfig | undefined): boolean {
  return cfg?.unpaidAlert !== false;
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
  unpaidAlert: "ยังไม่ได้เก็บเงิน",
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
  { key: "unpaidAlert", label: "ป้ายเตือนบนการ์ด", hint: "ขึ้นเมื่อน้องมาถึงแล้วแต่ยังไม่ออกบิล/ยังไม่จ่ายครบ" },
];

export function timelineLabel(cfg: BookingTimelineConfig | undefined, key: TimelineLabelKey): string {
  const v = cfg?.labels?.[key]?.trim();
  return v || TIMELINE_LABEL_DEFAULTS[key];
}

export type TimelineInvoice = {
  status: string;
  total: number;
  paidAt?: string;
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
  /** วันเริ่มนัด (เช็คอิน/วันอาบ) YYYY-MM-DD — ดูว่าจ่ายก่อนน้องมาถึงไหม */
  startDate?: string;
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

/** วันที่ไทยของเวลา ISO */
function bkkDate(iso: string): string {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? "" : new Date(t + 7 * 3600_000).toISOString().slice(0, 10);
}

/** เคสนี้จ่ายครบก่อนน้องมาถึงไหม (ยังไม่ถึงวันนัดแต่จ่ายแล้ว หรือวันที่จ่ายก่อนวันนัด) */
export function paidBeforeStart(x: Pick<TimelineInput, "invoice" | "started" | "startDate">): boolean {
  const inv = x.invoice;
  if (!inv || inv.status !== "paid") return false;
  if (!x.started) return true;
  const paidDay = inv.paidAt ? bkkDate(inv.paidAt) : "";
  return !!paidDay && !!x.startDate && paidDay < x.startDate.slice(0, 10);
}

/** ข้อความป้ายเตือนยังไม่เก็บเงิน — null = ไม่ต้องเตือน (ปิดไว้ / ยังไม่ถึงวัน / จ่ายแล้ว / ยังโหลดบิล) */
export function unpaidAlert(cfg: BookingTimelineConfig | undefined, x: TimelineInput): string | null {
  if (!unpaidAlertOn(cfg) || x.invoice === undefined) return null;
  const ready = x.stage === "ready" || x.stage === "done";
  if (!x.started && !ready) return null;
  if (x.invoice?.status === "paid") return null;
  const head = timelineLabel(cfg, "unpaidAlert");
  if (!x.invoice) return `${head} · ${timelineLabel(cfg, "payNoBill")}`;
  return `${head} · ค้าง ${invoiceDue(x.invoice).toLocaleString()}฿`;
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
  // ดูเป็นรายเคส: จ่ายครบก่อนน้องมาถึง → ชำระเงินขึ้นก่อน "รับน้อง" · นอกนั้นอยู่ท้าย (จ่ายตอนรับกลับ)
  const keys = (paidBeforeStart(x) ? TIMELINE_STEPS_PAID_FIRST : TIMELINE_STEPS).filter((k) => !hidden.has(k));
  const firstTodo = keys.find((k) => !doneMap[k]);
  return keys.map((key) => {
    let state: TimelineStepState = doneMap[key] ? "done" : key === firstTodo ? "current" : "todo";
    // งานเสร็จแล้ว (พร้อมกลับ/ปิดงาน) แต่เงินยังไม่ครบ → เตือนที่ขั้นชำระเงิน
    // น้องมาถึงแล้ว/พร้อมกลับแล้วแต่ยังไม่จ่ายครบ = เตือน
    const late = ready || doneMap.arrived;
    if (key === "payment" && !paid && (late || billed)) state = late ? "warn" : state === "todo" ? "current" : state;
    return {
      key,
      label: key === "payment" ? paymentLabel(cfg, x.invoice) : timelineLabel(cfg, key),
      state,
    };
  });
}
