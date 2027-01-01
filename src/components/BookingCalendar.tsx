"use client";

import { configInView, knownBranchId, patchForBranch, readBranchCookie, roomsInView } from "@/lib/branches";
import { groomUsesCard } from "@/lib/intake-rules";
import { isDayCareStay } from "@/lib/day-care";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icon";
import { Avatar, EmptyState, MoreMenu, Segmented } from "@/components/ui";
import { BookingEditModal, type EditableBooking } from "@/components/BookingEditModal";
import { CustomerSendButtons } from "@/components/CustomerSendButtons";
import { VaccinePhotosAdmin } from "@/components/VaccinePhotosAdmin";
import { IntakeAnswers } from "@/components/IntakeAnswers";
import { INVOICE_CHANGED_EVENT, InvoiceActionButtons } from "@/components/InvoiceActionButtons";
import { bookingOnDate } from "@/lib/booking-customer-match";
import { toast } from "@/components/Toast";
import { PreviewSendModal } from "@/components/PreviewSendModal";
import {
  bathsMissingFromBill,
  bookingGroupKey,
  groupBookings,
  separateBathIds,
  stayForGroom,
  type BathBillLike,
} from "@/lib/booking-group";
import { StayNoteBox } from "@/components/StayNoteBox";
import { BelongingsBox, useBelongings } from "@/components/BelongingsBox";
import { belongingsFor, hasBelongings, resolveBelongings, type BelongingsConfig } from "@/lib/belongings-shared";
import {
  attachClosures,
  buildRoomBoard,
  roomCapacity,
  roomPricing,
  freeUnitsForRange,
  compositionOf,
  nightsBetween,
  typeAvailability,
  type RoomClosure,
  suggestRoomMoves,
  nearestUnitSet,
  shortNightRange,
  type NearestUnitSet,
} from "@/lib/room-board";
import { householdRoomSummary, roomOn, roomSummary } from "@/lib/room-segments";
import { RoomClosureSheet } from "@/components/RoomClosureSheet";
import { RoomMoveSheet } from "@/components/RoomMoveSheet";
import { AddCatsSheet } from "@/components/AddCatsSheet";
import { BOOKING_STATUS_LABELS, type BookingStatus } from "@/lib/business";
import { bookingStarted, effectiveBookingStatus } from "@/lib/booking-status";
import { bookingTimeline, unpaidAlert, type BookingTimelineConfig, type TimelineInvoice } from "@/lib/booking-timeline";
import { BookingTimeline } from "@/components/BookingTimeline";
import { GROOM_PROGRAMS, lookupGroomPrograms, type GroomProgram } from "@/lib/grooming-prices";
import { hasTransport, transportLabel } from "@/lib/transport";
import { DEPOSIT_STATUS_LABEL } from "@/lib/booking-deposit";
import { GroomClashNote, confirmClashes, useGroomClashes } from "@/components/GroomClashNote";
import { addDaysIso, nightsBetweenIso } from "@/lib/stay-line";
import { formatThaiDateShort } from "@/lib/format-thai-date";
import { bangkokToday } from "@/lib/bangkok-date";
import { roomColorMap } from "@/lib/room-colors";
import { dayEntries, dayMoveLabel, dayMoves, firstMoveTime, type DayMove } from "@/lib/day-moves";
import { bookingExtras, type BookingExtra, type ExtraInvoiceLike } from "@/lib/booking-extras";

type CalendarDay = EditableBooking & {
  customerId?: string;
  /** ร้านหลายสาขา: ชื่อสาขาของนัด — โชว์ตอนดู "ทุกสาขา" */
  branchName?: string;
  /** ป้ายเตือนของแมวตัวนี้ — หลังบ้านเท่านั้น (API ไม่ส่งให้ฝั่งลูกค้า) */
  catMedical?: string;
  catStaffNote?: string;
  catPrivateNote?: string;
  /** ประวัติชัก/ช็อค + การแพ้ จากหน้าสมัคร (ส่งมาเมื่อร้านเปิด petHealthTags) */
  catSeizure?: string;
  catAllergy?: string;
  careNote?: string;
  consentAcceptedAt?: string;
  consentSignature?: string;
  arrivalTime?: string;
  pickupTime?: string;
  /** ลูกค้าจองเองผ่านแอป — รอร้านกดรับคิว (ไม่ใช่รอลูกค้าตอบรับ) */
  selfBooked?: boolean;
  createdAt?: string;
};

// ชื่อลูกค้า/ชื่อน้องบนการ์ดนัด — กดแล้วเปิดหน้าข้อมูลลูกค้า (ไม่มี customerId = ข้อความธรรมดา)
function CustomerLink({
  customerId,
  plain = false,
  children,
}: {
  customerId?: string;
  plain?: boolean;
  children: ReactNode;
}) {
  if (!customerId) return <>{children}</>;
  return (
    <Link
      href={`/admin/customers?id=${encodeURIComponent(customerId)}`}
      className={plain ? "shrink-0" : "underline decoration-dotted decoration-1 underline-offset-[3px] hover:decoration-solid"}
    >
      {children}
    </Link>
  );
}

function formatThaiDateTime(iso: string) {
  const d = new Date(iso);
  const day = formatThaiDate(iso.slice(0, 10));
  const time = d.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" });
  return `${day} ${time} น.`;
}

function bookingWhen(b: CalendarDay) {
  if (b.service === "room" || b.checkin) {
    if (isDayCareStay({ ...b, service: "room" })) return `Day Care ${b.checkin}`;
    return `${b.checkin || b.date}${b.checkout ? ` → ${b.checkout}` : ""}`;
  }
  return `${b.date} ${b.time || ""}`.trim();
}

/** ปุ่ม "ออกบิล" ที่รู้สถานะบิลของนัดนี้ — กันออกบิลซ้ำ (1 นัด = 1 บิลเท่านั้น) */
function BillButton({
  bookingId,
  onPaidState,
  onInvoice,
}: {
  bookingId: string;
  /** ส่งบิลของนัดนี้ให้การ์ดแม่ (ไทม์ไลน์สถานะใช้บอกว่ารอชำระ/มัดจำ/จ่ายแล้ว) — null = ยังไม่มีบิล */
  onInvoice?: (inv: TimelineInvoice) => void;
  /** แจ้งการ์ดแม่ว่าบิลของนัดนี้จ่ายจบแล้วหรือยัง — เอาไว้ติดป้าย "จบเคส" ทั้งใบ */
  onPaidState?: (paid: boolean) => void;
}) {
  const [inv, setInv] = useState<
    | { id: string; status: string; total: number; deposit?: number; depositReceivedAt?: string }
    | null
    | undefined
  >(undefined);

  useEffect(() => {
    let alive = true;
    const fetchInv = () =>
      fetch(`/api/invoices?bookingId=${bookingId}`)
        .then((r) => r.json())
        .then((d) => {
          if (!alive) return;
          setInv(d.invoice || null);
          onPaidState?.(d.invoice?.status === "paid");
          onInvoice?.(d.invoice || null);
        })
        .catch(() => {
          if (alive) setInv(null);
        });
    fetchInv();
    // รับเงิน/มัดจำ/ยกเลิกชำระจากปุ่มบนการ์ด → โหลดบิลใหม่ ป้ายบิล + ไทม์ไลน์ขยับตามทันที
    window.addEventListener(INVOICE_CHANGED_EVENT, fetchInv);
    return () => {
      alive = false;
      window.removeEventListener(INVOICE_CHANGED_EVENT, fetchInv);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingId]);

  const chip =
    "flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-extrabold";
  if (inv === undefined) {
    return (
      <span className={`${chip} bg-paper text-brown-faint`} aria-label="กำลังโหลดบิล">
        <Icon name="receipt" size={16} />…
      </span>
    );
  }
  if (inv?.status === "paid") {
    return (
      <span className={`${chip} bg-ok/15 text-ok`} title={`บิลปิดแล้ว (${inv.total.toLocaleString()}฿)`}>
        <Icon name="check" size={16} strokeWidth={2.2} />
        ปิดบิล {inv.total.toLocaleString()}฿
      </span>
    );
  }
  if (inv) {
    // รับมัดจำแล้ว → ป้ายบอกยอดที่ยังค้างจริง (เดิมโชว์ยอดเต็มทั้งที่จ่ายมาแล้วบางส่วน)
    const due = Math.max(0, inv.total - (inv.depositReceivedAt ? inv.deposit || 0 : 0));
    return (
      <Link
        href={`/admin/billing?bookingId=${bookingId}`}
        title={`แก้ไขบิล (${inv.total.toLocaleString()}฿ · ค้างอยู่ ${due.toLocaleString()}฿)`}
        className={`${chip} border border-honey-deep/50 bg-honey/20 text-petflow-chocolate`}
      >
        <Icon name="receipt" size={16} />
        บิลค้าง {due.toLocaleString()}฿
      </Link>
    );
  }
  return (
    <Link
      href={`/admin/billing?bookingId=${bookingId}`}
      className={`${chip} border border-petflow-line bg-card text-petflow-chocolate`}
    >
      <Icon name="receipt" size={16} />
      ออกบิล
    </Link>
  );
}

function formatThaiDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  const months = [
    "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.",
    "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค.",
  ];
  return `${d} ${months[m - 1]} ${y}`;
}

/** ตารางนัด + รายการนัดรายวัน — ใช้ในหน้า /admin/schedule */
/**
 * รายการย่อในตารางสัปดาห์/รายวัน — แถบสีซ้ายบอกสถานะทันทีโดยไม่ต้องอ่าน
 * เขียว = เข้าพัก · น้ำตาลเข้ม = ยืนยันแล้ว · เหลือง = ยังไม่ยืนยัน
 */
/**
 * ป้ายเตือนต่อแมว — สิ่งที่ช่าง/พนักงานต้องรู้ก่อนจับน้อง โดยไม่ต้องเปิดหน้าลูกค้า
 * โน้ตลับร้านเป็นสีแดงเพราะเป็นเรื่องความปลอดภัย (กัด/ข่วน) ไม่ใช่ข้อมูลทั่วไป
 * การ์ดของบ้านที่มีหลายตัวจะติดชื่อน้องกำกับ จะได้ไม่สับสนว่าป้ายของตัวไหน
 */
/** คำตอบที่แปลว่า "ไม่มี" — ไม่ต้องขึ้นป้าย */
function noneText(v?: string) {
  const s = String(v ?? "").trim().toLowerCase();
  return !s || ["-", "ไม่มี", "ไม่เคย", "no", "none", "ไม่", "ปกติ", "ไม่มีค่ะ", "ไม่มีครับ"].includes(s);
}

function CatTags({ group }: { group: CalendarDay[] }) {
  const rows = group
    .map((b) => ({
      name: b.catName,
      tags: [
        b.catPrivateNote ? { text: b.catPrivateNote, kind: "danger" as const } : null,
        // ข้อมูลสุขภาพจากหน้าสมัคร — API ส่งมาเฉพาะร้านที่เปิดฟีเจอร์นี้
        !noneText(b.catSeizure) ? { text: `เคยชัก/ช็อค: ${b.catSeizure!.trim()}`, kind: "danger" as const } : null,
        !noneText(b.catAllergy) ? { text: `แพ้: ${b.catAllergy!.trim()}`, kind: "danger" as const } : null,
        b.catMedical && b.catMedical !== "ไม่มี"
          ? { text: b.catMedical, kind: "warn" as const }
          : null,
        b.catStaffNote ? { text: b.catStaffNote, kind: "info" as const } : null,
      ].filter(Boolean) as { text: string; kind: "danger" | "warn" | "info" }[],
    }))
    .filter((r) => r.tags.length > 0);
  if (rows.length === 0) return null;

  const many = group.length > 1;
  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      {rows.flatMap((r) =>
        r.tags.map((tag, i) => (
          <span
            key={`${r.name}-${i}`}
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${
              tag.kind === "danger"
                ? "bg-red-50 text-red-700 ring-1 ring-red-200"
                : tag.kind === "warn"
                  ? "bg-wait/15 text-wait"
                  : "bg-latte/20 text-brown"
            }`}
          >
            {tag.kind === "danger" && <Icon name="alert" size={12} strokeWidth={2.2} />}
            {many ? `${r.name}: ` : ""}
            {tag.text}
          </span>
        ))
      )}
    </div>
  );
}

/**
 * งานเพิ่มที่ร้านใส่ไว้ในบิล (ไถขน อาบน้ำ ฯลฯ) — เมื่อก่อนออกบิลแล้วการ์ดนัดไม่บอก
 * พนักงานเลยไม่รู้ว่าน้องตัวนี้ต้องทำอะไรเพิ่ม · บ้านหลายตัวติดชื่อน้องที่บิลระบุไว้
 */
function ExtrasNote({
  extras,
  many,
  skipGrooming,
}: {
  extras: BookingExtra[];
  many: boolean;
  skipGrooming?: boolean;
}) {
  const shown = extras.filter((x) => !(skipGrooming && x.grooming));
  if (!shown.length) return null;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1">
      <span className="text-[11px] font-extrabold text-wait">งานเพิ่มในบิล:</span>
      {shown.map((x, i) => (
        <span
          key={`${x.text}-${i}`}
          className="inline-flex items-center gap-1 rounded-full bg-wait/15 px-2 py-0.5 text-[11px] font-bold text-wait"
        >
          <Icon name="plus" size={11} strokeWidth={2.4} />
          {many && x.cats.length ? `${x.cats.join(", ")}: ` : ""}
          {x.text}
        </span>
      ))}
    </div>
  );
}

function MiniEntry({
  group,
  move,
  onClick,
}: {
  group: CalendarDay[];
  /** มาส่ง/มารับ/อาบน้ำ ของวันนี้ — ไม่ส่งมา = แสดงแบบเดิม */
  move?: DayMove;
  onClick: () => void;
}) {
  const b = group[0];
  const isRoom = b.service === "room";
  const confirmed = group.every((x) => x.status === "confirmed");
  const names = group.map((x) => x.catName).join(", ");
  const moveWord = move && move.kind !== "stay" && move.kind !== "groom" ? dayMoveLabel(move.kind, b.transport) : "";
  const time = move ? move.time : b.time || "";
  return (
    <button
      type="button"
      onClick={onClick}
      title={`${moveWord ? `${moveWord} ` : ""}${names} · ${b.customerName}`}
      className={`block w-full truncate rounded-lg border-l-[3px] px-1.5 py-1 text-left text-[10px] font-bold leading-tight ${
        isRoom
          ? "border-ok bg-sage/20 text-brown"
          : confirmed
            ? "border-latte-deep bg-latte/20 text-petflow-chocolate"
            : "border-honey-deep bg-honey/25 text-petflow-chocolate"
      }`}
    >
      {time ? (
        `${time} `
      ) : (
        <Icon name={isRoom ? "bed" : "bath"} size={11} className="mr-0.5 inline align-[-2px]" />
      )}
      {moveWord && (
        <span
          className={`mr-1 rounded px-1 text-[9px] font-extrabold ${
            move!.kind === "in" ? "bg-ok text-white" : "bg-latte-deep text-white"
          }`}
        >
          {moveWord}
        </span>
      )}
      {names}
      <span className="font-normal text-brown-faint"> · {b.customerName}</span>
      {b.branchName && !readBranchCookie() && (
        <span className="font-normal text-latte-deep"> · {b.branchName}</span>
      )}
      {moveWord && !time && <span className="font-normal text-wait"> · ยังไม่แจ้งเวลา</span>}
    </button>
  );
}

/** จัดการนัดของบ้านที่มาหลายตัว — เลือกทำทั้งบ้าน หรือแก้/ยกเลิกทีละตัว */
function GroupManageSheet({
  group,
  onClose,
  onEdit,
  onMove,
  onExtend,
  onAddCat,
  onCancel,
}: {
  group: CalendarDay[];
  onClose: () => void;
  onEdit: (b: CalendarDay) => void;
  onMove: () => void;
  onExtend?: () => void;
  onAddCat: () => void;
  onCancel: (list: CalendarDay[]) => void;
}) {
  const b = group[0];
  const isStay = b.service === "room" || !!b.checkin;
  const whole: { label: string; icon: string; run: () => void }[] = [
    { label: isStay ? "เลื่อนวันเข้าพัก" : "เลื่อนนัด", icon: "calendar", run: onMove },
    ...(onExtend ? [{ label: "ต่อคืน", icon: "bed", run: onExtend }] : []),
    { label: "เพิ่มน้อง", icon: "plus", run: onAddCat },
  ];
  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-petflow-chocolate/40 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-card px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-petflow sm:rounded-petflow sm:p-5"
      >
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-petflow-line sm:hidden" />
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">Manage</p>
            <h2 className="truncate text-lg font-extrabold text-petflow-chocolate">
              {b.customerName} · {group.length} ตัว
            </h2>
          </div>
          <button
            type="button"
            aria-label="ปิด"
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-paper text-brown"
          >
            <Icon name="x" size={18} />
          </button>
        </div>

        <p className="mb-2 text-xs font-bold text-brown-soft">ทั้งบ้าน</p>
        <div className={`mb-5 grid gap-2 ${whole.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
          {whole.map((a) => (
            <button
              key={a.label}
              type="button"
              onClick={a.run}
              className="flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-petflow-sm bg-paper px-2 text-xs font-bold text-petflow-chocolate"
            >
              <Icon name={a.icon} size={18} />
              {a.label}
            </button>
          ))}
        </div>

        <p className="mb-2 text-xs font-bold text-brown-soft">รายตัว</p>
        <ul className="mb-4 divide-y divide-petflow-line overflow-hidden rounded-petflow-sm border border-petflow-line">
          {group.map((x) => (
            <li key={x.id} className="flex items-center gap-2 bg-card py-1.5 pl-3 pr-1.5">
              <span className="min-w-0 flex-1 truncate text-sm font-bold text-brown">{x.catName}</span>
              <button
                type="button"
                onClick={() => onEdit(x)}
                className="flex min-h-[40px] items-center gap-1 rounded-full bg-paper px-3 text-xs font-bold text-petflow-chocolate"
              >
                <Icon name="edit" size={14} />
                แก้ไข
              </button>
              <button
                type="button"
                aria-label={`ยกเลิก ${x.catName}`}
                onClick={() => onCancel([x])}
                className="flex h-10 w-10 items-center justify-center rounded-full text-red-600"
              >
                <Icon name="trash" size={16} />
              </button>
            </li>
          ))}
        </ul>

        <button
          type="button"
          onClick={() => onCancel(group)}
          className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full text-sm font-bold text-red-600"
        >
          <Icon name="trash" size={16} />
          ยกเลิกทั้งบ้าน
        </button>
      </div>
    </div>
  );
}

const LOCK_OUT_DAY_KEY = "petflow.rangeCheck.lockOutDay";

/**
 * ห้องว่างทั้งเดือน — ดูทีเดียวว่าวันไหนยังรับได้ แตะวันเพื่อดูผังห้องของวันนั้น
 * มุม "รายห้อง" = ตารางห้อง × วัน เห็นทีละห้องว่ามีแมวอยู่ช่วงไหน
 * ใส่วันเข้า–ออกแล้วระบบบอกเลยว่าห้องไหนว่างตลอดทั้งช่วง (เช่น 7 → 21)
 */
function RoomMonthAvailability({
  rooms,
  bookings,
  month,
  selected,
  today,
  onMonth,
  onPick,
}: {
  rooms: { id: string; name: string; count?: number; maxCats?: number; composedOf?: { typeId: string; units: number }[]; cats?: { th: string }; extra?: { th: string }; closures?: RoomClosure[] }[];
  bookings: CalendarDay[];
  month: string;
  selected: string;
  today: string;
  onMonth: (ym: string) => void;
  onPick: (dateISO: string) => void;
}) {
  const [typeId, setTypeId] = useState("all");
  const [mode, setMode] = useState<"month" | "units">("month");
  const [rangeIn, setRangeIn] = useState("");
  const [rangeOut, setRangeOut] = useState("");
  // ล็อกวันออกด้วย — ยังไม่รู้ว่าลูกค้าจะมารับกี่โมง ห้องที่มีบ้านอื่นเข้าวันออกของเราจึงนับว่าไม่ว่าง
  // ร้านเปิด/ปิดเองได้ในกล่องเช็คว่าง (จำค่าไว้ในเครื่อง) — ค่าเริ่มต้นปิด เช็คเหมือนเดิม
  const [lockOutDay, setLockOutDayState] = useState(false);
  useEffect(() => {
    try {
      const v = localStorage.getItem(LOCK_OUT_DAY_KEY);
      if (v === "0" || v === "1") setLockOutDayState(v === "1");
    } catch {
      /* ignore */
    }
  }, []);
  const setLockOutDay = (v: boolean) => {
    setLockOutDayState(v);
    try {
      localStorage.setItem(LOCK_OUT_DAY_KEY, v ? "1" : "0");
    } catch {
      /* ignore */
    }
  };
  const gridRef = useRef<HTMLDivElement>(null);
  const physical = rooms.filter((r) => (r.count || 0) > 0);
  const [y, m] = month.split("-").map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const startPad = new Date(y, m - 1, 1).getDay();

  const boardRooms = useMemo(
    () =>
      rooms.map((r) => ({
        id: r.id,
        name: r.name,
        count: r.count || 0,
        maxCats: roomCapacity(r),
        baseCats: roomPricing(r).base,
        composedOf: r.composedOf,
        closures: r.closures,
      })),
    [rooms]
  );

  const days = useMemo(
    () =>
      Array.from({ length: daysInMonth }, (_, i) => {
        const key = `${month}-${String(i + 1).padStart(2, "0")}`;
        return { key, day: i + 1, weekday: new Date(y, m - 1, i + 1).getDay(), board: buildRoomBoard(boardRooms, bookings, key) };
      }),
    [boardRooms, bookings, month, daysInMonth, y, m]
  );
  const dayStats = days.map((d) => {
    const t = typeId === "all" ? null : d.board.byType.find((x) => x.typeId === typeId);
    return { ...d, free: t ? t.free : d.board.free, total: t ? t.total : d.board.totalUnits };
  });

  // ช่วงที่ลูกค้าขอ — นับเป็นคืน วันออกไม่ใช้ห้อง (7 → 21 = 14 คืน)
  const rangeOk = !!rangeIn && !!rangeOut && rangeOut > rangeIn;
  const nights = rangeOk ? nightsBetween(rangeIn, rangeOut) : [];
  // ล็อกวันออก = เช็คถึงวันออกด้วย (นับเหมือนคืนวันออกยังใช้ห้องอยู่ บ้านอื่นเข้าวันนั้นไม่ได้)
  const checkUntil = rangeOk && lockOutDay ? addDaysIso(rangeOut, 1) : rangeOut;
  const inRange = (key: string) => rangeOk && key >= rangeIn && key < checkUntil;
  const rangeResults = useMemo(() => {
    if (!rangeOk) return [];
    return rooms
      .filter((r) => (r.count || 0) > 0 || compositionOf(r.id, boardRooms))
      .map((r) => {
        const a = typeAvailability(boardRooms, bookings, r.id, rangeIn, checkUntil);
        const linked = !!compositionOf(r.id, boardRooms);
        const units = linked ? [] : freeUnitsForRange(boardRooms, bookings, r.id, rangeIn, checkUntil);
        // ห้องเดี่ยวต้องเป็นห้องเดิมตลอดช่วง — นับเฉพาะห้องที่ว่างทุกคืน ไม่ใช่ยอดว่างรายคืน
        // (ยอดรายคืนอาจว่าง แต่ต้องย้ายห้องกลางทาง)
        const free = linked ? a.free : units.length;
        return { id: r.id, name: r.name, free, total: a.total, tightestDate: a.tightestDate, units, needsMove: !linked && a.free > units.length };
      })
      .filter((r) => r.total > 0);
  }, [rooms, boardRooms, bookings, rangeOk, rangeIn, checkUntil]);
  const shownResults = typeId === "all" ? rangeResults : rangeResults.filter((r) => r.id === typeId);
  const freeUnitSet = new Set(rangeResults.flatMap((r) => r.units.map((u) => `${r.id}#${u}`)));

  // ตารางรายห้องกว้างกว่าจอมือถือ — เลื่อนไปที่วันเข้า (หรือวันนี้) ให้เห็นช่วงที่สนใจก่อน
  const focusDay = rangeOk && rangeIn.startsWith(month) ? rangeIn : today.startsWith(month) ? today : "";
  useEffect(() => {
    const box = gridRef.current;
    if (mode !== "units" || !box || !focusDay) return;
    const col = box.querySelector<HTMLElement>(`[data-day="${focusDay}"]`);
    if (col) box.scrollLeft = Math.max(0, col.offsetLeft - 100);
  }, [mode, focusDay]);

  const shift = (delta: number) => {
    const d = new Date(y, m - 1 + delta, 1);
    onMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };
  const fullDays = dayStats.filter((d) => d.total > 0 && d.free <= 0).length;
  const unitRows = physical
    .filter((t) => typeId === "all" || t.id === typeId)
    .flatMap((t) => Array.from({ length: t.count || 0 }, (_, i) => ({ typeId: t.id, typeName: t.name, unit: i + 1 })));

  return (
    <div className="mb-4 rounded-petflow-sm border border-petflow-line bg-paper/50 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">Month</p>
          <p className="truncate text-sm font-extrabold text-petflow-chocolate">
            ห้องว่าง เดือน {m}/{y}
          </p>
          <p className="text-[10px] text-brown-faint">
            {fullDays > 0 ? `เต็ม ${fullDays} วัน` : "ยังไม่มีวันที่เต็ม"} · แตะวันเพื่อดูผังห้อง
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            aria-label="เดือนก่อน"
            onClick={() => shift(-1)}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-card text-brown"
          >
            <Icon name="back" size={16} />
          </button>
          <button
            type="button"
            aria-label="เดือนถัดไป"
            onClick={() => shift(1)}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-card text-brown"
          >
            <Icon name="chevron" size={16} />
          </button>
        </div>
      </div>

      {/* เช็คว่างทั้งช่วง — ใส่วันเข้า/ออกของลูกค้า แล้วไฮไลต์ช่วงนั้นในปฏิทินให้ด้วย */}
      <div className="mb-2.5 rounded-lg bg-card p-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-bold text-brown-soft">เช็คว่างทั้งช่วง</p>
          {(rangeIn || rangeOut) && (
            <button
              type="button"
              aria-label="ล้างช่วงวัน"
              onClick={() => {
                setRangeIn("");
                setRangeOut("");
              }}
              className="flex h-7 w-7 items-center justify-center rounded-full text-brown-faint"
            >
              <Icon name="x" size={14} />
            </button>
          )}
        </div>
        <div className="mt-1 grid grid-cols-2 gap-2">
          <label className="min-w-0 text-[10px] font-bold text-brown-faint">
            เข้า
            <input
              type="date"
              value={rangeIn}
              onChange={(e) => {
                const v = e.target.value;
                setRangeIn(v);
                if (v && (!rangeOut || rangeOut <= v)) setRangeOut(addDaysIso(v, 1));
                if (v && v.slice(0, 7) !== month) onMonth(v.slice(0, 7));
              }}
              className="mt-0.5 block w-full min-w-0 rounded-lg border border-petflow-line bg-paper/40 px-2 py-1.5 text-sm font-bold text-petflow-chocolate"
            />
          </label>
          <label className="min-w-0 text-[10px] font-bold text-brown-faint">
            ออก
            <input
              type="date"
              value={rangeOut}
              min={rangeIn ? addDaysIso(rangeIn, 1) : undefined}
              onChange={(e) => setRangeOut(e.target.value)}
              className="mt-0.5 block w-full min-w-0 rounded-lg border border-petflow-line bg-paper/40 px-2 py-1.5 text-sm font-bold text-petflow-chocolate"
            />
          </label>
        </div>
        <label className="mt-2 flex items-start gap-2 text-[11px] text-brown">
          <input
            type="checkbox"
            checked={lockOutDay}
            onChange={(e) => setLockOutDay(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 accent-[#bd3a6a]"
          />
          <span>
            <span className="font-bold">ล็อกวันออกด้วย</span>
            <span className="block text-[10px] text-brown-faint">
              ยังไม่รู้เวลามารับ — ไม่นับห้องที่มีบ้านอื่นเข้าวันออก ว่าว่าง
            </span>
          </span>
        </label>
        {rangeOk && (
          <div className="mt-2 space-y-1">
            <p className="text-[10px] text-brown-faint">
              {formatThaiDateShort(rangeIn)} → {formatThaiDateShort(rangeOut)} · {nights.length} คืน
              {lockOutDay ? ` · ล็อกวันออก ${formatThaiDateShort(rangeOut)} ด้วย` : ""}
            </p>
            {shownResults.map((r) => (
              <div
                key={r.id}
                className={`flex items-start gap-2 rounded-lg px-2 py-1.5 text-[11px] ${
                  r.free > 0 ? "bg-sage/20 text-brown" : "bg-red-50 text-red-700"
                }`}
              >
                <Icon name={r.free > 0 ? "check" : "x"} size={14} className="mt-px shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="font-extrabold">
                    {r.name} · {r.free > 0 ? `ว่างตลอด ${r.free} ห้อง` : "ไม่ว่างตลอดช่วง"}
                  </p>
                  {r.free > 0 && r.units.length > 0 && (
                    <p className="text-[10px] text-brown-soft">ห้อง {r.units.map((u) => `#${u}`).join(", ")}</p>
                  )}
                  {r.free <= 0 && (
                    <p className="text-[10px]">
                      {r.needsMove
                        ? "ไม่มีห้องเดียวที่ว่างทุกคืน ต้องย้ายห้องกลางทาง"
                        : lockOutDay && r.tightestDate === rangeOut
                          ? `วันออก ${formatThaiDateShort(rangeOut)} มีบ้านอื่นเข้าห้องนี้แล้ว`
                          : `เต็มคืน ${formatThaiDateShort(r.tightestDate)}`}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {physical.length > 1 && (
        <div className="-mx-1 mb-2.5 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
          {[{ id: "all", name: "ทุกห้อง" }, ...physical].map((r) => (
            <button
              key={r.id}
              type="button"
              aria-pressed={typeId === r.id}
              onClick={() => setTypeId(r.id)}
              className={`min-h-[34px] shrink-0 rounded-full border px-3 text-[11px] font-bold transition ${
                typeId === r.id
                  ? "border-petflow-chocolate bg-petflow-chocolate text-white"
                  : "border-petflow-line bg-card text-brown"
              }`}
            >
              {r.name}
            </button>
          ))}
        </div>
      )}

      <Segmented
        value={mode}
        onChange={setMode}
        options={[
          { id: "month", label: "ปฏิทิน", icon: "calendar" },
          { id: "units", label: "รายห้อง", icon: "bed" },
        ]}
        className="mb-2.5"
      />

      {mode === "month" ? (
        <div className="grid grid-cols-7 gap-1 text-center">
          {["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"].map((d) => (
            <div key={d} className="pb-0.5 text-[10px] font-bold text-brown-faint">
              {d}
            </div>
          ))}
          {Array.from({ length: startPad }).map((_, i) => (
            <div key={`pad-${i}`} />
          ))}
          {dayStats.map((d) => {
            const full = d.total > 0 && d.free <= 0;
            const low = !full && d.total > 0 && d.free <= Math.max(1, Math.floor(d.total * 0.2));
            const past = d.key < today;
            const isSelected = d.key === selected;
            const ranged = inRange(d.key);
            return (
              <button
                key={d.key}
                type="button"
                onClick={() => onPick(d.key)}
                aria-label={`${d.day} ว่าง ${Math.max(0, d.free)} ห้อง`}
                className={`flex min-h-[52px] flex-col items-center justify-center gap-0.5 rounded-lg py-1 transition sm:min-h-[72px] lg:min-h-[88px] ${
                  full ? "bg-red-50 text-red-600" : low ? "bg-honey/30 text-petflow-chocolate" : "bg-sage/20 text-brown"
                } ${past ? "opacity-45" : ""} ${
                  ranged
                    ? "outline outline-2 outline-offset-[-2px] outline-petflow-chocolate"
                    : ""
                } ${isSelected ? "ring-2 ring-latte-deep" : d.key === today ? "ring-1 ring-honey-deep" : ""}`}
              >
                <span className="text-sm font-extrabold leading-none sm:text-lg">{d.day}</span>
                <span className="text-[9px] font-bold leading-none sm:text-[11px]">{full ? "เต็ม" : `ว่าง ${d.free}`}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <>
          <div ref={gridRef} className="overflow-x-auto">
            <table className="border-separate border-spacing-[2px] text-[10px]">
              <thead>
                <tr>
                  <th className="sticky left-0 z-10 bg-paper pr-1 text-left font-bold text-brown-faint">ห้อง</th>
                  {days.map((d) => (
                    <th
                      key={d.key}
                      data-day={d.key}
                      className={`w-6 min-w-6 rounded font-bold leading-tight ${
                        inRange(d.key) ? "bg-petflow-chocolate text-white" : d.key === today ? "text-honey-deep" : d.weekday === 0 || d.weekday === 6 ? "text-brown-soft" : "text-brown-faint"
                      }`}
                    >
                      <span className="block text-[8px] font-normal">{["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"][d.weekday]}</span>
                      {d.day}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {unitRows.map((row) => {
                  const okForRange = rangeOk && freeUnitSet.has(`${row.typeId}#${row.unit}`);
                  return (
                    <tr key={`${row.typeId}-${row.unit}`}>
                      <th
                        scope="row"
                        className={`sticky left-0 z-10 max-w-[92px] truncate bg-paper pr-1 text-left font-bold ${
                          okForRange ? "text-ok" : "text-brown"
                        }`}
                        title={`${row.typeName} #${row.unit}`}
                      >
                        {okForRange && <Icon name="check" size={11} className="mr-0.5 inline align-[-2px]" />}
                        {row.typeName.replace(/\s*Room$/i, "")} #{row.unit}
                      </th>
                      {days.map((d) => {
                        const u = d.board.units.find((x) => x.typeId === row.typeId && x.unit === row.unit);
                        const busy = !!u && (u.staying.length > 0 || !!u.partOf);
                        const closed = !!u?.closed && !busy;
                        const who = u?.staying.length
                          ? `${u.staying.map((s) => s.catName).join(", ")} · ${u.staying[0].customerName}`
                          : u?.partOf
                            ? u.partOf
                            : closed
                              ? `ปิด: ${u?.closed?.reason || ""}`
                              : "ว่าง";
                        const ranged = inRange(d.key);
                        return (
                          <td key={d.key} className="p-0">
                            <button
                              type="button"
                              onClick={() => onPick(d.key)}
                              title={`${d.day}/${m} ${row.typeName} #${row.unit} — ${who}`}
                              aria-label={`${d.day} ${row.typeName} ห้อง ${row.unit} ${busy ? "ไม่ว่าง" : closed ? "ปิด" : "ว่าง"}`}
                              className={`block h-7 w-6 rounded ${
                                busy
                                  ? u?.partOf && !u.staying.length
                                    ? "bg-latte/60"
                                    : ranged
                                      ? "bg-red-400"
                                      : "bg-latte-deep"
                                  : closed
                                    ? "bg-[repeating-linear-gradient(45deg,#d9cfc4_0_3px,transparent_3px_6px)]"
                                    : ranged
                                      ? "bg-sage/70"
                                      : "bg-sage/20"
                              } ${d.key < today ? "opacity-45" : ""}`}
                            />
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-brown-soft">
            <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-sage/40" />ว่าง</span>
            <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-latte-deep" />มีน้องพัก</span>
            <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-latte/60" />ใช้เป็นห้องคู่</span>
            <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-[repeating-linear-gradient(45deg,#d9cfc4_0_3px,transparent_3px_6px)]" />ปิดห้อง</span>
            {rangeOk && <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-red-400" />ชนช่วงที่ขอ</span>}
          </div>
        </>
      )}
    </div>
  );
}

export function BookingCalendar() {
  const router = useRouter();
  const [bookings, setBookings] = useState<CalendarDay[]>([]);
  const [selectedDate, setSelectedDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<{ b: CalendarDay; group: CalendarDay[] } | null>(null);
  // เปิดแก้ไขนัด — ถ้าส่ง group มาด้วย (บ้านเดียวกัน นัดเดียวกัน หลายตัว) จะเสนอ
  // "เลื่อนวันให้ทุกตัว" ในโมดัลด้วย ไม่ต้องไล่แก้ทีละตัว
  const openEdit = (b: CalendarDay, group?: CalendarDay[]) =>
    setEditing({ b, group: group && group.length > 1 ? group : [b] });
  // บ้านที่มาหลายตัว — รวมแก้ไข/ยกเลิกทั้งบ้านหรือรายตัวไว้ในแผ่นเดียว แทนเมนูยาวทีละตัว
  // เก็บเป็นรหัสนัด แล้วดึงข้อมูลสดจาก bookings ทุกครั้ง — ลบ/แก้ไขรายตัวแล้วแผ่นนี้ค้างไว้
  // พร้อมข้อมูลใหม่ แก้ต่อได้เลย ปิดเองเมื่อไม่เหลือนัดในบ้านนี้แล้ว
  const [managingIds, setManagingIds] = useState<string[] | null>(null);
  const setManaging = (group: CalendarDay[] | null) => setManagingIds(group ? group.map((x) => x.id) : null);
  const [zoomSignature, setZoomSignature] = useState<string | null>(null);
  // นัดที่บิลจ่ายจบแล้ว (รายงานขึ้นมาจาก BillButton) — ติดป้าย "จบเคส" ให้เห็นชัดทั้งการ์ด
  const [paidCases, setPaidCases] = useState<Record<string, boolean>>({});
  // บิลของแต่ละการ์ด (key = นัดแรกของการ์ด) — ไทม์ไลน์สถานะใช้บอกว่าเก็บเงินถึงไหนแล้ว
  const [cardInvoices, setCardInvoices] = useState<Record<string, TimelineInvoice>>({});
  // ไทม์ไลน์สถานะบนการ์ดนัด (เปิดรายร้าน automation.bookingTimeline ค่าเริ่มต้นปิด)
  const [timelineOn, setTimelineOn] = useState(false);
  const [timelineCfg, setTimelineCfg] = useState<BookingTimelineConfig | undefined>(undefined);
  const [rooms, setRooms] = useState<
    {
      id: string;
      name: string;
      size: string;
      price: number;
      count: number;
      maxCats?: number;
      composedOf?: { typeId: string; units: number }[];
      closures?: RoomClosure[];
      color?: string;
    }[]
  >([]);
  const roomColors = useMemo(() => roomColorMap(rooms), [rooms]);
  const [roomClosures, setRoomClosures] = useState<RoomClosure[]>([]);
  const [applyingMoves, setApplyingMoves] = useState(false);
  /** ห้องที่กำลังตั้งปิด/เปิด (แตะห้องว่างหรือห้องที่ปิดในผังห้อง) */
  /** ห้องที่กำลังย้ายน้องเอง (แตะห้องที่มีน้องในผังห้อง) */
  const [movingUnit, setMovingUnit] = useState<{ typeId: string; typeName: string; unit: number; cats: CalendarDay[] } | null>(null);
  const [closingUnit, setClosingUnit] = useState<{ typeId: string; typeName: string; unit: number; current?: RoomClosure } | null>(null);
  const [groomSlots, setGroomSlots] = useState<string[]>(["09:30", "12:30", "15:30"]);
  const [groomPrograms, setGroomPrograms] = useState<GroomProgram[]>(GROOM_PROGRAMS);
  const [closedDates, setClosedDates] = useState<{ date: string; note?: string }[]>([]);
  const [closedWeekdays, setClosedWeekdays] = useState<number[]>([]);
  /** นัดอาบน้ำของร้านนี้ขอสมุดวัคซีนด้วยไหม (ตั้งค่า › ขอข้อมูลตามบริการ) */
  const [groomVaccine, setGroomVaccine] = useState(false);
  /** นัดอาบน้ำของร้านนี้ขอข้อตกลงอาบน้ำ + กดยินยอมไหม */
  const [groomConsent, setGroomConsent] = useState(false);
  const [togglingClosed, setTogglingClosed] = useState(false);
  /** การ์ดที่รอยืนยันก่อนส่งจริง พร้อมงานที่จะทำต่อเมื่อกดยืนยัน */
  const [stagePreview, setStagePreview] = useState<{
    messages: Record<string, unknown>[];
    run: () => Promise<void>;
  } | null>(null);
  /** กรองรายการตามสถานะ — ไว้กวาดงานค้างเร็วๆ */
  const [statusFilter, setStatusFilter] = useState<BookingStatus | "all">("all");
  const queueRef = useRef<HTMLElement>(null);

  /** นัดที่มีบิลผูกอยู่ — นัดที่ออกบิลแล้วถือว่าลูกค้ามาแล้ว ไม่ต้องรอยืนยัน */
  const [billedIds, setBilledIds] = useState<Set<string>>(new Set());
  // บิลทั้งหมด (เฉพาะ bookingId + รายการ) — ไว้บอก "งานเพิ่มในบิล" (ไถขน อาบน้ำ ฯลฯ) บนการ์ด/ผังห้อง
  const [billList, setBillList] = useState<ExtraInvoiceLike[]>([]);
  // ร้านเปิด "บอกงานเพิ่มในบิล" ในตั้งค่า › อัตโนมัติ (ปิด = ไม่โชว์ เหมือนเดิม)
  const [extrasOn, setExtrasOn] = useState(false);
  // อาบก่อนกลับที่เพิ่มหลังปิดบิลค่าห้อง → ออกบิลแยก (automation.bathSeparateBill)
  const [bathSepOn, setBathSepOn] = useState(false);
  // กันลืมใส่ค่าอาบน้ำในบิลห้องพัก (เปิดรายร้าน automation.bathBillCheck)
  const [bathCheckOn, setBathCheckOn] = useState(false);
  // น้องบ้านเดียวกันคนละห้อง → การ์ดโชว์ทุกห้อง (เปิดรายร้าน automation.householdRooms)
  const [householdRoomsOn, setHouseholdRoomsOn] = useState(false);
  const [stayNotesOn, setStayNotesOn] = useState(false);
  // ของฝากลูกค้า (เปิดรายร้านที่ ตั้งค่า › อัตโนมัติ)
  const [belongingsOn, setBelongingsOn] = useState(false);
  const [belongingsConf, setBelongingsConf] = useState<BelongingsConfig | undefined>();
  const belongingsCfg = resolveBelongings(belongingsConf);
  const belongingsAll = useBelongings(belongingsOn);
  // แผ่นเพิ่มน้องเข้านัดเดิม (เลือกจากรายชื่อลูกค้า) — เปิดรายร้านที่ automation.addPetPicker
  const [petPickerOn, setPetPickerOn] = useState(false);
  const [addingTo, setAddingTo] = useState<CalendarDay[] | null>(null);

  /** 📅 เลื่อนนัดทั้งบ้าน — เปิดหน้าต่างเลือกวัน/เวลาใหม่ แล้วเลื่อนทุกตัวในบ้านพร้อมกัน */
  const [moving, setMoving] = useState<{
    group: CalendarDay[];
    date: string;
    time: string;
    checkin: string;
    checkout: string;
  } | null>(null);
  const [movingBusy, setMovingBusy] = useState(false);
  // คิวอาบน้ำที่ชนกับวัน/เวลาใหม่ (ไม่นับตัวในบ้านที่กำลังเลื่อนเอง)
  const movingGroom = moving && moving.group[0].service !== "room";
  const moveClashes = useGroomClashes(
    movingGroom ? moving.date : "",
    moving?.time || "",
    moving ? moving.group.map((g) => g.id) : []
  );

  const openMove = (group: CalendarDay[]) => {
    const h = group[0];
    setMoving({
      group,
      date: h.date || h.checkin || "",
      time: h.time || "",
      checkin: h.checkin || h.date || "",
      checkout: h.checkout || "",
    });
  };

  const saveMove = async () => {
    if (!moving) return;
    const h = moving.group[0];
    const isRoom = h.service === "room";
    // วันออก = วันเข้า ได้ (Day Care ไม่ค้างคืน) แต่ห้ามก่อนวันเข้า
    if (isRoom && moving.checkout && moving.checkout < moving.checkin) {
      toast("วันออกต้องหลังวันเข้าพักนะ", "error");
      return;
    }
    if (!isRoom && !confirmClashes(moveClashes)) return;
    setMovingBusy(true);
    try {
      const res = await fetch("/api/bookings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: h.id,
          action: "reschedule",
          applyToGroup: true,
          ...(isRoom
            ? { checkin: moving.checkin, checkout: moving.checkout, date: moving.checkin }
            : { date: moving.date, time: moving.time }),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast("เลื่อนนัดไม่สำเร็จ", "error");
        return;
      }
      const inv = data.invoice;
      toast(
        `เลื่อนแล้ว ${Number(data.movedCount) || 1} ตัว` +
          (inv?.kind === "updated"
            ? ` · แก้บิลเป็น ${inv.nights} คืน ${Number(inv.total).toLocaleString()}฿`
            : inv?.kind === "created_extra"
              ? ` · ออกบิลพักต่อ ${inv.nights} คืน ${Number(inv.total).toLocaleString()}฿`
              : ""),
        "success"
      );
      if (inv?.kind === "warn") alert(`⚠️ ${inv.message}`);
      setMoving(null);
      load();
    } finally {
      setMovingBusy(false);
    }
  };

  /**
   * 🌙 ต่อคืน — กดทีเดียว เลื่อนวันออกให้ทุกตัวในบ้าน + ปรับบิลให้ตรงจำนวนคืน
   * (บิลยังไม่ปิด = แก้บิลเดิม · ปิดแล้ว = ออกบิลพักต่อเฉพาะคืนที่เพิ่ม)
   */
  // หน้าต่าง "ต่อคืน" — เลือกวันออกใหม่จากปฏิทิน (ไม่ต้องนับเองว่ากี่คืน)
  // mode "before" = ลูกค้ามาก่อน → เลื่อนวันเข้าให้เร็วขึ้น (วันออกเท่าเดิม)
  const [extending, setExtending] = useState<{
    group: CalendarDay[];
    oldIn: string;
    oldOut: string;
    newIn: string;
    newOut: string;
    mode: "after" | "before";
  } | null>(null);
  const [extendBusy, setExtendBusy] = useState(false);

  const extendStay = (group: CalendarDay[]) => {
    const host = group[0];
    const oldOut = host.checkout || "";
    if (!host.checkin || !oldOut) {
      toast("นัดนี้ยังไม่มีวันเข้า-ออก — กดเมนู ⋯ > แก้ไข ใส่วันก่อนนะ", "error");
      return;
    }
    const oldIn = host.checkin.slice(0, 10);
    setExtending({
      group,
      oldIn,
      oldOut,
      newIn: addDaysIso(oldIn, -1),
      newOut: addDaysIso(oldOut, 1),
      mode: "after",
    });
  };

  /** จำนวนคืนที่เพิ่มตามโหมดที่เลือก */
  const extendNights = (e: NonNullable<typeof extending>) =>
    e.mode === "before" ? nightsBetweenIso(e.newIn, e.oldIn) : nightsBetweenIso(e.oldOut, e.newOut);

  const saveExtend = async () => {
    if (!extending) return;
    const { group, oldIn, oldOut, newIn, newOut, mode } = extending;
    if (mode === "before" ? !newIn || newIn >= oldIn : !newOut || newOut <= oldOut) {
      toast(mode === "before" ? "วันเข้าใหม่ต้องก่อนวันเข้าเดิมนะ" : "วันออกใหม่ต้องหลังวันออกเดิมนะ", "error");
      return;
    }
    setExtendBusy(true);
    try {
      const ok =
        mode === "before"
          ? await doExtend(group, newIn, oldIn, { checkin: newIn, checkout: oldOut })
          : await doExtend(group, oldOut, newOut, { checkin: oldIn, checkout: newOut });
      if (ok) setExtending(null);
    } finally {
      setExtendBusy(false);
    }
  };

  /** from → to = ช่วงคืนที่เพิ่ม (ใช้เช็กห้องว่าง) · stay = วันเข้า-ออกใหม่ทั้งนัด */
  const doExtend = async (
    group: CalendarDay[],
    oldOut: string,
    newOut: string,
    stay: { checkin: string; checkout: string }
  ) => {
    const host = group[0];
    const before = stay.checkin < (host.checkin || "").slice(0, 10);

    // เช็คว่าห้องประเภทนี้ยังว่างช่วงคืนที่เพิ่ม (ไม่นับตัวเองทั้งบ้าน)
    // ย้ายห้องกลางทาง → ต่อหลัง = ห้องสุดท้าย · มาก่อน = ห้องแรก
    const roomId = roomOn(host, before ? newOut : oldOut).room || host.roomType || "";
    const boardRooms = rooms.map((r) => ({
      id: r.id,
      name: r.name,
      count: r.count || 0,
      maxCats: roomCapacity(r),
      composedOf: r.composedOf,
      closures: r.closures,
    }));
    if (roomId && !compositionOf(roomId, boardRooms)) {
      const ids = new Set(group.map((g) => g.id));
      const free = freeUnitsForRange(
        boardRooms,
        liveBookings.filter((b) => !ids.has(b.id)),
        roomId,
        oldOut,
        newOut
      );
      if (
        boardRooms.some((r) => r.id === roomId && r.count > 0) &&
        free.length === 0 &&
        !confirm(`ห้องประเภทนี้เต็มบางคืนในช่วง ${oldOut} → ${newOut}\nยังจะต่อคืนอยู่ไหม?`)
      )
        return false;
    }

    const res = await fetch("/api/bookings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: host.id,
        action: "reschedule",
        applyToGroup: true,
        checkin: stay.checkin,
        checkout: stay.checkout,
        date: stay.checkin,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast("ต่อคืนไม่สำเร็จ", "error");
      return false;
    }
    const inv = data.invoice;
    toast(
      (before ? `ต่อคืนแล้ว → เข้า ${stay.checkin}` : `ต่อคืนแล้ว → ออก ${stay.checkout}`) +
        (inv?.kind === "updated"
          ? ` · แก้บิลเป็น ${inv.nights} คืน ${Number(inv.total).toLocaleString()}฿`
          : inv?.kind === "created_extra"
            ? ` · ออกบิลพักต่อ ${inv.nights} คืน ${Number(inv.total).toLocaleString()}฿`
            : ""),
      "success"
    );
    if (inv?.kind === "warn") alert(`⚠️ ${inv.message}`);
    load();
    return true;
  };

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch("/api/bookings");
    const data = await res.json().catch(() => ({ bookings: [] }));
    setBookings(data.bookings || []);
    setLoading(false);
    try {
      const inv = await fetch("/api/invoices").then((r) => r.json());
      setBillList((inv.invoices || []) as ExtraInvoiceLike[]);
      setBilledIds(
        new Set(
          ((inv.invoices || []) as { bookingId?: string }[])
            .map((i) => i.bookingId)
            .filter(Boolean) as string[]
        )
      );
    } catch {
      /* อ่านบิลไม่ได้ก็ยังใช้ตารางได้ แค่สถานะอิงวันที่เท่านั้น */
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const loadConfig = useCallback(async () => {
    const d = await fetch("/api/config").then((r) => r.json());
    if (d.config?.rooms) setRooms(attachClosures(roomsInView(d.config, d.config.rooms), d.config.roomClosures));
    setRoomClosures(d.config?.roomClosures || []);
    setExtrasOn(d.config?.automation?.billExtras === true);
    setBathSepOn(d.config?.automation?.bathSeparateBill === true);
    setBathCheckOn(d.config?.automation?.bathBillCheck === true);
    setHouseholdRoomsOn(d.config?.automation?.householdRooms === true);
    setTimelineOn(d.config?.automation?.bookingTimeline === true);
    setTimelineCfg(d.config?.bookingTimeline);
    setStayNotesOn(d.config?.automation?.stayNotes === true);
    setBelongingsOn(d.config?.automation?.belongings === true);
    setBelongingsConf(d.config?.belongings);
    setPetPickerOn(d.config?.automation?.addPetPicker === true);
    // รอบเวลา/วันหยุด = ของสาขาที่เลือกดูอยู่ (ดูทุกสาขา หรือสาขาไม่ได้ตั้งเอง = ค่ากลางของร้าน)
    const view = d.config ? configInView(d.config) : d.config;
    if (view?.groomSlots) setGroomSlots(view.groomSlots);
    setGroomPrograms(lookupGroomPrograms(d.config));
    setClosedDates(view?.closedDates || []);
    setClosedWeekdays(view?.closedWeekdays || []);
    setGroomVaccine(groomUsesCard(d.config, "vaccine"));
    setGroomConsent(groomUsesCard(d.config, "consent"));
  }, []);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const today = bangkokToday();
  const activeDate = selectedDate || today;
  const activeWeekday = new Date(`${activeDate}T00:00:00`).getDay();
  const closedByWeekday = closedWeekdays.includes(activeWeekday);
  const closedByDate = closedDates.some((c) => c.date === activeDate);
  const dayIsClosed = closedByWeekday || closedByDate;

  /** ปิด/เปิดรับคิววันที่กำลังดูอยู่แบบเร็วๆ จากตารางนัด — เพิ่ม/ลบวันนี้ออกจาก closedDates
   * (ถ้าปิดเพราะเป็นวันหยุดประจำสัปดาห์อยู่แล้ว ต้องไปแก้ที่ตั้งค่า > อาบน้ำ ปุ่มนี้จัดการได้แค่วันเฉพาะกิจ) */
  const toggleDayClosed = async () => {
    if (closedByWeekday) return;
    setTogglingClosed(true);
    const nextClosedDates = closedByDate
      ? closedDates.filter((c) => c.date !== activeDate)
      : [...closedDates, { date: activeDate, note: "ปิดจากตารางนัด" }];
    // เลือกดูสาขาเดียวอยู่ = ปิด/เปิดเฉพาะสาขานั้น (อ่านค่าล่าสุดก่อน กันทับการแก้สาขาจากเครื่องอื่น)
    let patch: Record<string, unknown> = { closedDates: nextClosedDates };
    const fresh = await fetch("/api/config")
      .then((r) => r.json())
      .then((d) => d.config)
      .catch(() => null);
    const viewBranch = fresh ? knownBranchId(fresh, readBranchCookie()) : undefined;
    if (fresh && viewBranch) patch = patchForBranch(fresh, viewBranch, patch);
    const res = await fetch("/api/config", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patch }),
    });
    if (res.ok) {
      setClosedDates(nextClosedDates);
      toast(closedByDate ? "เปิดรับคิววันนี้แล้ว ✔️" : "ปิดรับคิววันนี้แล้ว 🚫", "success");
    } else {
      toast("บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง", "error");
    }
    setTogglingClosed(false);
  };
  /**
   * บันทึกการปิดห้อง — อ่าน config ล่าสุดก่อนแก้ กันทับการปิดห้องที่เครื่องอื่นเพิ่งตั้ง
   * change: รับรายการล่าสุด คืนรายการใหม่
   */
  const saveClosures = async (change: (list: RoomClosure[]) => RoomClosure[], done: string) => {
    try {
      const latest = await fetch("/api/config").then((r) => r.json());
      const next = change((latest.config?.roomClosures as RoomClosure[] | undefined) || []);
      const res = await fetch("/api/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patch: { roomClosures: next } }),
      });
      if (!res.ok) throw new Error("save_failed");
      setRoomClosures(next);
      setRooms((cur) => attachClosures(cur, next));
      setClosingUnit(null);
      toast(done, "success");
    } catch {
      toast("บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง", "error");
    }
  };

  const [viewMonth, setViewMonth] = useState(() => today.slice(0, 7));
  /** มุมมองตาราง — เดือนดูภาพรวม, สัปดาห์วางแผน, วันทำงานหน้าร้าน, ห้องดูที่ว่าง */
  const [view, setView] = useState<"month" | "week" | "day" | "rooms">("month");

  const liveBookings = useMemo(() => bookings.filter((b) => b.status !== "cancelled"), [bookings]);
  const sepBaths = useMemo(
    () => (bathSepOn ? separateBathIds(liveBookings, billList as BathBillLike[]) : new Set<string>()),
    [bathSepOn, liveBookings, billList]
  );
  const missingBath = useMemo(
    () =>
      bathCheckOn
        ? bathsMissingFromBill(liveBookings, billList as BathBillLike[], sepBaths)
        : new Map<string, number>(),
    [bathCheckOn, liveBookings, billList, sepBaths]
  );
  const managing = useMemo(() => {
    if (!managingIds) return null;
    const ids = new Set(managingIds);
    return liveBookings.filter((b) => ids.has(b.id));
  }, [managingIds, liveBookings]);
  // ยกเลิกครบทุกตัวแล้ว — ไม่มีอะไรให้จัดการ ปิดแผ่นเอง
  useEffect(() => {
    if (managingIds && managing && managing.length === 0 && !loading) setManagingIds(null);
  }, [managingIds, managing, loading]);
  const dayBookings = liveBookings.filter((b) => bookingOnDate(b, activeDate));

  const pickDate = (key: string) => {
    setSelectedDate(key);
    queueRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const confirmBooking = async (b: CalendarDay) => {
    const res = await fetch("/api/bookings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: b.id, action: "confirm", lineUserId: b.lineUserId }),
    });
    const d = await res.json().catch(() => ({}));
    // notifyError = ยืนยันนัดสำเร็จ แต่แจ้งลูกค้าทาง LINE ไม่สำเร็จ (คนละเรื่องกับ res.ok)
    return { ok: res.ok, notifyError: d.notifyError as string | undefined };
  };

  const cancelBooking = async (b: CalendarDay) => {
    const res = await fetch("/api/bookings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: b.id, action: "cancel" }),
    });
    return res.ok;
  };

  // การ์ดที่รวมหลายตัวในบ้านเดียวกัน (นัดเดียวกัน) — ยืนยัน/ยกเลิกให้ครบทุกตัวในทีเดียว
  // ยิงครั้งเดียวทั้งบ้าน (confirm_group) — ร้านได้แจ้งเตือน Telegram ข้อความเดียว ไม่ใช่ตัวละข้อความ
  const confirmGroup = async (group: CalendarDay[]) => {
    // อาบก่อนกลับระหว่างเข้าพักยืนยันตามแบบเงียบ (confirm_group ไม่ส่ง LINE) — ลูกค้าได้ข้อความยืนยันเฉพาะการเข้าพัก
    const hasStay = group.some((x) => x.service === "room");
    const main = hasStay ? group.filter((x) => x.service === "room") : group;
    const baths = hasStay ? group.filter((x) => x.service !== "room") : [];
    const results = await Promise.all(main.map(confirmBooking));
    if (baths.length) {
      const r = await fetch("/api/bookings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: baths[0].id, action: "confirm_group", ids: baths.map((x) => x.id) }),
      });
      results.push({ ok: r.ok, notifyError: undefined });
    }
    if (results.every((r) => r.ok)) toast("ยืนยันนัดแล้ว ✔️", "success");
    else toast("ยืนยันไม่สำเร็จบางรายการ", "error");
    const notifyErr = results.find((r) => r.notifyError)?.notifyError;
    if (notifyErr) toast(`⚠️ ยืนยันนัดแล้ว แต่แจ้งลูกค้าทาง LINE ไม่สำเร็จ: ${notifyErr}`, "error");
    load();
  };

  /**
   * เดินสถานะทั้งบ้านพร้อมกัน — "พร้อมรับกลับ" จะแจ้งลูกค้าทาง LINE ให้ด้วย
   * (ดูตัวอย่างการ์ดก่อนส่งเสมอ เพราะเป็นข้อความที่ลูกค้าได้รับจริง)
   */
  /** ปิดงาน · จบเคส — บิลยังไม่จ่ายครบ (หรือยังไม่ออกบิล) ถามก่อน กันปิดเคสทั้งที่ยังไม่ได้เงิน */
  const closeCase = (group: CalendarDay[], cardId: string) => {
    const inv = cardInvoices[cardId];
    const names = group.map((x) => x.catName).join(", ");
    if (inv === null && !confirm(`${names} ยังไม่ได้ออกบิล\n\nปิดงานจบเคสเลยไหม?`)) return;
    if (inv && inv.status !== "paid") {
      const due = Math.max(0, inv.total - (inv.depositReceivedAt ? inv.deposit || 0 : 0));
      if (!confirm(`บิลของ ${names} ยังค้างชำระ ${due.toLocaleString()}฿\n\nปิดงานจบเคสเลยไหม? (รับเงินทีหลังได้ที่หน้าคิดเงิน)`)) return;
    }
    void setStageFor(group, "set_done");
  };

  const setStageFor = async (group: CalendarDay[], action: string) => {
    const b = group[0];
    const ids = group.map((x) => x.id);
    const names = group.map((x) => x.catName).join(", ");

    if (action === "set_no_show") {
      if (!confirm(`บันทึกว่า ${names} · ${b.customerName} ไม่มาตามนัด?`)) return;
    }

    const run = async () => {
      const res = await fetch("/api/bookings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: b.id, action, ids, lineUserId: b.lineUserId }),
      });
      const data = await res.json().catch(() => ({}));
      setStagePreview(null);
      if (!res.ok) return toast(data.error || "บันทึกไม่สำเร็จ", "error");
      if (action === "set_ready") {
        toast(data.sent ? "แจ้งลูกค้าแล้ว — น้องพร้อมกลับบ้าน 🎉" : "บันทึกแล้ว (ส่ง LINE ไม่ได้)", data.sent ? "success" : "info");
      } else {
        toast(action === "set_done" ? "ปิดงานแล้ว ✅" : "บันทึกว่าไม่มาแล้ว", "info");
      }
      load();
    };

    // ขั้นที่ส่งข้อความหาลูกค้า → ขอดูการ์ดก่อน
    if (action === "set_ready") {
      const res = await fetch("/api/bookings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: b.id, action, ids, lineUserId: b.lineUserId, preview: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.preview?.length) {
        setStagePreview({ messages: data.preview, run });
        return;
      }
    }
    await run();
  };

  /** เพิ่มแมวอีกตัวเข้านัดเดียวกัน (บ้านเดียวกัน วัน/เวลา/ห้องเดียวกัน) โดยไม่ต้องไปกรอกจองใหม่ทั้งฟอร์ม
   *  เปิด automation.addPetPicker = แผ่นติ๊กเลือกน้องจากรายชื่อลูกค้า (ยกจาก Catcha) · ปิด = กล่องพิมพ์ชื่อเหมือนเดิม */
  const addCatToGroup = (group: CalendarDay[]) => {
    if (petPickerOn) {
      setAddingTo(group);
      return;
    }
    const b = group[0];
    const input = prompt(
      `เพิ่มน้องเข้านัดของ ${b.customerName}
(ใส่ชื่อ — หลายตัวคั่นด้วย , )`
    );
    addCatsToGroup(group, (input || "").split(",").map((n) => n.trim()));
  };
  const addCatsToGroup = async (group: CalendarDay[], picked: string[]) => {
    const b = group[0];
    const names = picked.filter((n) => n && !group.some((g) => g.catName === n));
    if (names.length === 0) return;
    const results = await Promise.all(
      names.map((catName) =>
        fetch("/api/bookings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            customerId: b.customerId,
            customerName: b.customerName,
            lineUserId: b.lineUserId,
            catName,
            service: b.service,
            date: b.service === "groom" ? b.date : undefined,
            time: b.time,
            groomProgram: b.groomProgram,
            // ตัวที่เพิ่มเข้านัดเดิมไปรถคันเดียวกัน
            transport: b.transport,
            room: b.room,
            roomUnit: b.roomUnit,
            roomSegments: b.roomSegments,
            checkin: b.checkin,
            checkout: b.checkout,
          }),
        }).then((r) => r.ok)
      )
    );
    if (results.every(Boolean)) toast(`เพิ่ม ${names.join(", ")} เข้านัดแล้ว ✔️`, "success");
    else toast("เพิ่มบางตัวไม่สำเร็จ", "error");
    setAddingTo(null);
    load();
  };

  const cancelGroup = async (group: CalendarDay[]) => {
    const names = group.map((b) => b.catName).join(", ");
    const label = group[0].service === "room" ? "การเข้าพัก" : "นัด";
    if (!confirm(`ยกเลิก${label} ${names} · ${group[0].customerName}?`)) return false;
    const results = await Promise.all(group.map(cancelBooking));
    if (results.every(Boolean)) toast("ยกเลิกแล้ว", "info");
    else toast("ยกเลิกไม่สำเร็จบางรายการ", "error");
    await load();
    return true;
  };

  // เดือนที่กำลังดู — เลื่อนไปเดือนอื่นได้ (ดูนัดล่วงหน้า/ย้อนหลัง)
  const [y, m] = viewMonth.split("-").map(Number);
  const ym = viewMonth;
  const shiftMonth = (delta: number) => {
    const d = new Date(y, m - 1 + delta, 1);
    setViewMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };
  const firstDay = new Date(y, m - 1, 1);
  const daysInMonth = new Date(y, m, 0).getDate();
  const startPad = firstDay.getDay();

  // เลื่อนวัน/สัปดาห์ — เที่ยงวันกัน timezone ดึงวันเพี้ยนตอนแปลงกลับเป็น ISO
  const shiftDays = (delta: number) => {
    const d = new Date(`${activeDate}T12:00:00`);
    d.setDate(d.getDate() + delta);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
      d.getDate()
    ).padStart(2, "0")}`;
    setSelectedDate(key);
    setViewMonth(key.slice(0, 7));
  };
  /** กระโดดไปวัน (yyyy-mm-dd) หรือเดือน (yyyy-mm) ที่เลือกจากปฏิทินของเครื่อง */
  const jumpTo = (value: string) => {
    if (/^\d{4}-\d{2}$/.test(value)) {
      setViewMonth(value);
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
    setSelectedDate(value);
    setViewMonth(value.slice(0, 7));
  };
  const shiftView = (delta: number) =>
    view === "month" ? shiftMonth(delta) : shiftDays(view === "week" ? delta * 7 : delta);

  // 7 วันของสัปดาห์ที่กำลังดู (เริ่มวันอาทิตย์ ให้ตรงกับหัวตารางเดือน)
  const weekDates = (() => {
    const d = new Date(`${activeDate}T12:00:00`);
    d.setDate(d.getDate() - d.getDay());
    return Array.from({ length: 7 }, (_, i) => {
      const x = new Date(d);
      x.setDate(d.getDate() + i);
      return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(
        x.getDate()
      ).padStart(2, "0")}`;
    });
  })();

  // มุมมองรายวัน — แถวละชั่วโมง ครอบคลุมช่วงที่มีนัดจริง (อย่างน้อย 9:00–18:00)
  // เรียงตามเวลาที่ต้องเจอลูกค้าวันนี้ (มาส่ง/อาบน้ำ/มารับ) — ไม่มีเวลาไว้ท้าย
  /** นัดทั้งบ้านในวันนั้นที่ส่งการ์ดรวมใบเดียว — ตารางแยกแถวตามเวลา แต่ลูกค้ายืนยันครั้งเดียวทั้งบ้าน */
  const householdIds = (b: (typeof dayBookings)[number], group: (typeof dayBookings)[number][]) => {
    const key = bookingGroupKey(b, { groomByDay: true });
    const ids = dayBookings
      .filter((x) => bookingGroupKey(x, { groomByDay: true }) === key)
      .map((x) => x.id);
    const all = Array.from(new Set([...group.map((x) => x.id), ...ids]));
    return all.length > 1 ? all : undefined;
  };

  const dayGroups = groupBookings(dayBookings).sort((a, b) =>
    (firstMoveTime(a[0], activeDate) || "99").localeCompare(firstMoveTime(b[0], activeDate) || "99")
  );

  // นับตามสถานะจาก "การ์ด" (บ้านละใบ) ไม่ใช่รายตัว — ให้ตรงกับที่ตาเห็นในลิสต์
  const statusChips = (
    [
      { id: "all" as const, label: "ทั้งหมด" },
      { id: "pending" as const, label: "รอยืนยัน" },
      { id: "confirmed" as const, label: "ยืนยันแล้ว" },
      { id: "ready" as const, label: "พร้อมรับกลับ" },
      { id: "done" as const, label: "เสร็จสิ้น" },
      { id: "no_show" as const, label: "ไม่มา" },
    ] as const
  )
    .map((c) => ({
      ...c,
      count:
        c.id === "all"
          ? dayGroups.length
          : dayGroups.filter((g) => g[0].status === c.id).length,
    }))
    .filter((c) => c.id === "all" || c.count > 0);

  const shownGroups =
    statusFilter === "all"
      ? dayGroups
      : dayGroups.filter((g) => g[0].status === statusFilter);
  // มาส่ง/มารับ/อาบน้ำ ที่มีเวลา ลงช่องชั่วโมง — ที่เหลือ (พักต่อ, ยังไม่แจ้งเวลา) อยู่กล่องทั้งวัน
  const dayEntryList = dayEntries(dayGroups, activeDate);
  const timedEntries = dayEntryList.filter((e) => e.move.time);
  const allDayEntries = dayEntryList.filter((e) => !e.move.time);
  const hourNums = timedEntries.map((e) => Number(e.move.time.slice(0, 2)));
  const startHour = Math.min(9, ...hourNums);
  const endHour = Math.max(18, ...hourNums);
  const hours = Array.from({ length: endHour - startHour + 1 }, (_, i) => startHour + i);

  // ผังห้องของวันที่เลือก — ห้องไหนมีใคร ว่างกี่ห้องจริง วันไหนต้องรับต่อกัน
  const boardRoomTypes = rooms.map((r) => ({
    id: r.id,
    name: r.name,
    count: r.count,
    maxCats: roomCapacity(r),
    baseCats: roomPricing(r).base,
    composedOf: r.composedOf,
    closures: r.closures,
  }));
  // ร้านที่ตั้ง "จัดตามผังห้องจริง" — ห้องคู่ขึ้นชื่อทุกห้อง + สีม่วง + การ์ดเกินห้องบอกห้องที่ใกล้ว่างสุด (เปิดเองต่อร้าน)
  const realLayout = boardRoomTypes.some((r) => (r.composedOf as { strict?: boolean }[] | undefined)?.some((c) => c.strict));
  const board = buildRoomBoard(boardRoomTypes, liveBookings, activeDate);
  // ห้องเชื่อมไม่มีชุดว่าง แต่ย้ายนัดที่ยังไม่ถึงวันเข้าแล้วได้ห้อง — แจ้งเตือนให้ร้านตัดสินใจย้ายเอง
  const moveSuggestion = suggestRoomMoves(boardRoomTypes, liveBookings);
  const applyRoomMoves = async () => {
    if (!moveSuggestion || applyingMoves) return;
    const list = moveSuggestion.moves
      .map((m) => `${m.catName} · ${m.typeName} #${m.from} → #${m.to}`)
      .join("\n");
    if (!confirm(`ย้ายห้องตามนี้?\n${list}`)) return;
    setApplyingMoves(true);
    try {
      const results = await Promise.all(
        moveSuggestion.moves.map((m) =>
          fetch("/api/bookings", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: m.bookingId, action: "update", roomUnit: m.to }),
          }).then((r) => r.ok)
        )
      );
      if (results.every(Boolean)) toast("ย้ายห้องแล้ว ✔️", "success");
      else toast("ย้ายบางห้องไม่สำเร็จ ลองอีกครั้ง", "error");
    } finally {
      setApplyingMoves(false);
      load();
    }
  };
  // นัดที่จองเกินห้อง — จัดเป็นบ้าน แล้ววางไว้ใต้ประเภทห้องที่จอง (ห้องเชื่อม = ใต้ห้องจริงตัวแรก)
  // จะได้ไม่หายไปจากผัง กดเปิดย้ายห้อง/เลื่อนวันได้เลย
  const overflowGroups = groupBookings(board.overflow as CalendarDay[]).map((g) => {
    const roomId = g[0].room || "";
    const hostType = board.byType.some((t) => t.typeId === roomId)
      ? roomId
      : rooms.find((r) => r.id === roomId)?.composedOf?.[0]?.typeId || "";
    const key = bookingGroupKey(g[0]);
    const household = liveBookings.filter((x) => x.service === "room" && bookingGroupKey(x) === key);
    return {
      key,
      cats: g,
      household: household.length ? household : g,
      roomName: rooms.find((r) => r.id === roomId)?.name || "ยังไม่เลือกห้อง",
      hostType,
      nearest: realLayout ? overflowNearest(boardRoomTypes, liveBookings, household.length ? household : g, key) : null,
    };
  });
  const overflowByType = (typeId: string) => overflowGroups.filter((o) => o.hostType === typeId);
  const overflowNoType = overflowGroups.filter(
    (o) => !board.byType.some((t) => t.typeId === o.hostType)
  );

  const viewTitle =
    view === "month"
      ? `เดือน ${m}/${y}`
      : view === "week"
        ? `${formatThaiDate(weekDates[0])} – ${formatThaiDate(weekDates[6])}`
        : formatThaiDate(activeDate);

  if (loading) {
    return <p className="py-10 text-center text-sm text-brown-soft">กำลังโหลด…</p>;
  }

  return (
    <div className="space-y-5">
      {stagePreview && (
        <PreviewSendModal
          messages={stagePreview.messages}
          sending={false}
          onConfirm={() => stagePreview.run()}
          onCancel={() => setStagePreview(null)}
        />
      )}
      {moving && (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-petflow-chocolate/40 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => !movingBusy && setMoving(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="max-h-[92dvh] w-full max-w-sm overflow-y-auto overscroll-contain rounded-t-[28px] bg-card px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-petflow sm:rounded-petflow sm:p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-petflow-line sm:hidden" />
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">Reschedule</p>
            <h2 className="flex items-center gap-1.5 text-lg font-extrabold text-petflow-chocolate">
              <Icon name="calendar" size={18} />
              เลื่อนนัดทั้งบ้าน
            </h2>
            <p className="mb-4 mt-1 text-xs text-brown-soft">
              {moving.group.map((g) => g.catName).join(", ")} ({moving.group.length} ตัว) —
              เปลี่ยนแค่วัน/เวลา ข้อมูลอื่นของแต่ละตัวไม่ถูกแตะ
            </p>
            {moving.group[0].service === "room" ? (
              <div className="grid grid-cols-2 gap-2">
                <label className="min-w-0 text-xs font-bold text-brown-soft">
                  วันเข้าพัก
                  <input
                    type="date"
                    value={moving.checkin}
                    onChange={(e) => setMoving({ ...moving, checkin: e.target.value })}
                    className="mt-1 min-h-[44px] w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2 text-sm text-brown"
                  />
                </label>
                <label className="min-w-0 text-xs font-bold text-brown-soft">
                  วันออก
                  <input
                    type="date"
                    value={moving.checkout}
                    onChange={(e) => setMoving({ ...moving, checkout: e.target.value })}
                    className="mt-1 min-h-[44px] w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2 text-sm text-brown"
                  />
                </label>
                <p className="col-span-2 text-[10px] text-brown-faint">บิลห้องพักจะปรับจำนวนคืนให้เอง</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <label className="min-w-0 text-xs font-bold text-brown-soft">
                  วันที่
                  <input
                    type="date"
                    value={moving.date}
                    onChange={(e) => setMoving({ ...moving, date: e.target.value })}
                    className="mt-1 min-h-[44px] w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2 text-sm text-brown"
                  />
                </label>
                <label className="min-w-0 text-xs font-bold text-brown-soft">
                  เวลา
                  {/* กรอกเวลาเองได้ทุกนาที (ไม่ต้องอยู่ในรอบ) — ปุ่มรอบเวลาด้านล่างไว้กดเร็ว */}
                  <input
                    type="time"
                    step={300}
                    value={moving.time}
                    onChange={(e) => setMoving({ ...moving, time: e.target.value })}
                    className="mt-1 min-h-[44px] w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2 text-sm text-brown"
                  />
                </label>
                {groomSlots.length > 0 && (
                  <div className="col-span-full flex flex-wrap gap-1.5">
                    {groomSlots.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setMoving({ ...moving, time: t })}
                        aria-pressed={moving.time === t}
                        className={`min-h-[36px] rounded-full px-3 text-xs font-bold ${
                          moving.time === t ? "bg-latte-deep text-card" : "bg-paper text-brown-soft"
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                )}
                <div className="col-span-full">
                  <GroomClashNote clashes={moveClashes} />
                </div>
              </div>
            )}
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                disabled={movingBusy}
                onClick={() => setMoving(null)}
                className="min-h-[48px] flex-1 rounded-full bg-paper text-sm font-bold text-brown"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={movingBusy}
                onClick={saveMove}
                className="min-h-[48px] flex-[1.4] rounded-full bg-petflow-chocolate text-sm font-extrabold text-card shadow-petflow-sm disabled:opacity-50"
              >
                {movingBusy ? "กำลังเลื่อน..." : "เลื่อนทั้งบ้าน"}
              </button>
            </div>
          </div>
        </div>
      )}
      {extending && (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-petflow-chocolate/40 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => !extendBusy && setExtending(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="max-h-[92dvh] w-full max-w-sm overflow-y-auto overscroll-contain rounded-t-[28px] bg-card px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-petflow sm:rounded-petflow sm:p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-petflow-line sm:hidden" />
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">Extend stay</p>
            <h2 className="flex items-center gap-1.5 text-lg font-extrabold text-petflow-chocolate">
              <Icon name="bed" size={18} />
              ต่อคืน
            </h2>
            <p className="mb-3 mt-1 text-xs text-brown-soft">
              {extending.group.map((g) => g.catName).join(", ")} · พักเดิม{" "}
              {formatThaiDateShort(extending.oldIn)} → {formatThaiDateShort(extending.oldOut)}
            </p>
            <div className="mb-3 grid grid-cols-2 gap-1 rounded-full bg-paper p-1">
              {(
                [
                  ["before", "มาก่อนวันเข้า"],
                  ["after", "อยู่ต่อหลังวันออก"],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setExtending({ ...extending, mode: m })}
                  className={`min-h-[40px] rounded-full text-xs font-bold ${
                    extending.mode === m ? "bg-petflow-chocolate text-card shadow-petflow-sm" : "text-brown"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {extending.mode === "before" ? (
              <label className="block text-xs font-bold text-brown-soft">
                วันเข้าใหม่
                <input
                  type="date"
                  max={addDaysIso(extending.oldIn, -1)}
                  value={extending.newIn}
                  onChange={(e) => setExtending({ ...extending, newIn: e.target.value })}
                  className="mt-1 min-h-[44px] w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2 text-sm text-brown"
                />
              </label>
            ) : (
              <label className="block text-xs font-bold text-brown-soft">
                วันออกใหม่
                <input
                  type="date"
                  min={addDaysIso(extending.oldOut, 1)}
                  value={extending.newOut}
                  onChange={(e) => setExtending({ ...extending, newOut: e.target.value })}
                  className="mt-1 min-h-[44px] w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2 text-sm text-brown"
                />
              </label>
            )}
            {(() => {
              const n = extendNights(extending);
              const before = extending.mode === "before";
              return n > 0 ? (
                <p className="mt-2 rounded-petflow-sm bg-paper px-3 py-2 text-xs font-bold text-brown">
                  {before ? "มาก่อน" : "พักต่อ"} {n} คืน · พักใหม่{" "}
                  {formatThaiDateShort(before ? extending.newIn : extending.oldIn)} →{" "}
                  {formatThaiDateShort(before ? extending.oldOut : extending.newOut)}
                  <span className="mt-0.5 block text-[10px] font-normal text-brown-faint">
                    บิลจ่ายแล้ว → ออกบิลใหม่เฉพาะคืนที่เพิ่ม · บิลยังไม่จ่าย → แก้บิลเดิมให้
                  </span>
                </p>
              ) : (
                <p className="mt-2 text-[11px] text-red-600">
                  {before ? "วันเข้าใหม่ต้องก่อนวันเข้าเดิม" : "วันออกใหม่ต้องหลังวันออกเดิม"}
                </p>
              );
            })()}
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                disabled={extendBusy}
                onClick={() => setExtending(null)}
                className="min-h-[48px] flex-1 rounded-full bg-paper text-sm font-bold text-brown"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={extendBusy || extendNights(extending) <= 0}
                onClick={saveExtend}
                className="min-h-[48px] flex-[1.4] rounded-full bg-petflow-chocolate text-sm font-extrabold text-card shadow-petflow-sm disabled:opacity-50"
              >
                {extendBusy ? "กำลังต่อคืน..." : "ต่อคืน"}
              </button>
            </div>
          </div>
        </div>
      )}
      {movingUnit && (
        <RoomMoveSheet
          typeId={movingUnit.typeId}
          typeName={movingUnit.typeName}
          unit={movingUnit.unit}
          cats={movingUnit.cats}
          rooms={boardRoomTypes}
          bookings={liveBookings}
          onClose={() => setMovingUnit(null)}
          onEdit={() => {
            const m = movingUnit;
            setMovingUnit(null);
            openEdit(m.cats[0], m.cats);
          }}
          onSaved={() => {
            setMovingUnit(null);
            toast("ย้ายห้องแล้ว ✔️", "success");
            load();
          }}
        />
      )}
      {closingUnit && (
        <RoomClosureSheet
          typeName={closingUnit.typeName}
          unit={closingUnit.unit}
          date={activeDate}
          current={closingUnit.current}
          onClose={() => setClosingUnit(null)}
          onSave={(c) =>
            saveClosures(
              (list) => [
                ...list.filter((x) => x.id !== closingUnit.current?.id),
                {
                  id: closingUnit.current?.id || `rc_${Date.now().toString(36)}`,
                  typeId: closingUnit.typeId,
                  unit: closingUnit.unit,
                  ...c,
                },
              ],
              `ปิดห้อง ${closingUnit.typeName} #${closingUnit.unit} แล้ว`
            )
          }
          onReopen={() =>
            saveClosures(
              (list) => list.filter((x) => x.id !== closingUnit.current?.id),
              `เปิดห้อง ${closingUnit.typeName} #${closingUnit.unit} แล้ว`
            )
          }
        />
      )}
      {/* ระหว่างแก้ไขรายตัว ซ่อนแผ่นไว้ก่อน — บันทึก/ปิดหน้าแก้ไขแล้วกลับมาที่แผ่นเดิมพร้อมข้อมูลใหม่ */}
      {managing && managing.length > 0 && !editing && (
        <GroupManageSheet
          group={managing}
          onClose={() => setManaging(null)}
          onEdit={(x) => openEdit(x, managing)}
          onMove={() => {
            setManaging(null);
            openMove(managing);
          }}
          onExtend={
            managing[0].checkout
              ? () => {
                  setManaging(null);
                  extendStay(managing);
                }
              : undefined
          }
          onAddCat={() => {
            setManaging(null);
            addCatToGroup(managing);
          }}
          onCancel={async (list) => {
            // ทั้งบ้าน = ปิดแผ่น / รายตัว = ค้างไว้ที่แผ่นเดิม (ปิดเองถ้าไม่เหลือตัวไหนแล้ว)
            const done = await cancelGroup(list);
            if (done && list.length >= managing.length) setManaging(null);
          }}
        />
      )}
      {addingTo && addingTo.length > 0 && (
        <AddCatsSheet
          customerId={addingTo[0].customerId}
          customerName={addingTo[0].customerName}
          taken={addingTo.map((x) => x.catName)}
          onClose={() => setAddingTo(null)}
          onSubmit={(names) => addCatsToGroup(addingTo, names)}
        />
      )}
      {editing && (
        <BookingEditModal
          booking={editing.b}
          siblings={editing.group
            .filter((x) => x.id !== editing.b.id)
            .map((x) => ({
              id: x.id,
              catName: x.catName,
              notes: x.notes,
              groomProgram: x.groomProgram,
            }))}
          rooms={rooms}
          groomSlots={groomSlots}
          groomPrograms={groomPrograms}
          roomBookings={liveBookings}
          allowExtraBath={bathSepOn}
          customerId={editing.b.customerId}
          onClose={() => setEditing(null)}
          onSaved={load}
        />
      )}

      <section className="rounded-petflow bg-card p-4 shadow-petflow-sm">
        {/* สลับมุมมอง — เดือนดูภาพรวม / สัปดาห์วางแผน / วันใช้ทำงานหน้าร้าน / ห้องดูที่ว่าง */}
        <Segmented
          value={view}
          onChange={setView}
          className="mb-4 [&>button]:min-h-[40px] [&>button]:gap-1 [&>button]:px-1.5 [&>button]:text-xs"
          options={[
            { id: "month", label: "เดือน", icon: "calendar" },
            { id: "week", label: "สัปดาห์", icon: "grid" },
            { id: "day", label: "วัน", icon: "clock" },
            { id: "rooms", label: "ห้อง", icon: "bed" },
          ]}
        />

        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => shiftView(-1)}
              aria-label="ก่อนหน้า"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-paper text-brown"
            >
              <Icon name="back" size={18} />
            </button>
            {/* แตะหัวข้อเพื่อกระโดดไปวัน/เดือนไหนก็ได้ ไม่ต้องกดลูกศรทีละวัน */}
            <label className="relative flex min-w-0 cursor-pointer items-center gap-1 rounded-full px-1">
              <h2 className="truncate text-base font-extrabold text-petflow-chocolate">{viewTitle}</h2>
              <Icon name="calendar" size={14} className="shrink-0 text-brown-faint" />
              <input
                type={view === "month" ? "month" : "date"}
                aria-label={view === "month" ? "เลือกเดือน" : "เลือกวันที่"}
                value={view === "month" ? ym : activeDate}
                onChange={(e) => jumpTo(e.target.value)}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>
            <button
              type="button"
              onClick={() => shiftView(1)}
              aria-label="ถัดไป"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-paper text-brown"
            >
              <Icon name="chevron" size={18} />
            </button>
          </div>
          {(activeDate !== today || ym !== today.slice(0, 7)) && (
            <button
              type="button"
              onClick={() => {
                setViewMonth(today.slice(0, 7));
                pickDate(today);
              }}
              className="flex min-h-[40px] shrink-0 items-center rounded-full bg-honey/30 px-3.5 text-xs font-bold text-petflow-chocolate"
            >
              วันนี้
            </button>
          )}
        </div>

        {view === "week" && (
          <div className="grid gap-1.5 sm:grid-cols-7">
            {weekDates.map((key) => {
              const items = groupBookings(liveBookings.filter((b) => bookingOnDate(b, key)));
              const d = new Date(`${key}T12:00:00`);
              const isToday = key === today;
              const isSelected = key === activeDate;
              return (
                <div
                  key={key}
                  className={`rounded-xl p-1.5 ${
                    isSelected
                      ? "bg-latte/25 ring-2 ring-latte-deep"
                      : isToday
                        ? "bg-honey/25 ring-1 ring-honey-deep"
                        : "bg-paper/50"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => pickDate(key)}
                    className="mb-1 flex min-h-[36px] w-full items-center gap-1.5 px-1 text-left sm:justify-center"
                  >
                    <span className="text-[10px] font-bold text-brown-faint">
                      {["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"][d.getDay()]}
                    </span>
                    <span className="text-sm font-extrabold text-petflow-chocolate">
                      {d.getDate()}
                    </span>
                    {items.length > 0 && (
                      <span className="text-[9px] font-bold text-brown-faint">
                        · {items.length}
                      </span>
                    )}
                  </button>
                  <div className="space-y-1">
                    {items.length === 0 ? (
                      <p className="px-1 pb-1 text-[9px] text-brown-faint sm:text-center">—</p>
                    ) : (
                      dayEntries(items, key).map(({ group: g, move }) => (
                        <MiniEntry
                          key={`${g[0].id}-${move.kind}`}
                          group={g}
                          move={move}
                          onClick={() => pickDate(key)}
                        />
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {view === "day" && (
          <div>
            {allDayEntries.length > 0 && (
              <div className="mb-2 rounded-xl bg-sage/15 p-2">
                <p className="mb-1 flex items-center gap-1 text-[10px] font-bold text-brown-faint">
                  <Icon name="bed" size={12} />
                  ทั้งวัน / เข้าพัก
                </p>
                <div className="space-y-1">
                  {allDayEntries.map(({ group: g, move }) => (
                    <MiniEntry
                      key={`${g[0].id}-${move.kind}`}
                      group={g}
                      move={move}
                      onClick={() => openEdit(g[0], g)}
                    />
                  ))}
                </div>
              </div>
            )}
            <div className="divide-y divide-petflow-line">
              {hours.map((h) => {
                const slot = timedEntries.filter((e) => Number(e.move.time.slice(0, 2)) === h);
                return (
                  <div key={h} className="flex gap-2 py-1.5">
                    <span className="w-11 shrink-0 pt-0.5 text-[10px] font-bold text-brown-faint">
                      {String(h).padStart(2, "0")}:00
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      {slot.length === 0 ? (
                        <div className="h-4 rounded bg-paper/40" />
                      ) : (
                        slot.map(({ group: g, move }) => (
                          <MiniEntry
                            key={`${g[0].id}-${move.kind}`}
                            group={g}
                            move={move}
                            onClick={() => openEdit(g[0], g)}
                          />
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {view === "rooms" && (
          <div>
            <RoomMonthAvailability
              rooms={rooms}
              bookings={liveBookings}
              month={ym}
              selected={activeDate}
              today={today}
              onMonth={setViewMonth}
              onPick={(key) => setSelectedDate(key)}
            />
            {/* สรุปหัวตาราง — ว่างกี่ห้องจริง เห็นตัวเดียวจบ */}
            <div
              className={`mb-3 flex items-center justify-between gap-3 rounded-petflow-sm px-3 py-2.5 ${
                board.isFull ? "bg-red-50 ring-1 ring-red-300" : "bg-sage/15"
              }`}
            >
              <div>
                <p className="flex items-center gap-1.5 text-sm font-extrabold text-petflow-chocolate">
                  <span
                    aria-hidden
                    className={`h-2.5 w-2.5 rounded-full ${board.isFull ? "bg-red-500" : "bg-ok"}`}
                  />
                  {board.isFull ? "ห้องเต็มแล้ว" : `ว่าง ${board.free} ห้อง`}
                </p>
                <p className="text-[10px] text-brown-soft">
                  ใช้อยู่ {board.occupied} / {board.totalUnits} ห้อง
                  {board.closed > 0 && ` · ปิด ${board.closed}`} ·{" "}
                  {formatThaiDate(activeDate)}
                </p>
              </div>
            </div>

            <p className="-mt-1 mb-3 px-1 text-[10px] text-brown-faint">แตะห้องที่มีน้องเพื่อย้าย/แยกห้อง · แตะห้องว่างเพื่อปิดห้อง (ซ่อม/ใช้งานไม่ได้) · แตะห้องที่ปิดเพื่อเปิด</p>

            {/* ต้องย้ายห้องถึงจะได้ห้องเชื่อม — ระบบไม่ย้ายเอง ร้านกดย้ายเอง */}
            {moveSuggestion && (
              <div className="mb-3 rounded-petflow-sm bg-wait/10 px-3 py-2.5 ring-1 ring-wait/50">
                <p className="flex items-center gap-1.5 text-[11px] font-extrabold text-wait">
                  <Icon name="alert" size={14} />
                  ย้ายห้องแล้วรับ {moveSuggestion.fixes.map((b) => b.catName).join(", ")} ได้
                </p>
                <p className="mt-0.5 text-[10px] text-brown-soft">
                  ห้องเชื่อมยังไม่มีห้องติดกันว่าง ถ้าย้ายนัดที่ยังไม่ถึงวันเข้าตามนี้จะได้ห้อง (ตัวที่เข้าพักแล้วไม่ย้าย)
                </p>
                <ul className="mt-1.5 space-y-1">
                  {moveSuggestion.moves.map((m) => (
                    <li key={m.bookingId} className="rounded-lg bg-card px-2 py-1.5 text-[10px] text-brown-soft">
                      <span className="font-extrabold text-petflow-chocolate">{m.catName}</span> · {m.customerName} ·{" "}
                      {m.typeName} <span className="font-bold">#{m.from} → #{m.to}</span>
                      {m.checkin && <span className="text-brown-faint"> · เข้า {m.checkin}</span>}
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  onClick={applyRoomMoves}
                  disabled={applyingMoves}
                  className="mt-2 h-9 w-full rounded-full bg-petflow-chocolate text-xs font-extrabold text-white disabled:opacity-50"
                >
                  {applyingMoves ? "กำลังย้าย…" : "ย้ายห้องตามนี้"}
                </button>
              </div>
            )}

            {/* จองเกินจำนวนห้อง — ต้องเห็นก่อนเพื่อน */}
            {board.overflow.length > 0 && (
              <div className="mb-3 rounded-petflow-sm bg-red-50 px-3 py-2 ring-1 ring-red-300">
                <p className="flex items-center gap-1.5 text-[11px] font-extrabold text-red-600">
                  <Icon name="alert" size={14} />
                  จองเกินจำนวนห้องที่มี {board.overflow.length} รายการ
                </p>
                <p className="mt-0.5 text-[10px] text-brown-soft">
                  แตะชื่อเพื่อย้ายประเภทห้องหรือเลื่อนวัน · การ์ดสีแดงอยู่ใต้ประเภทห้องที่จอง
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {overflowGroups.map((o) => (
                    <button
                      key={o.key}
                      type="button"
                      onClick={() => openEdit(o.household[0], o.household)}
                      className="max-w-full truncate rounded-full bg-card px-2.5 py-1 text-[10px] font-bold text-red-700 ring-1 ring-red-300 hover:bg-red-100"
                    >
                      {o.cats.map((b) => b.catName).join(", ")} · {o.roomName}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* รับต่อกันในวันเดียว — ห้องเดิมมีคนออกและคนเข้าวันนี้ */}
            {board.turnovers.length > 0 && (
              <div className="mb-3 rounded-petflow-sm bg-wait/10 px-3 py-2.5 ring-1 ring-wait/40">
                <p className="flex items-center gap-1.5 text-[11px] font-extrabold text-wait">
                  <Icon name="clock" size={14} />
                  ต้องเคลียร์ห้องรับต่อวันนี้ {board.turnovers.length} ห้อง
                </p>
                <ul className="mt-1.5 space-y-1.5">
                  {board.turnovers.map((u) => {
                    const out = u.leaving[0];
                    const inn = u.staying[0];
                    const outNames = u.leaving.map((x) => x.catName).join(", ");
                    const innNames = u.staying.map((x) => x.catName).join(", ");
                    // ห้องที่ถูกห้องเชื่อมยึดต่อ (ห้องย่อยของห้องเชื่อม) — ไม่มีสัตว์นอนในห้องนี้เอง inn จึงว่างได้
                    const gapOk = out?.pickupTime && inn?.arrivalTime
                      ? out.pickupTime <= inn.arrivalTime
                      : true;
                    return (
                      <li
                        key={`${u.typeId}-${u.unit}`}
                        className="rounded-lg bg-card px-2 py-1.5 text-[10px]"
                      >
                        <p className="font-extrabold text-petflow-chocolate">
                          {u.typeName} #{u.unit}
                        </p>
                        <p className="mt-0.5 text-brown-soft">
                          ออก: {outNames} · {out.customerName} —{" "}
                          <span className={out.pickupTime ? "font-bold text-ok" : "text-brown-faint"}>
                            {out.pickupTime ? `รับ ${out.pickupTime} น.` : "ยังไม่แจ้งเวลารับ"}
                          </span>
                        </p>
                        {inn ? (
                          <p className="text-brown-soft">
                            เข้า: {innNames} · {inn.customerName} —{" "}
                            <span className={inn.arrivalTime ? "font-bold text-ok" : "text-brown-faint"}>
                              {inn.arrivalTime ? `ส่ง ${inn.arrivalTime} น.` : "ยังไม่แจ้งเวลาส่ง"}
                            </span>
                          </p>
                        ) : (
                          <p className="text-brown-soft">เข้า: ใช้เป็นส่วนของ {u.partOf || "ห้องเชื่อม"}</p>
                        )}
                        {!gapOk && inn && (
                          <p className="mt-1 rounded bg-red-50 px-1.5 py-1 font-bold text-red-700">
                            เวลาชนกัน — คนใหม่มาส่ง {inn.arrivalTime} น. ก่อนคนเก่ามารับ{" "}
                            {out.pickupTime} น.
                          </p>
                        )}
                        {gapOk && inn && (!out.pickupTime || !inn.arrivalTime) && (
                          <p className="mt-1 text-brown-faint">
                            ใส่เวลารับ-ส่งในหน้าแก้ไขนัด จะเช็คให้ว่าคิวชนกันไหม
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {/* ผังห้องจริง — แยกตามประเภท ห้องละกล่อง */}
            <div className="space-y-3">
              {board.byType.map((t) => (
                <div key={t.typeId}>
                  <div className="mb-1.5 flex items-baseline justify-between gap-2">
                    <p className="text-[11px] font-extrabold text-petflow-chocolate">
                      {t.typeName}
                    </p>
                    <p
                      className={`text-[10px] font-bold ${
                        t.free === 0 ? "text-red-600" : "text-ok"
                      }`}
                    >
                      {t.free === 0 ? "เต็ม" : `ว่าง ${t.free}`} / {t.total} ห้อง
                      {t.closed > 0 && ` · ปิด ${t.closed}`}
                      {t.cats > 0 && ` · ${t.cats} ตัว`}
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-6">
                    {t.units.map((u) => {
                      // ห้องเชื่อม (ผังห้องจริง): ทุกห้องในชุดโชว์ชื่อแมว/ลูกค้าเดียวกัน (ห้องหลัก = staying, ห้องคู่ = linkStay)
                      const cats = u.staying.length > 0 ? u.staying : realLayout ? u.linkStay || [] : [];
                      const host = cats[0];
                      const isMain = u.staying.length > 0;
                      const busy = cats.length > 0 || !!u.partOf;
                      const linked = realLayout && !!u.partOf;
                      const mates = (u.linkUnits || []).filter((x) => !(x.typeId === t.typeId && x.unit === u.unit));
                      return (
                        <button
                          key={u.unit}
                          type="button"
                          onClick={() =>
                            host
                              ? u.partOf
                                ? openEdit(host as CalendarDay, cats as CalendarDay[])
                                : setMovingUnit({ typeId: t.typeId, typeName: t.typeName, unit: u.unit, cats: u.staying as CalendarDay[] })
                              : !u.partOf &&
                                setClosingUnit({ typeId: t.typeId, typeName: t.typeName, unit: u.unit, current: u.closed })
                          }
                          aria-label={host ? undefined : u.closed ? `ห้อง #${u.unit} ปิดอยู่ แตะเพื่อเปิดหรือแก้` : `ห้อง #${u.unit} ว่าง แตะเพื่อปิดห้อง`}
                          className={`min-h-[62px] rounded-xl px-2 py-1.5 text-left transition ${
                            linked
                              ? `bg-violet-100/70 ring-2 hover:bg-violet-100 ${u.turnover ? "ring-wait" : "ring-violet-300"}`
                              : u.turnover
                              ? "bg-wait/20 ring-1 ring-wait"
                              : busy
                                ? "bg-latte/25 ring-1 ring-latte-deep/40 hover:bg-latte/35"
                                : u.closed
                                  ? "bg-[repeating-linear-gradient(135deg,rgba(0,0,0,0.04)_0_6px,transparent_6px_12px)] ring-1 ring-brown-faint/50"
                                  : "bg-paper/50 ring-1 ring-dashed ring-petflow-line hover:bg-paper"
                          }`}
                        >
                          <p className="text-[9px] font-bold text-brown-faint">
                            #{u.unit}
                            {u.turnover && " · รับต่อ"}
                            {!u.turnover && u.arriving && " · เข้าวันนี้"}
                            {cats.length > 1 && ` · ${cats.length} ตัว`}
                          </p>
                          {u.partOf && (
                            <p className={`flex items-center gap-0.5 truncate text-[9px] font-bold ${linked ? "text-violet-700" : "text-latte-deep"}`}>
                              <Icon name="link" size={10} />
                              {u.partOf}
                            </p>
                          )}
                          {linked && mates.length > 0 && (
                            <p className="truncate text-[9px] font-bold text-violet-500">
                              คู่กับ {mates.map((x) => `${x.typeName} #${x.unit}`).join(", ")}
                            </p>
                          )}
                          {host ? (
                            <>
                              <p className="truncate text-[11px] font-extrabold text-petflow-chocolate">
                                {cats.map((x) => x.catName).join(", ")}
                              </p>
                              <p className="truncate text-[9px] text-brown-soft">
                                {host.customerName}
                              </p>
                              <p className="truncate text-[9px] text-brown-faint">
                                ถึง {host.checkout || "-"}
                              </p>
                              {(() => {
                                const ex = extrasOn ? bookingExtras(u.staying as CalendarDay[], liveBookings, billList) : [];
                                return ex.length > 0 ? (
                                  <p className="truncate text-[9px] font-bold text-wait">
                                    + {ex.map((x) => x.text).join(", ")}
                                  </p>
                                ) : null;
                              })()}
                            </>
                          ) : u.partOf ? (
                            <p className="pt-1 text-center text-[9px] text-brown-faint">
                              (ห้องที่เชื่อมอยู่)
                            </p>
                          ) : u.closed ? (
                            <>
                              <p className="flex items-center gap-1 truncate text-[11px] font-extrabold text-brown">
                                <Icon name="x" size={11} strokeWidth={2.6} />
                                ปิด · {u.closed.reason}
                              </p>
                              <p className="truncate text-[9px] text-brown-faint">
                                {u.closed.to ? `ถึง ${u.closed.to}` : "จนกว่าจะเปิด"}
                              </p>
                            </>
                          ) : (
                            <p className="pt-2 text-center text-[10px] font-bold text-brown-faint">
                              ว่าง
                            </p>
                          )}
                          {isMain && u.closed && (
                            <p className="mt-0.5 truncate text-[9px] font-bold text-red-600">
                              ห้องปิด ({u.closed.reason}) แต่มีน้องพักอยู่
                            </p>
                          )}
                          {u.leaving.length > 0 && (
                            <p className="mt-0.5 truncate text-[9px] text-wait">
                              {u.leaving.map((x) => x.catName).join(", ")}{" "}
                              {u.leaving.every((x) => x.checkout && x.checkout.slice(0, 10) > activeDate)
                                ? "ย้ายห้องวันนี้"
                                : u.leaving.every((x) => x.pickupTime)
                                  ? `ออกวันนี้ ${u.leaving.map((x) => x.pickupTime || "").sort().pop()} น.`
                                  : "ออกวันนี้"}
                            </p>
                          )}
                          {/* เลขในวงเล็บ = แมวที่เกินราคาห้อง (Cat Tower จุ 4 มา 5 = เกิน 1 ตัว +50) */}
                          {(u.overCapacity || u.extraCats > 0) && (
                            <p className="mt-0.5 truncate text-[9px] font-bold text-red-600">
                              เกินความจุ ({Math.max(0, u.staying.length - u.baseCats)})
                            </p>
                          )}
                        </button>
                      );
                    })}
                    {overflowByType(t.typeId).map((o) => (
                      <OverflowCard key={o.key} o={o} onOpen={() => openEdit(o.household[0], o.household)} />
                    ))}
                  </div>
                </div>
              ))}
              {overflowNoType.length > 0 && (
                <div>
                  <p className="mb-1.5 text-[11px] font-extrabold text-red-600">ยังไม่มีห้อง</p>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-6">
                    {overflowNoType.map((o) => (
                      <OverflowCard key={o.key} o={o} onOpen={() => openEdit(o.household[0], o.household)} />
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {view === "month" && (
        <>
        {/* ปฏิทินเดือนแบบเต็มจอ — ช่องใหญ่ เห็นชื่อน้องในแต่ละวัน แยกสีตามประเภทห้อง */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-brown-soft">แตะวันที่เพื่อดูรายการของวันนั้น</p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-[11px] font-extrabold text-petflow-chocolate">เข้าพัก:</span>
            {rooms
              .filter((r) => (r.count || 0) > 0 || r.composedOf?.length)
              .map((r) => (
                <span key={r.id} className="inline-flex items-center gap-1.5 text-[11px] font-bold text-brown-soft">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: roomColors[r.id] }} />
                  {r.name}
                </span>
              ))}
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-brown-soft">
              <Icon name="bath" size={12} className="text-latte-deep" />
              อาบน้ำ
            </span>
          </div>
        </div>
        <div className="grid grid-cols-7 gap-1 sm:gap-1.5 lg:gap-2">
          {["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัส", "ศุกร์", "เสาร์"].map((d, i) => (
            <div key={d} className="pb-1 text-center text-xs font-bold text-brown-faint">
              <span className="sm:hidden">{["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"][i]}</span>
              <span className="hidden sm:inline">{d}</span>
            </div>
          ))}
          {Array.from({ length: startPad }).map((_, i) => (
            <div key={`pad-${i}`} />
          ))}
          {Array.from({ length: daysInMonth }).map((_, i) => {
            const day = i + 1;
            const key = `${ym}-${String(day).padStart(2, "0")}`;
            const dayItems = liveBookings.filter((b) => bookingOnDate(b, key));
            const stayItems = dayItems.filter((b) => b.service === "room");
            const stays = stayItems.length;
            const appts = dayItems.length - stays;
            const isToday = key === today;
            const isSelected = key === activeDate;
            const isPast = key < today;
            const keyClosed =
              closedWeekdays.includes(new Date(`${key}T00:00:00`).getDay()) ||
              closedDates.some((c) => c.date === key);
            // สีพื้นช่อง = ประเภทห้องที่มีน้องพักมากที่สุดวันนั้น
            const byRoom = new Map<string, number>();
            for (const b of stayItems) {
              const r = roomOn(b, key).room || "";
              byRoom.set(r, (byRoom.get(r) || 0) + 1);
            }
            const topRoom = [...byRoom.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
            const tint = topRoom ? roomColors[topRoom] : undefined;
            // เรียงตามเวลา: มาส่ง/อาบน้ำ/มารับ ที่ลูกค้าแจ้งเวลาแล้วขึ้นก่อน น้องที่พักต่อไว้ท้าย
            const entries = dayEntries(groupBookings(dayItems), key);
            const shown = entries.slice(0, 3);
            const dropIns = stayItems.filter((b) => dayMoves(b, key).some((x) => x.kind === "in")).length;
            const pickUps = stayItems.filter((b) => dayMoves(b, key).some((x) => x.kind === "out")).length;
            return (
              <button
                key={key}
                type="button"
                onClick={() => pickDate(key)}
                aria-label={`${day} · พัก ${stays} · อาบน้ำ ${appts}`}
                style={tint && !isSelected && !keyClosed ? { background: `${tint}33` } : undefined}
                className={`flex min-h-[64px] flex-col items-stretch gap-1 rounded-xl p-1 text-left transition sm:min-h-[104px] sm:p-2 lg:min-h-[128px] ${
                  isSelected
                    ? "bg-latte/40 text-petflow-chocolate ring-2 ring-latte-deep"
                    : isToday
                      ? "bg-honey/30 text-petflow-chocolate ring-2 ring-honey-deep"
                      : keyClosed
                        ? "bg-wait/10 text-brown-faint hover:bg-wait/15"
                        : "bg-paper/60 text-brown hover:brightness-95"
                } ${isPast && !isSelected ? "opacity-60" : ""}`}
              >
                <span className="flex items-center justify-between gap-1">
                  <span className="text-sm font-extrabold leading-none sm:text-base">{day}</span>
                  {keyClosed && (
                    <span className="rounded-full bg-wait px-1.5 py-0.5 text-[9px] font-bold leading-none text-white">
                      ปิด
                    </span>
                  )}
                </span>
                {/* มือถือ: เขียนเป็นคำว่า พัก / อาบน้ำ + จำนวนน้อง (จุดอย่างเดียวอ่านไม่ออก) */}
                <span className="flex min-w-0 flex-col gap-0.5 sm:hidden">
                  {stays > 0 && (
                    <span
                      className="rounded px-0.5 text-[9px] font-extrabold leading-tight text-petflow-chocolate"
                      style={{ background: `${tint || "#9ca3af"}66`, borderLeft: `2px solid ${tint || "#9ca3af"}` }}
                    >
                      พัก {stays}
                    </span>
                  )}
                  {dropIns > 0 && (
                    <span className="rounded bg-ok px-0.5 text-[9px] font-extrabold leading-tight text-white">
                      มาส่ง {dropIns}
                    </span>
                  )}
                  {pickUps > 0 && (
                    <span className="rounded bg-card px-0.5 text-[9px] font-extrabold leading-tight text-latte-deep ring-1 ring-latte-deep/40">
                      มารับ {pickUps}
                    </span>
                  )}
                  {appts > 0 && (
                    <span className="rounded bg-latte-deep px-0.5 text-[9px] font-extrabold leading-tight text-white">
                      อาบน้ำ {appts}
                    </span>
                  )}
                </span>
                {/* จอใหญ่: ชื่อน้องในแต่ละวัน */}
                <span className="hidden min-w-0 flex-col gap-0.5 sm:flex">
                  {shown.map(({ group: g, move }) => {
                    const b = g[0];
                    const names = g.map((x) => x.catName).join(", ");
                    const isStay = b.service === "room";
                    const dayRoom = isStay ? roomOn(b, key).room || "" : "";
                    const color = isStay ? roomColors[dayRoom] || "#9ca3af" : undefined;
                    const roomName = isStay ? rooms.find((r) => r.id === dayRoom)?.name || "" : "";
                    const tag = `${dayMoveLabel(move.kind, b.transport)}${move.time ? ` ${move.time}` : ""}`;
                    return (
                      <span
                        key={`${b.id}-${move.kind}`}
                        title={`${tag}${roomName ? ` ${roomName}` : ""} · ${names} · ${b.customerName}`}
                        className={`flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-bold leading-tight lg:text-[11px] ${
                          color ? "text-petflow-chocolate" : "bg-card/80 text-latte-deep"
                        }`}
                        style={color ? { background: `${color}66`, borderLeft: `3px solid ${color}` } : undefined}
                      >
                        <span
                          className={`shrink-0 whitespace-nowrap rounded px-1 text-[9px] font-extrabold lg:text-[10px] ${
                            move.kind === "in"
                              ? "bg-ok text-white"
                              : move.kind === "stay"
                                ? "bg-card/80 text-petflow-chocolate"
                                : move.kind === "out"
                                  ? "bg-card text-latte-deep ring-1 ring-latte-deep/40"
                                  : "bg-latte-deep text-white"
                          }`}
                        >
                          {tag}
                        </span>
                        <span className="min-w-0 max-w-full truncate">{names}</span>
                      </span>
                    );
                  })}
                  {entries.length > shown.length && (
                    <span className="px-1 text-[10px] font-bold text-brown-faint">
                      +{entries.length - shown.length} รายการ
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
        </>
        )}
      </section>

      <section ref={queueRef} className="scroll-mt-4 rounded-petflow bg-card p-4 shadow-petflow-sm">
        <div className="mb-3 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">
              {activeDate === today ? "Today" : "Day"}
            </p>
            <h2 className="text-base font-extrabold text-petflow-chocolate">
              {formatThaiDate(activeDate)}
            </h2>
            <p className="text-xs text-brown-soft">
              {(() => {
                const stays = dayBookings.filter((b) => b.service === "room").length;
                const appts = dayBookings.length - stays;
                const parts = [
                  stays > 0 ? `เข้าพัก ${stays}` : "",
                  appts > 0 ? `อาบน้ำ ${appts}` : "",
                ].filter(Boolean);
                return parts.length ? parts.join(" · ") : "ไม่มีรายการ";
              })()}
            </p>
            {dayIsClosed && (
              <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-wait/10 px-2.5 py-1 text-[11px] font-bold text-wait">
                <Icon name="alert" size={12} />
                ร้านปิดวันนี้
                {closedByWeekday
                  ? " (วันหยุดประจำสัปดาห์ — แก้ได้ที่ ตั้งค่า > อาบน้ำ)"
                  : closedDates.find((c) => c.date === activeDate)?.note
                    ? ` — ${closedDates.find((c) => c.date === activeDate)?.note}`
                    : ""}
              </p>
            )}
          </div>
          {/* ปุ่มรองของทั้งวัน — จองใหม่หลักอยู่ที่ปุ่ม + ในแถบล่าง */}
          <MoreMenu
            label="ตัวเลือกของวันนี้"
            items={[
              {
                label: `จองคิววันที่ ${formatThaiDate(activeDate)}`,
                icon: "plus",
                onClick: () => router.push(`/admin/bookings/new?date=${activeDate}`),
              },
              {
                label: togglingClosed
                  ? "กำลังบันทึก…"
                  : closedByWeekday
                    ? "วันหยุดประจำ (แก้ที่ ตั้งค่า > อาบน้ำ)"
                    : dayIsClosed
                      ? "เปิดรับคิววันนี้"
                      : "ปิดรับคิววันนี้",
                icon: dayIsClosed ? "check" : "x",
                disabled: togglingClosed || closedByWeekday,
                onClick: toggleDayClosed,
              },
            ]}
          />
        </div>
        {/* กรองตามสถานะ พร้อมตัวเลข — กวาดงานค้างได้เร็วโดยไม่ต้องไล่อ่านทีละใบ */}
        {dayBookings.length > 0 && statusChips.length > 1 && (
          <div className="mb-3 flex flex-wrap gap-1.5">
            {statusChips.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={statusFilter === c.id}
                onClick={() => setStatusFilter(c.id)}
                className={`flex min-h-[40px] items-center gap-1.5 rounded-full px-3.5 text-xs font-bold transition ${
                  statusFilter === c.id
                    ? "bg-petflow-chocolate text-card"
                    : "bg-paper text-brown-soft hover:bg-honey/20"
                }`}
              >
                {c.label}
                <span
                  className={`rounded-full px-1.5 text-[10px] leading-4 ${
                    statusFilter === c.id ? "bg-card/20" : "bg-card text-brown"
                  }`}
                >
                  {c.count}
                </span>
              </button>
            ))}
          </div>
        )}
        <ul className="space-y-2.5">
          {shownGroups.length === 0 ? (
            <li className="rounded-petflow-sm border border-dashed border-petflow-line">
              <EmptyState
                icon="calendar"
                title={
                  dayBookings.length === 0 ? "ไม่มีนัด/การเข้าพักในวันนี้" : "ไม่มีรายการในสถานะนี้"
                }
              />
              {dayBookings.length === 0 && (
                <div className="-mt-3 pb-5 text-center">
                  <Link
                    href={`/admin/bookings/new?date=${activeDate}`}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-honey/40 px-4 text-xs font-extrabold text-petflow-chocolate"
                  >
                    <Icon name="plus" size={16} />
                    จองคิววันนี้
                  </Link>
                </div>
              )}
            </li>
          ) : (
            shownGroups.map((group) => {
              const b = group[0];
              // นับแบบเดียวกับป้ายสถานะ — ออกบิลแล้ว/เลยเวลานัดแล้ว ถือว่ายืนยันแล้ว
              // (เมื่อก่อนป้ายขึ้น "ยืนยันแล้ว" แต่ปุ่มหลักยังเป็น "ยืนยันนัด")
              // บิลเดียวคลุมทั้งบ้าน (รวมอาบน้ำก่อนกลับ) → ตัวไหนมีบิล ถือว่าทั้งการ์ดคิดเงินแล้ว
              // อาบก่อนกลับระหว่างเข้าพัก = ส่วนหนึ่งของนัดเข้าพัก — สถานะ/บิลตามการเข้าพัก
              // (เมื่อก่อนการ์ดอาบน้ำวันออกยังขึ้น "รอยืนยัน" + ปุ่มยืนยัน/ออกบิล ทั้งที่ยืนยันและออกบิลรวมไปแล้ว)
              const hostStay = b.service === "room" ? undefined : stayForGroom(b, liveBookings);
              const inStayBath = !!hostStay && group.every((x) => !!stayForGroom(x, liveBookings));
              // บิลค่าห้องปิดไปแล้วตอนเพิ่มอาบน้ำนี้ → ปุ่มบิลเป็นของนัดอาบน้ำเอง (ออกบิลแยก)
              const billSeparately = inStayBath && group.some((x) => sepBaths.has(x.id));
              const statusOf = (x: CalendarDay) => (inStayBath ? stayForGroom(x, liveBookings) || x : x);
              // ฝั่งการ์ดเข้าพัก: แถวอาบก่อนกลับของน้องในบ้านนี้ — ยืนยัน/พร้อมกลับ/ปิดงานไปพร้อมกัน
              const bathRows =
                b.service === "room"
                  ? liveBookings.filter((x) => x.service !== "room" && group.some((s) => stayForGroom(x, [s])))
                  : [];
              const groupBilled = group.some((x) => billedIds.has(statusOf(x).id));
              const allConfirmed = group.map(statusOf).every(
                (x) =>
                  x.status === "confirmed" ||
                  (x.status === "pending" && groupBilled) ||
                  effectiveBookingStatus(x, today, billedIds) === "confirmed"
              );
              const stage = effectiveBookingStatus(statusOf(group[0]), today, billedIds);
              const withBath = [...group, ...bathRows];
              const bathMissing = Math.max(0, ...group.map((x) => missingBath.get(x.id) || 0));
              // บิลของการเข้าพักนี้ (ใบที่ต้องเพิ่มค่าอาบ) — การ์ดอาบระหว่างพักชี้ไปบิลค่าห้อง
              const stayBillId = inStayBath && hostStay ? hostStay.id : b.id;
              // "พร้อมกลับบ้าน" ส่งการ์ดหาลูกค้าทันที — ขึ้นเป็นปุ่มหลักเฉพาะวันกลับบ้าน (หรือเลยมาแล้ว)
              // ก่อนหน้านั้นพับไว้ในเมนู ⋯ กันเผลอกดตั้งแต่วันยืนยันนัด
              const leaveDay = (b.service === "room" ? b.checkout || b.checkin || b.date : b.date || "").slice(0, 10);
              const tooEarly = !!leaveDay && today < leaveDay;
              const catNames = group.map((x) => x.catName).join(", ");
              const caseDone = paidCases[b.id] === true;
              const many = group.length > 1;
              // ลูกค้ามาส่ง/มารับวันนี้กี่โมง — ป้ายเด่นบนการ์ด
              const moves = dayMoves(b, activeDate).filter((x) => x.kind === "in" || x.kind === "out");
              const movedIn = moves.some((x) => x.kind === "in");
              const movedOut = moves.some((x) => x.kind === "out");

              // ปุ่มหลักของการ์ด — ขั้นถัดไปของงาน (ยืนยัน → พร้อมรับกลับ → ปิดงาน) มีได้ทีละปุ่มเดียว
              const primary =
                stage === "no_show" || stage === "cancelled" || inStayBath
                  ? null
                  : !allConfirmed && stage !== "ready" && stage !== "done"
                  ? { label: "ยืนยันนัด", icon: "check", run: () => confirmGroup(withBath) }
                  : allConfirmed && stage !== "ready" && stage !== "done"
                    ? tooEarly
                      ? null
                      : { label: "พร้อมกลับบ้าน", icon: "send", run: () => setStageFor(withBath, "set_ready") }
                    : stage === "ready"
                      ? timelineOn
                        ? { label: "ปิดงาน · จบเคส", icon: "check", run: () => closeCase(withBath, b.id) }
                        : { label: "ปิดงาน", icon: "check", run: () => setStageFor(withBath, "set_done") }
                      : null;

              // ปุ่มรองทั้งหมดรวมไว้ในเมนู ⋯ (ชื่อซ้ำกันไม่ได้ เพราะเมนูใช้ชื่อเป็น key)
              const used = new Set<string>();
              const uniq = (label: string) => {
                let l = label;
                for (let n = 2; used.has(l); n += 1) l = `${label} (${n})`;
                used.add(l);
                return l;
              };
              const menu: { label: string; icon?: string; onClick: () => void; danger?: boolean }[] = [
                ...(many
                  ? [{ label: uniq("แก้ไข / ยกเลิก"), icon: "edit", onClick: () => setManaging(group) }]
                  : [
                      { label: uniq("แก้ไขนัด"), icon: "edit", onClick: () => openEdit(b, group) },
                      ...((b.service === "room" || !!b.checkout) && b.checkout
                        ? [{ label: uniq("ต่อคืน"), icon: "bed", onClick: () => extendStay(group) }]
                        : []),
                      { label: uniq("เพิ่มน้องในนัดนี้"), icon: "plus", onClick: () => addCatToGroup(group) },
                    ]),
                ...(b.customerId
                  ? [
                      {
                        label: uniq("ดูข้อมูลลูกค้า"),
                        icon: "user",
                        onClick: () => router.push(`/admin/customers?id=${b.customerId}`),
                      },
                    ]
                  : []),
                {
                  label: uniq("เพิ่มลงปฏิทิน (iCal)"),
                  icon: "download",
                  onClick: () => {
                    window.location.href = `/api/calendar/${b.id}`;
                  },
                },
                ...(!inStayBath && tooEarly && allConfirmed && stage !== "ready" && stage !== "done" && stage !== "no_show"
                  ? [{ label: uniq("พร้อมกลับบ้าน (ก่อนกำหนด)"), icon: "send", onClick: () => setStageFor(withBath, "set_ready") }]
                  : []),
                // เปิดไทม์ไลน์ไว้: ปิดงานจบเคสได้ทุกเมื่อ (ไม่ต้องกดพร้อมกลับบ้านก่อน) — ยังไม่รับเงินจะถามก่อน
                ...(timelineOn && !inStayBath && stage !== "done" && stage !== "no_show" && stage !== "ready"
                  ? [{ label: uniq("ปิดงาน · จบเคส"), icon: "check", onClick: () => closeCase(withBath, b.id) }]
                  : []),
                ...(stage !== "done" && stage !== "no_show"
                  ? [{ label: uniq("ไม่มาตามนัด"), icon: "x", onClick: () => setStageFor(group, "set_no_show") }]
                  : []),
                // บ้านที่มาหลายตัว ยกเลิกทั้งบ้าน/รายตัวอยู่ในแผ่น "แก้ไข / ยกเลิก"
                ...(many
                  ? []
                  : [{ label: uniq("ยกเลิกนัด"), icon: "trash", danger: true, onClick: () => cancelGroup(group) }]),
              ];

              return (
              <li
                key={group.map((x) => x.id).join(",")}
                className={`rounded-petflow-sm border p-3 ${
                  caseDone
                    ? "border-ok/50 bg-ok/5"
                    : "border-petflow-line bg-paper/50"
                }`}
              >
                {caseDone && (
                  <p className="mb-2.5 flex items-center gap-1.5 rounded-petflow-sm bg-ok/15 px-2.5 py-1.5 text-[11px] font-extrabold text-ok">
                    <Icon name="check" size={14} strokeWidth={2.4} />
                    เคสนี้จบแล้ว — ชำระครบ ปิดงานเรียบร้อย
                  </p>
                )}
                {/* นัดที่ลูกค้าจองเอง ต่างจากนัดที่ร้านสร้าง: "รอยืนยัน" = รอ "ร้าน" กดรับ ไม่ใช่รอลูกค้า */}
                {!allConfirmed && group.some((x) => x.selfBooked) && (
                  <p className="mb-2.5 flex items-start gap-1.5 rounded-petflow-sm bg-honey/25 px-2.5 py-1.5 text-[11px] font-extrabold text-wait">
                    <Icon name="user" size={14} className="mt-px shrink-0" />
                    <span>
                      ลูกค้าจองเองผ่านแอป — กด “ยืนยันนัด” เพื่อรับคิว
                      (ระบบจะแจ้งลูกค้าทาง LINE ให้อัตโนมัติ)
                    </span>
                  </p>
                )}
                <div className="flex items-start gap-3">
                  <CustomerLink customerId={b.customerId} plain>
                    <Avatar name={b.customerName} />
                  </CustomerLink>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 break-words text-sm font-extrabold text-petflow-chocolate">
                        <CustomerLink customerId={b.customerId}>{b.customerName}</CustomerLink>
                      </p>
                      {belongingsOn &&
                        (() => {
                          const be = belongingsAll ? belongingsFor(belongingsAll, group.map((x) => x.id)) : undefined;
                          return hasBelongings(be) && !be!.returnedAt ? (
                            <span className="ml-auto shrink-0 rounded-full bg-wait px-2 py-0.5 text-[10px] font-bold text-white">
                              🎒 ของฝาก
                            </span>
                          ) : null;
                        })()}
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          caseDone || stage === "done"
                            ? "bg-ok text-white"
                            : stage === "ready"
                              ? "bg-latte-deep text-white"
                              : stage === "no_show"
                                ? "bg-red-50 text-red-600"
                                : allConfirmed
                                  ? "bg-sage/20 text-ok"
                                  : "bg-honey/25 text-wait"
                        }`}
                      >
                        {caseDone
                          ? "จบเคส"
                          : stage === "ready"
                            ? "พร้อมรับกลับ"
                            : BOOKING_STATUS_LABELS[stage] || "รอยืนยัน"}
                      </span>
                    </div>
                    <p className="flex items-center gap-1 break-words text-xs font-bold text-brown">
                      <Icon name="paw" size={13} className="text-brown-soft" />
                      <span className="min-w-0">
                        <CustomerLink customerId={b.customerId}>{catNames}</CustomerLink>
                        {many ? ` (${group.length} ตัว)` : ""}
                      </span>
                    </p>
                    <p className="mt-0.5 flex items-center gap-1 break-words text-xs text-brown-soft">
                      <Icon name={b.service === "room" ? "bed" : "bath"} size={13} />
                      {hasTransport(b.transport) && (
                        <Icon name={b.transport.atHome ? "home" : "car"} size={13} className="text-petflow-chocolate" />
                      )}
                      <span className="min-w-0">
                        {b.service === "room"
                          ? householdRoomsOn
                            ? householdRoomSummary(group, (id) => rooms.find((r) => r.id === id)?.name || id || "ห้องพัก")
                            : roomSummary(b, (id) => rooms.find((r) => r.id === id)?.name || id || "ห้องพัก")
                          : "อาบน้ำ"}{" "}
                        · {bookingWhen(b)}
                      </span>
                    </p>
                    {/* อาบน้ำก่อนกลับ = ส่วนหนึ่งของการเข้าพัก (บิลเดียวกัน) — โชว์ทั้งสองฝั่งให้เห็นว่าเป็นนัดเดียวกัน */}
                    {(() => {
                      if (b.service === "room") {
                        const ids = new Set(group.map((x) => x.id));
                        const baths = liveBookings.filter((x) => {
                          const st = stayForGroom(x, liveBookings);
                          return !!st && ids.has(st.id);
                        });
                        if (baths.length === 0) return null;
                        return (
                          <p className="mt-0.5 flex items-center gap-1 text-xs font-bold text-petflow-chocolate">
                            <Icon name="bath" size={13} />
                            อาบน้ำก่อนกลับ {baths[0].date} · {baths[0].time || "ยังไม่ระบุเวลา"}
                            {new Set(baths.map((x) => x.catName)).size < new Set(group.map((x) => x.catName)).size
                              ? ` (${Array.from(new Set(baths.map((x) => x.catName))).join(", ")})`
                              : ""}
                          </p>
                        );
                      }
                      return stayForGroom(b, liveBookings) ? (
                        <p className="mt-0.5 flex items-center gap-1 text-[11px] font-bold text-latte-deep">
                          <Icon name="bed" size={12} />
                          {group.some((x) => sepBaths.has(x.id))
                            ? "อาบก่อนกลับ · อยู่ในการเข้าพัก (บิลค่าห้องปิดแล้ว → ออกบิลอาบน้ำแยก)"
                            : "อาบก่อนกลับ · อยู่ในการเข้าพัก (บิลรวมกับค่าห้อง)"}
                        </p>
                      ) : null;
                    })()}
                    <ExtrasNote
                      extras={extrasOn ? bookingExtras(group, liveBookings, billList) : []}
                      many={many}
                      skipGrooming={b.service !== "room" || bathRows.length > 0}
                    />
                    {moves.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {moves.map((x) => (
                          <span
                            key={x.kind}
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                              !x.time
                                ? "bg-wait/10 text-wait"
                                : x.kind === "in"
                                  ? "bg-ok text-white"
                                  : "bg-latte-deep text-white"
                            }`}
                          >
                            <Icon name="clock" size={12} strokeWidth={2.2} />
                            {x.time ? `${x.time} น. ` : ""}
                            {dayMoveLabel(x.kind, b.transport)}
                            {!x.time && " · ยังไม่แจ้งเวลา"}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                {timelineOn && stage !== "cancelled" && stage !== "no_show" && (() => {
                  const tl = {
                    stage,
                    allConfirmed,
                    started: bookingStarted(statusOf(b), today),
                    invoice: b.id in cardInvoices ? cardInvoices[b.id] : undefined,
                    startDate: statusOf(b).checkin || statusOf(b).date,
                  };
                  const alert = inStayBath && !billSeparately ? null : unpaidAlert(timelineCfg, tl);
                  return (
                    <>
                      <BookingTimeline steps={bookingTimeline(timelineCfg, tl)} />
                      {alert && (
                        <Link
                          href={`/admin/billing?bookingId=${inStayBath && hostStay && !billSeparately ? hostStay.id : b.id}`}
                          className="mt-2 flex items-center gap-2 rounded-petflow-sm border border-wait/40 bg-wait/10 px-3 py-2 text-xs font-extrabold text-wait"
                        >
                          <Icon name="receipt" size={16} strokeWidth={2.2} />
                          <span className="min-w-0 flex-1">{alert}</span>
                          <Icon name="chevron" size={16} />
                        </Link>
                      )}
                    </>
                  );
                })()}
                <CatTags group={group} />
                {/* โน้ตของบ้านนี้เฉพาะรอบนี้ + เตือนโน้ตรอบที่แล้ว (เปิดรายร้าน) */}
                {stayNotesOn && (b.service === "room" || !stayForGroom(b, liveBookings)) && <StayNoteBox group={group} />}
                {belongingsOn &&
                  (b.service === "room" || (belongingsCfg.groom && !stayForGroom(b, liveBookings))) && (
                    <BelongingsBox group={group} today={today} chips={belongingsCfg.chips} />
                  )}
                {/* มัดจำตอนลูกค้าจองเอง — เห็นทันทีว่าใครโอนแล้ว/ยังไม่โอน (แตะเพื่อเปิดดูสลิป/กดรับมัดจำ) */}
                {(() => {
                  const dep = group.find((x) => x.depositAmount);
                  if (!dep?.depositAmount) return null;
                  const st = dep.depositStatus || "none";
                  return (
                    <button
                      type="button"
                      onClick={() => openEdit(dep, group)}
                      className={`mt-2 flex min-h-[32px] items-center gap-1.5 rounded-full px-3 text-[11px] font-extrabold ${
                        st === "paid"
                          ? "bg-sage/20 text-ok"
                          : st === "pending_review"
                            ? "bg-honey/25 text-wait"
                            : "bg-red-50 text-red-600"
                      }`}
                    >
                      💰 มัดจำ {dep.depositAmount.toLocaleString()} ฿ · {DEPOSIT_STATUS_LABEL[st]}
                    </button>
                  );
                })()}
                {/* อาบก่อนกลับระหว่างเข้าพัก ใช้ข้อตกลง/สมุดวัคซีนของการเข้าพัก — ไม่ซ้ำแถวที่นี่ */}
                {(b.service === "room" || (groomConsent && !stayForGroom(b, liveBookings))) &&
                  (b.consentAcceptedAt ? (
                    <div className="mt-2 flex items-center gap-2">
                      <p className="flex min-w-0 items-center gap-1 text-[11px] font-bold text-ok">
                        <Icon name="check" size={13} strokeWidth={2.4} />
                        <span className="min-w-0">
                          ยอมรับข้อตกลงแล้ว เมื่อ {formatThaiDateTime(b.consentAcceptedAt)}
                        </span>
                      </p>
                      {b.consentSignature && (
                        <button
                          type="button"
                          onClick={() => setZoomSignature(b.consentSignature!)}
                          className="flex min-h-[40px] shrink-0 items-center"
                          title="กดดูลายเซ็นแบบเต็ม"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={b.consentSignature}
                            alt="ลายเซ็นลูกค้า — กดเพื่อดูขยาย"
                            className="h-7 w-16 rounded border border-petflow-line bg-white object-contain"
                          />
                        </button>
                      )}
                    </div>
                  ) : (
                    <p className="mt-2 flex items-center gap-1 text-[11px] font-bold text-wait">
                      <Icon name="clock" size={13} />
                      ยังไม่กดยอมรับข้อตกลง
                    </p>
                  ))}
                {/* สมุดวัคซีนรายตัว — โชว์ทุกนัดเข้าพัก พนักงานแนบเองได้ ไม่ต้องรอลูกค้ากดยอมรับข้อตกลงก่อน
                    นัดอาบน้ำอย่างเดียวไม่ใช้สมุดวัคซีน (เว้นแต่ร้านตั้งให้ขอ) — เหลือแค่แถวหยดยาเห็บหมัด (ถ้ามี)
                    อาบก่อนกลับระหว่างเข้าพักใช้สมุดของการเข้าพัก */}
                <div className="mt-1 space-y-1">
                  {group.filter((x) => b.service !== "groom" || ((groomVaccine || x.fleaTickTreated) && !stayForGroom(x, liveBookings))).map((x) => (
                    <div key={x.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
                      <span className="flex items-center gap-1 font-bold text-brown-soft">
                        <Icon name="paw" size={12} />
                        <CustomerLink customerId={x.customerId || b.customerId}>{x.catName}</CustomerLink>
                      </span>
                      {(b.service !== "groom" || groomVaccine) && (
                        <VaccinePhotosAdmin bookingId={x.id} value={x.vaccinePhotoUrl} onDone={load} />
                      )}
                      {x.fleaTickTreated && (
                        <span className="flex items-center gap-1 font-bold text-ok">
                          <Icon name="check" size={12} strokeWidth={2.4} />
                          ป้องกันเห็บหมัดแล้ว
                        </span>
                      )}
                    </div>
                  ))}
                </div>
                {hasTransport(b.transport) && (
                  <div className="mt-1.5 flex items-start gap-2 rounded-petflow-sm bg-honey/15 px-2.5 py-1.5 text-[11px]">
                    <Icon name={b.transport.atHome ? "home" : "car"} size={14} className="mt-px shrink-0 text-petflow-chocolate" />
                    <span className="min-w-0 flex-1 break-words">
                      <b className="text-petflow-chocolate">
                        {b.service === "room"
                          ? [
                              b.transport.pickup && `รับน้อง ${b.checkin || b.date}`,
                              b.transport.dropoff && `ส่งกลับ ${b.checkout || ""}`,
                            ]
                              .filter(Boolean)
                              .join(" · ")
                          : transportLabel(b.transport)}
                      </b>
                      {b.transport.address && (
                        <span className="block text-brown-soft">{b.transport.address}</span>
                      )}
                      {!b.transport.mapUrl && !b.transport.address && (
                        <span className="block font-bold text-wait">
                          {b.transport.atHome ? "รอลูกค้าส่งที่อยู่" : "รอลูกค้าส่งจุดรับ-ส่ง"}
                        </span>
                      )}
                    </span>
                    {b.transport.mapUrl && (
                      <a
                        href={b.transport.mapUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex min-h-[32px] shrink-0 items-center gap-1 rounded-full bg-card px-2.5 font-bold text-latte-deep shadow-petflow-sm"
                      >
                        <Icon name="pin" size={13} />
                        แผนที่
                      </a>
                    )}
                  </div>
                )}
                {/* เวลาของอีกวัน (เช่น วันนี้มาส่ง → บอกเวลามารับไว้ด้วย) — ของวันนี้อยู่ในป้ายด้านบนแล้ว */}
                {((b.arrivalTime && !movedIn) || (b.pickupTime && !movedOut)) && (
                  <p className="mt-1.5 flex items-start gap-1 text-[11px] font-bold text-latte-deep">
                    <Icon name="clock" size={13} className="mt-px" />
                    <span className="min-w-0">
                      {[
                        b.arrivalTime && !movedIn && `ลูกค้าแจ้งเวลาส่งน้อง: ${b.arrivalTime}`,
                        b.pickupTime && !movedOut && `ลูกค้าแจ้งเวลารับน้อง: ${b.pickupTime}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </p>
                )}
                {group
                  .filter((x) => x.careNote)
                  .map((x) => (
                    <p
                      key={x.id}
                      className="mt-1.5 flex items-start gap-1.5 rounded-petflow-sm bg-sage/15 px-2.5 py-1.5 text-[11px] text-brown break-words"
                    >
                      <Icon name="doc" size={13} className="mt-px text-brown-soft" />
                      <span className="min-w-0">
                        {x.catName}: {x.careNote}
                      </span>
                    </p>
                  ))}
                {/* คำตอบทุกข้อที่ลูกค้ากรอกไว้ (ก่อนอาบน้ำ/ก่อนเข้าพัก) — กดเปิดดูได้ตรงนี้ ไม่ต้องย้อนหาใน Telegram */}
                <IntakeAnswers key={group.map((x) => x.id).join(",")} ids={group.map((x) => x.id)} />

                {bathMissing > 0 && (
                  <Link
                    href={`/admin/billing?bookingId=${stayBillId}`}
                    className="mt-3 flex items-center gap-2 rounded-petflow-sm border border-wait/40 bg-wait/10 px-3 py-2 text-xs font-extrabold text-wait"
                  >
                    <Icon name="alert" size={16} strokeWidth={2.2} />
                    <span className="min-w-0 flex-1">
                      ยังไม่ได้ใส่ค่าอาบน้ำในบิล{bathMissing > 1 ? ` (${bathMissing} ตัว)` : ""}
                      <span className="block text-[11px] font-bold opacity-80">กดเพื่อเพิ่มในบิลห้องพักก่อนรับเงิน</span>
                    </span>
                    <Icon name="chevron" size={16} />
                  </Link>
                )}
                {/* แถวปุ่ม: ปุ่มหลัก 1 ปุ่ม · สถานะบิล · เมนู ⋯ รวมปุ่มรองทั้งหมด */}
                <div className="mt-3 flex items-center gap-2">
                  {primary ? (
                    <button
                      type="button"
                      onClick={primary.run}
                      className={`flex min-h-[40px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-extrabold shadow-petflow-sm ${
                        primary.label === "พร้อมกลับบ้าน"
                          ? "bg-latte-deep text-white"
                          : "bg-petflow-chocolate text-card"
                      }`}
                    >
                      <Icon name={primary.icon} size={16} strokeWidth={2.2} />
                      <span className="truncate">{primary.label}</span>
                    </button>
                  ) : (
                    <span className="flex-1" />
                  )}
                  <BillButton
                    bookingId={inStayBath && hostStay && !billSeparately ? hostStay.id : b.id}
                    onPaidState={(paid) =>
                      setPaidCases((prev) =>
                        prev[b.id] === paid ? prev : { ...prev, [b.id]: paid }
                      )
                    }
                    onInvoice={(inv) =>
                      setCardInvoices((prev) =>
                        JSON.stringify(prev[b.id]) === JSON.stringify(inv) && b.id in prev
                          ? prev
                          : { ...prev, [b.id]: inv }
                      )
                    }
                  />
                  <MoreMenu label="จัดการนัดนี้" items={menu} />
                </div>

                {/* ปุ่มส่ง LINE / เอกสาร — โชว์บนการ์ดเลย ไม่ต้องกดเปิด */}
                <div className="mt-3 border-t border-petflow-line pt-2">
                  <CustomerSendButtons
                    bookingId={b.id}
                    lineUserId={b.lineUserId}
                    customerId={b.customerId}
                    service={b.service}
                    // ทั้งบ้านในวันนั้น (อาบน้ำคนละรอบเวลาก็รวม) — การ์ดยืนยันนัด/ขอข้อมูลส่งใบเดียวต่อบ้าน
                    groomBookingIds={householdIds(b, group)}
                    initialAutoOff={b.autoOff}
                    checkinTimeKnown={!!b.arrivalTime}
                    checkoutTimeKnown={!!b.pickupTime}
                    onDone={load}
                  />
                  <InvoiceActionButtons bookingId={b.id} onDone={load} missingBath={bathMissing} />
                </div>
              </li>
              );
            })
          )}
        </ul>
      </section>

      {zoomSignature && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-petflow-chocolate/60 p-6"
          onClick={() => setZoomSignature(null)}
        >
          <div
            className="max-h-[90dvh] max-w-md overflow-y-auto rounded-petflow bg-white p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="mb-2 flex items-center gap-1.5 text-xs font-bold text-brown-soft">
              <Icon name="edit" size={14} />
              ลายเซ็นยืนยันตัวตนของลูกค้า
            </p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={zoomSignature} alt="ลายเซ็นลูกค้าแบบเต็ม" className="w-full" />
            <button
              type="button"
              onClick={() => setZoomSignature(null)}
              className="mt-3 min-h-[44px] w-full rounded-full bg-paper text-sm font-bold text-brown"
            >
              ปิด
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** ชุดห้องที่ใกล้ว่างที่สุดของนัดเกินห้อง — คิดครั้งเดียวต่อชุดนัด (ทุกคืน × ทุกชุดห้อง หนักพอสมควร) */
const nearestCache = new WeakMap<object, Map<string, NearestUnitSet | null>>();
function overflowNearest(
  rooms: Parameters<typeof nearestUnitSet>[0],
  bookings: CalendarDay[],
  household: CalendarDay[],
  key: string
): NearestUnitSet | null {
  let m = nearestCache.get(bookings);
  if (!m) nearestCache.set(bookings, (m = new Map()));
  const k =
    key +
    "|" +
    rooms
      .map((r) => `${r.id}:${r.count}:${(r.closures || []).length}:${(r.composedOf || []).map((c) => `${c.typeId}*${c.units}${c.strict ? "!" : ""}`).join("+")}`)
      .join(",");
  if (m.has(k)) return m.get(k)!;
  let r: NearestUnitSet | null = null;
  try {
    r = nearestUnitSet(rooms, bookings, household);
  } catch {
    r = null; // คำนวณพลาด = ไม่โชว์บรรทัดนี้ ห้ามทำผังพัง
  }
  m.set(k, r);
  return r;
}

/** การ์ดนัดที่จองเกินห้อง — โผล่ในผังห้องสีแดง ไม่หายไปไหน แตะเพื่อเปิดแก้ไข */
function OverflowCard({
  o,
  onOpen,
}: {
  o: { cats: CalendarDay[]; roomName: string; nearest?: NearestUnitSet | null };
  onOpen: () => void;
}) {
  const host = o.cats[0];
  const n = o.nearest;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="min-h-[62px] rounded-xl bg-red-50 px-2 py-1.5 text-left ring-1 ring-red-300 transition hover:bg-red-100"
    >
      <p className="flex items-center gap-1 text-[9px] font-extrabold text-red-600">
        <Icon name="alert" size={10} />
        เกินห้อง{o.cats.length > 1 && ` · ${o.cats.length} ตัว`}
      </p>
      <p className="truncate text-[9px] font-bold text-latte-deep">{o.roomName}</p>
      <p className="truncate text-[11px] font-extrabold text-petflow-chocolate">
        {o.cats.map((x) => x.catName).join(", ")}
      </p>
      <p className="truncate text-[9px] text-brown-soft">{host.customerName}</p>
      <p className="truncate text-[9px] text-brown-faint">
        {host.checkin || "-"} → {host.checkout || "-"}
      </p>
      {n && (
        <p className="mt-0.5 text-[9px] font-bold leading-snug text-red-700">
          ใกล้สุด {n.label}
          {n.blockers.length > 0
            ? ` · ติด ${n.blockers
                .map((b) => `${b.unitLabel} (${b.names.join(", ")}) คืน ${shortNightRange(b.nights)}`)
                .join(" · ")}`
            : " · ว่างทุกคืน ลองเลือกห้องนี้ในหน้าแก้ไข"}
        </p>
      )}
      <p className="mt-0.5 truncate text-[9px] font-bold text-red-600">แตะเพื่อย้ายห้อง/เลื่อนวัน</p>
    </button>
  );
}
