"use client";

import { useEffect, useMemo, useState } from "react";
import type { Booking } from "@/lib/business";
import { relevantAutoMessageTopics } from "@/lib/auto-messages";
import { savedPopup, toast } from "@/components/Toast";
import { Icon } from "@/components/Icon";
import { GroomClashNote, confirmClashes, useGroomClashes } from "@/components/GroomClashNote";
import { Segmented } from "@/components/ui";
import { TransportPicker } from "@/components/TransportPicker";
import { hasTransport, type BookingTransport } from "@/lib/transport";
import { configForBranch } from "@/lib/branches";
import { homeServiceOn } from "@/lib/home-service";
import { isUnknownCat, pickableCatNames } from "@/lib/unknown-cat";
import { GROOM_PROGRAMS, type GroomProgram } from "@/lib/grooming-prices";
import { freeUnitsForRange, turnoverUnitsForRange, turnoverLabel, roomCapacity, compositionOf, type BoardBooking, type RoomClosure } from "@/lib/room-board";
import { DEPOSIT_STATUS_LABEL, type DepositStatus } from "@/lib/booking-deposit";
import { useConfig, usePetWords } from "@/components/ConfigProvider";
import { RoomMovesEditor } from "@/components/RoomMovesEditor";
import type { RoomSegment } from "@/lib/room-segments";
import { cardOn } from "@/lib/features";
import { branchesForUser, isMultiBranch, mainBranchId } from "@/lib/branches";

export type EditableBooking = Booking & {
  lineUserId?: string;
  customerId?: string;
  room?: string;
  checkin?: string;
  notes?: string;
  /** หัวข้อข้อความอัตโนมัติที่นัดนี้ปิดไว้ */
  autoOff?: string[];
  /** โปรแกรมอาบน้ำที่เลือกไว้ (id ของ GROOM_PROGRAMS) */
  groomProgram?: string;
  /** ห้องจริงที่ปักหมุดไว้ (เลข 1..จำนวนห้องของ room ประเภทนี้) */
  roomUnit?: number;
  /** ลูกค้ากดยอมรับข้อตกลงก่อนเข้าพักเมื่อไหร่ */
  consentAcceptedAt?: string;
  /** โน้ตดูแลเพิ่มเติมที่ลูกค้าพิมพ์มาตอนเซ็นยอมรับ */
  careNote?: string;
  /** ลายเซ็นที่เซ็นไว้ (URL รูป) */
  consentSignature?: string;
  /** ภาพสมุดวัคซีนที่แนบตอนยอมรับข้อตกลง */
  vaccinePhotoUrl?: string;
  /** ลูกค้าติ๊กยืนยันว่าหยดยาเห็บหมัดมาแล้ว — หลักฐานถ้าพบเห็บหมัดตอนเข้าพัก */
  fleaTickTreated?: boolean;
  /** เวลาที่เจ้าของแจ้งว่าจะมาส่งน้อง */
  arrivalTime?: string;
  /** เวลาที่เจ้าของแจ้งว่าจะมารับน้อง */
  pickupTime?: string;
  /** บริการรับ-ส่ง (ดู transport.ts) */
  transport?: BookingTransport;
  /** มัดจำตอนลูกค้าจองเอง — ยอดของทั้งกลุ่ม (ดู booking-deposit.ts) */
  depositAmount?: number;
  depositSlipUrl?: string;
  depositStatus?: DepositStatus;
  /** ย้ายห้องกลางทาง (ดู room-segments.ts) */
  roomSegments?: RoomSegment[];
  /** สาขาของนัด (ร้านหลายสาขา) */
  branchId?: string;
};

const DEPOSIT_BADGE: Record<DepositStatus, string> = {
  none: "bg-red-50 text-red-600",
  pending_review: "bg-honey/25 text-wait",
  paid: "bg-sage/20 text-ok",
};

/** มัดจำของนัดนี้ — ยอด สถานะ สลิป และปุ่มกดรับมัดจำ (อัปเดตทั้งกลุ่มที่จองด้วยกัน) */
function DepositPanel({
  booking,
  siblingIds,
  onChanged,
}: {
  booking: EditableBooking;
  siblingIds: string[];
  onChanged: () => void;
}) {
  const [status, setStatus] = useState<DepositStatus>(booking.depositStatus || "none");
  const [busy, setBusy] = useState(false);
  if (!booking.depositAmount) return null;
  const setTo = async (next: DepositStatus) => {
    setBusy(true);
    const res = await fetch("/api/bookings/deposit", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: [booking.id, ...siblingIds], status: next }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      alert("บันทึกสถานะมัดจำไม่สำเร็จ — ลองกด “อัปเดตฐานข้อมูล” ในหน้าตั้งค่าก่อน");
      return;
    }
    setStatus(next);
    toast(next === "paid" ? "บันทึกว่าได้รับมัดจำแล้ว ✔️" : "ย้อนสถานะมัดจำแล้ว", "success");
    onChanged();
  };
  return (
    <div className="mb-4 rounded-petflow-sm border border-petflow-line bg-paper/50 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-extrabold text-petflow-chocolate">
          💰 มัดจำ {booking.depositAmount.toLocaleString()} บาท
          {siblingIds.length > 0 && (
            <span className="font-normal text-brown-faint"> (ทั้งบ้าน {siblingIds.length + 1} ตัว)</span>
          )}
        </p>
        <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${DEPOSIT_BADGE[status]}`}>
          {DEPOSIT_STATUS_LABEL[status]}
        </span>
      </div>
      {booking.depositSlipUrl ? (
        <a
          href={booking.depositSlipUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-2 flex items-center gap-2.5 text-xs font-bold text-latte-deep"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={booking.depositSlipUrl}
            alt="สลิปมัดจำ"
            className="h-16 w-16 shrink-0 rounded-lg border border-petflow-line object-cover"
          />
          ดูสลิปเต็ม
        </a>
      ) : (
        <p className="mt-1 text-[11px] text-brown-faint">ลูกค้ายังไม่ได้แนบสลิป (เลือกโอนทีหลัง)</p>
      )}
      <div className="mt-2.5 flex flex-wrap gap-2">
        {status !== "paid" ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => setTo("paid")}
            className="flex min-h-[40px] items-center gap-1.5 rounded-full bg-ok px-4 text-xs font-extrabold text-white disabled:opacity-50"
          >
            <Icon name="check" size={14} strokeWidth={2.4} />
            {busy ? "กำลังบันทึก…" : "ได้รับมัดจำแล้ว"}
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => setTo(booking.depositSlipUrl ? "pending_review" : "none")}
            className="min-h-[40px] rounded-full bg-card px-4 text-xs font-bold text-brown-soft ring-1 ring-petflow-line disabled:opacity-50"
          >
            ย้อนเป็น “ยังไม่ได้รับ”
          </button>
        )}
      </div>
    </div>
  );
}

function EditField({
  label,
  name,
  type = "text",
  defaultValue,
  required,
  textarea,
  onChange,
}: {
  label: string;
  name: string;
  type?: string;
  defaultValue?: string;
  required?: boolean;
  textarea?: boolean;
  onChange?: (v: string) => void;
}) {
  const cls =
    "mt-1 min-h-[44px] w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2.5 text-sm text-brown";
  return (
    <label className="block text-xs font-bold text-brown-soft">
      {label}
      {textarea ? (
        <textarea
          name={name}
          defaultValue={defaultValue}
          className={cls}
          rows={2}
          onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        />
      ) : (
        <input
          name={name}
          type={type}
          defaultValue={defaultValue}
          required={required}
          className={cls}
          onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        />
      )}
    </label>
  );
}

export function BookingEditModal({
  booking,
  siblings = [],
  rooms,
  groomSlots,
  groomPrograms = GROOM_PROGRAMS,
  roomBookings = [],
  allowExtraBath = false,
  customerId,
  customerCats,
  takenCatNames,
  onClose,
  onSaved,
}: {
  booking: EditableBooking;
  /** นัดอื่นในบ้านเดียวกัน นัดเดียวกัน (ไม่รวมตัวที่กำลังแก้) — มีแล้วหน้าต่างนี้แก้ทั้งบ้านทีเดียว */
  siblings?: { id: string; catName: string; notes?: string; groomProgram?: string }[];
  rooms: {
    id: string;
    name: string;
    size: string;
    price: number;
    count?: number;
    maxCats?: number;
    composedOf?: { typeId: string; units: number }[];
    closures?: RoomClosure[];
  }[];
  groomSlots: string[];
  groomPrograms?: GroomProgram[];
  /** นัดห้องพักทั้งหมดที่ยังไม่ยกเลิก — ไว้คำนวณว่าห้องไหนว่างจริงตอนเลือกเลขห้อง */
  roomBookings?: BoardBooking[];
  /** เพิ่มอาบน้ำอีกรอบได้แม้น้องมีนัดอาบในช่วงพักแล้ว (automation.bathSeparateBill) — ไม่ส่ง = ซ่อนเหมือนเดิม */
  allowExtraBath?: boolean;
  /** ลูกค้าเจ้าของนัด — ไว้ดึงรายชื่อแมวที่บันทึกไว้มาให้เลือก (ถ้าไม่ส่ง customerCats มา) */
  customerId?: string;
  /** ชื่อแมวที่ลูกค้าบันทึกไว้ — แตะเลือกแทนการพิมพ์ชื่อใหม่ */
  customerCats?: string[];
  /** ชื่อแมวที่อยู่ในนัดเดียวกันแล้ว (ค่าเริ่มต้น = siblings) — ไม่ให้เลือกซ้ำ */
  takenCatNames?: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { config: siteConfig } = useConfig();
  const pw = usePetWords();
  const [service, setService] = useState<"groom" | "room">(
    booking.service || (booking.roomType || booking.checkin ? "room" : "groom")
  );
  const [saving, setSaving] = useState(false);
  // ร้านหลายสาขา: ย้ายนัดอาบน้ำไปอีกสาขาได้ (ห้องพักย้ายโดยเลือกห้องของสาขานั้น)
  const multiBranch = isMultiBranch(siteConfig);
  const [branchSel, setBranchSel] = useState(booking.branchId || mainBranchId(siteConfig));
  // ส่งสาขาไปเฉพาะตอนกดเปลี่ยนเอง — นัดที่หน้าจอไม่ได้ส่งสาขามาให้ ห้ามถูกย้ายไปสาขาแรกเงียบ ๆ
  const [branchTouched, setBranchTouched] = useState(false);
  const [catName, setCatName] = useState(booking.catName);
  const [savedCats, setSavedCats] = useState<string[]>(customerCats || []);
  useEffect(() => {
    if (customerCats || !customerId) return;
    let alive = true;
    fetch(`/api/customers?id=${encodeURIComponent(customerId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const cats = d?.customer?.cats as { name?: string }[] | undefined;
        if (alive && cats) setSavedCats(cats.map((c) => String(c.name || "")).filter(Boolean));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [customerId, customerCats]);
  const catChoices = pickableCatNames(savedCats, takenCatNames ?? siblings.map((s) => s.catName));
  const placeholderCat = isUnknownCat(booking.catName);
  const [roomSel, setRoomSel] = useState(booking.room || booking.roomType || "");
  const [checkinSel, setCheckinSel] = useState(booking.checkin || booking.date || "");
  const [checkoutSel, setCheckoutSel] = useState(booking.checkout || "");
  // เวลามาส่ง/มารับ — ใช้เช็คว่าลงคิวต่อกับนัดอื่นในห้องเดียวกันวันเดียวกันได้ไหม
  const [arrivalSel, setArrivalSel] = useState(booking.arrivalTime || "");
  const [pickupSel, setPickupSel] = useState(booking.pickupTime || "");
  const [roomUnit, setRoomUnit] = useState<number | null>(booking.roomUnit ?? null);
  // ย้ายห้องกลางทาง — ส่งไปบันทึกเฉพาะตอนแก้จริง (ไม่งั้นเลื่อนวันแล้ววันย้ายเดิมจะทับที่ระบบขยับให้)
  const [roomMoves, setRoomMoves] = useState<RoomSegment[]>(booking.roomSegments || []);
  const [movesTouched, setMovesTouched] = useState(false);
  const firstOut = roomMoves.find((m) => m.from > checkinSel && (!checkoutSel || m.from < checkoutSel))?.from;
  /** นัดอื่นของร้าน ไม่รวมตัวนี้และน้องในบ้านเดียวกัน — ไว้คิดห้องว่างของช่วงย้ายห้อง */
  const otherStays = useMemo(() => {
    const own = new Set([booking.id, ...siblings.map((s) => s.id)]);
    return roomBookings.filter((b) => !own.has(b.id));
  }, [roomBookings, siblings, booking.id]);
  // เช็กคิวอาบน้ำชนเฉพาะตอนย้ายวัน/เวลา — นัดเดิมไม่ต้องเตือนซ้ำทุกครั้งที่แก้อย่างอื่น
  const [groomDate, setGroomDate] = useState(booking.date || "");
  const [groomTime, setGroomTime] = useState(booking.time || "12:30");
  const timeChanged = groomDate !== (booking.date || "") || groomTime !== (booking.time || "12:30");
  const clashes = useGroomClashes(service === "groom" && timeChanged ? groomDate : "", groomTime, [booking.id]);

  const boardRooms = useMemo(
    () =>
      rooms.map((r) => ({
        id: r.id,
        name: r.name,
        count: r.count || 0,
        maxCats: roomCapacity(r),
        composedOf: r.composedOf,
        closures: r.closures,
      })),
    [rooms]
  );
  const freeUnits = useMemo(() => {
    if (!roomSel || !checkinSel || compositionOf(roomSel, boardRooms)) return [];
    return freeUnitsForRange(
      boardRooms,
      roomBookings,
      roomSel,
      checkinSel,
      firstOut || checkoutSel || checkinSel,
      booking.id,
      { inTime: arrivalSel, outTime: firstOut ? undefined : pickupSel }
    );
  }, [boardRooms, roomBookings, roomSel, checkinSel, checkoutSel, firstOut, booking.id, arrivalSel, pickupSel]);
  // ห้องที่มีบ้านอื่นออกวันที่เข้า / เข้าวันที่ออก — เลือกได้ แต่ต้องรับต่อวันเดียวกัน
  const turn = useMemo(() => {
    if (!roomSel || !checkinSel || compositionOf(roomSel, boardRooms)) return new Map<number, string>();
    return turnoverUnitsForRange(boardRooms, roomBookings, roomSel, checkinSel, firstOut || checkoutSel || checkinSel, booking.id, {
      inTime: arrivalSel,
      outTime: firstOut ? undefined : pickupSel,
    });
  }, [boardRooms, roomBookings, roomSel, checkinSel, checkoutSel, firstOut, booking.id, arrivalSel, pickupSel]);

  // เปลี่ยนประเภทห้อง แล้วเลขที่เคยเลือกไว้ไม่มีในห้องแบบใหม่ → เคลียร์ทิ้ง
  // เลื่อนวันอย่างเดียวห้ามล้างเลขห้อง: ล้างแล้วนัดที่จองแยกห้องโดนผังจับไปรวมกับน้องในบ้าน
  // (ยกจาก Catcha #287) — เลขห้องเดิมชนกับนัดอื่นก็คงไว้ ให้ผังห้องเตือนให้เห็น
  const roomsLoaded = boardRooms.some((r) => r.id === roomSel);
  useEffect(() => {
    if (roomUnit == null || !roomsLoaded || freeUnits.includes(roomUnit)) return;
    if (roomSel !== (booking.room || booking.roomType || "")) setRoomUnit(null);
  }, [freeUnits, roomUnit, roomsLoaded, roomSel, booking.room, booking.roomType]);
  // ค่าเริ่มต้นติ๊กไว้เลย — ปกติเจ้าของเลื่อนนัด ก็อยากเลื่อนให้ครบทุกตัวในบ้านอยู่แล้ว
  const [applyToSiblings, setApplyToSiblings] = useState(true);
  const [groomProgram, setGroomProgram] = useState(booking.groomProgram || "");
  // แก้ทั้งบ้าน: วัน/เวลา/ห้อง/รับ-ส่ง ใช้ร่วมกัน · ชื่อ โปรแกรม โน้ต แยกรายตัว
  const household = siblings.length > 0;
  const [catPrograms, setCatPrograms] = useState<Record<string, string>>(() =>
    Object.fromEntries(siblings.map((x) => [x.id, x.groomProgram || ""]))
  );
  // ปิดข้อความอัตโนมัติเฉพาะนัดนี้ (คนละเรื่องกับปิดทั้งร้านในหน้าตั้งค่า)
  const [autoOff, setAutoOff] = useState<string[]>(booking.autoOff || []);
  const toggleAuto = (id: string) =>
    setAutoOff((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  // รับ/ส่งเอง แยกกัน — บางคนให้ร้านรับอย่างเดียว หรือส่งอย่างเดียวก็ได้
  // รับ = ร้านไปรับน้องจากบ้าน ไม่ต้องถามเวลาเช็คอิน, ส่ง = ร้านไปส่งน้องกลับบ้าน ไม่ต้องถามเวลาเช็คเอาท์
  // นัดเก่าที่ติ๊ก "ร้านไปรับ/ส่ง" ไว้ก่อนมีช่องรับ-ส่ง เก็บเป็นการปิดข้อความถามเวลา — อ่านมาเป็นค่าเริ่มต้น
  const [transport, setTransport] = useState<BookingTransport>(
    booking.transport || {
      pickup: booking.service === "room" && (booking.autoOff || []).includes("checkin"),
      dropoff: booking.service === "room" && (booking.autoOff || []).includes("checkout"),
    }
  );
  const changeTransport = (t: BookingTransport) => {
    // ฝากพัก: ร้านไปรับ = ไม่ต้องถามเวลาเช็คอิน, ร้านไปส่ง = ไม่ต้องถามเวลาเช็คเอาท์
    if (service === "room") {
      const sync = (prev: string[], topic: string, on: boolean) =>
        on ? Array.from(new Set([...prev, topic])) : prev.filter((x) => x !== topic);
      if (!!t.pickup !== !!transport.pickup) setAutoOff((p) => sync(p, "checkin", !!t.pickup));
      if (!!t.dropoff !== !!transport.dropoff) setAutoOff((p) => sync(p, "checkout", !!t.dropoff));
    }
    setTransport(t);
  };
  const transportPayload = hasTransport(transport) ? transport : null;

  // เพิ่มอาบน้ำทีหลัง (ห้องพักที่จองไว้แล้ว) — สร้างนัดอาบน้ำในช่วงพัก = รวมเป็นนัดเดียว บิลเดียวกับการเข้าพัก
  // นัดอาบน้ำที่กดเปลี่ยนกลับเป็นห้องพัก ก็ให้กล่องอาบน้ำขึ้นเลย ไม่ต้องบันทึกสองรอบ
  const isStay = service === "room";
  const stayCats = useMemo(
    () => [booking.catName, ...siblings.map((s) => s.catName)].filter((n, i, a) => n && a.indexOf(n) === i),
    [booking.catName, siblings]
  );
  /** นัดอาบน้ำที่มีอยู่แล้วในช่วงพัก (ตัวไหนมีแล้ว ไม่ต้องสร้างซ้ำ) */
  const bathsInStay = useMemo(() => {
    const who = booking.customerId || customerId || booking.customerName;
    // ช่วงพักเดิม + ช่วงที่กำลังเลือก — เลื่อนวันพักแล้วอาบน้ำเดิมยังโผล่ให้แก้วันตามได้
    const origIn = (booking.checkin || booking.date || "").slice(0, 10);
    const origOut = (booking.checkout || booking.checkin || booking.date || "").slice(0, 10);
    const selIn = (checkinSel || "").slice(0, 10);
    const selOut = (checkoutSel || checkinSel || "").slice(0, 10);
    const from = [origIn, selIn].filter(Boolean).sort()[0] || "";
    const to = [origOut, selOut].filter(Boolean).sort().pop() || "";
    return (roomBookings as (BoardBooking & { date?: string; time?: string })[]).filter((b) => {
      const d = (b.date || "").slice(0, 10);
      return (
        b.service === "groom" &&
        b.id !== booking.id &&
        b.status !== "cancelled" &&
        (b.customerId || b.customerName) === who &&
        stayCats.includes(b.catName) &&
        !!d && d >= from && d <= to
      );
    });
  }, [roomBookings, booking.id, booking.customerId, booking.customerName, customerId, booking.checkin, booking.checkout, booking.date, checkinSel, checkoutSel, stayCats]);
  /** แก้วัน/เวลาอาบน้ำที่จองไว้แล้วในช่วงพัก (id → ค่าใหม่) · ยังไม่แตะ = วันเดิม */
  const [bathEdits, setBathEdits] = useState<Record<string, { date: string; time: string }>>({});
  const bathValue = (b: { id: string; date?: string; time?: string }) => {
    const e = bathEdits[b.id];
    if (e) return e;
    // petflow: ไม่เลื่อนวันอาบน้ำตามเองอัตโนมัติ — เปลี่ยนเฉพาะตอนพนักงานแก้ในช่องนี้
    const date = (b.date || "").slice(0, 10);
    return { date, time: b.time || "" };
  };
  const editBath = (b: { id: string; date?: string; time?: string }, patch: Partial<{ date: string; time: string }>) =>
    setBathEdits((p) => ({ ...p, [b.id]: { ...bathValue(b), ...patch } }));
  const bathChanges = bathsInStay
    .map((b) => ({ b, v: bathValue(b) }))
    .filter(({ b, v }) => v.date && (v.date !== (b.date || "").slice(0, 10) || v.time !== (b.time || "")));
  const catsNeedBath = stayCats.filter((n) => !bathsInStay.some((b) => b.catName === n));
  const [addBath, setAddBath] = useState(false);
  const [bathCats, setBathCats] = useState<string[]>([]);
  // ร้านที่เปิดออกบิลอาบน้ำแยก: เพิ่มอาบน้ำอีกรอบได้แม้ทุกตัวมีอาบแล้ว (เลือกทุกตัวไว้ให้ กดเอาออกได้)
  const bathPick = allowExtraBath ? stayCats : catsNeedBath;
  useEffect(
    () => setBathCats(catsNeedBath.length || !allowExtraBath ? catsNeedBath : stayCats),
    [catsNeedBath.join("|"), stayCats.join("|"), allowExtraBath] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [bathDate, setBathDate] = useState(booking.checkout || "");
  const [bathDateTouched, setBathDateTouched] = useState(false);
  // วันอาบตั้งต้น = วันออก (อาบก่อนกลับบ้าน) — เลื่อนวันออกแล้วตามไปด้วยจนกว่าจะแก้เอง
  useEffect(() => {
    if (!bathDateTouched) setBathDate(checkoutSel || checkinSel);
  }, [checkoutSel, checkinSel, bathDateTouched]);
  const [bathTime, setBathTime] = useState("12:30");
  const [bathProgram, setBathProgram] = useState("");
  const withBath = isStay && addBath && bathCats.length > 0;
  const bathClashes = useGroomClashes(withBath ? bathDate : "", bathTime);

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    if (service === "groom" && !confirmClashes(clashes)) return;
    if (withBath) {
      if (!bathDate || !bathTime) {
        alert("ใส่วันและเวลาอาบน้ำด้วยนะ (หรือปิด “เพิ่มอาบน้ำ”)");
        return;
      }
      const inStay = bathDate >= checkinSel && bathDate <= (checkoutSel || checkinSel);
      if (!inStay && !confirm("วันอาบน้ำอยู่นอกช่วงเข้าพัก — จะกลายเป็นนัดอาบน้ำแยก ไม่รวมบิลเดียวกับห้องพัก บันทึกต่อไหม?")) return;
      if (!confirmClashes(bathClashes)) return;
    }
    if (isStay && bathChanges.length) {
      const outside = bathChanges.some(
        ({ v }) => v.date < checkinSel.slice(0, 10) || v.date > (checkoutSel || checkinSel).slice(0, 10)
      );
      if (outside && !confirm("วันอาบน้ำอยู่นอกช่วงเข้าพัก — จะกลายเป็นนัดอาบน้ำแยก ไม่รวมบิลเดียวกับห้องพัก บันทึกต่อไหม?")) return;
    }
    setSaving(true);
    const payload =
      service === "groom"
        ? {
            action: "update",
            customerName: String(fd.get("customer") || ""),
            catName: String(fd.get("cat") || ""),
            service: "groom" as const,
            date: String(fd.get("date") || ""),
            time: String(fd.get("time") || "") || undefined,
            notes: String(fd.get("notes") || "") || undefined,
            groomProgram: groomProgram || undefined,
            arrivalTime: String(fd.get("arrivalTime") || "") || undefined,
            transport: transportPayload,
            autoOff,
            ...(multiBranch && branchTouched && branchSel ? { branchId: branchSel } : {}),
          }
        : {
            action: "update",
            customerName: String(fd.get("customer") || ""),
            catName: String(fd.get("cat") || ""),
            service: "room" as const,
            room: String(fd.get("room") || "") || undefined,
            // ส่ง 0 เสมอเวลาไม่ได้ปักหมุด (ไม่ใช่ปล่อยว่าง) กันเคสอยากถอนหมุดที่เคยตั้งไว้ไม่ได้ผล
            roomUnit: fd.get("roomUnit") ? Number(fd.get("roomUnit")) || 0 : 0,
            checkin: String(fd.get("checkin") || ""),
            checkout: String(fd.get("checkout") || ""),
            date: String(fd.get("checkin") || ""),
            notes: String(fd.get("notes") || "") || undefined,
            arrivalTime: String(fd.get("arrivalTime") || "") || undefined,
            pickupTime: String(fd.get("pickupTime") || "") || undefined,
            transport: transportPayload,
            autoOff,
          };

    // 1) เลื่อนวัน/ต่อคืนก่อน — ทำฝั่งเซิร์ฟเวอร์ทีเดียวทั้งบ้าน และปรับบิลให้ตรงจำนวนคืน
    //    (ต้องทำก่อนแก้ข้อมูลอื่น เพราะเซิร์ฟเวอร์หาน้องตัวอื่นในบ้านจากวันที่เดิม)
    const datePatch =
      service === "groom"
        ? { date: String(fd.get("date") || ""), time: String(fd.get("time") || "") }
        : {
            checkin: String(fd.get("checkin") || ""),
            checkout: String(fd.get("checkout") || ""),
            date: String(fd.get("checkin") || ""),
          };
    const moved = await fetch("/api/bookings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: booking.id,
        action: "reschedule",
        applyToGroup: applyToSiblings,
        ...datePatch,
      }),
    });
    const movedData = await moved.json().catch(() => ({}));
    if (!moved.ok) {
      setSaving(false);
      alert(
        movedData.error === "checkout_before_checkin"
          ? "วันออกต้องหลังวันเข้าพักนะ"
          : "เลื่อนวันไม่สำเร็จ"
      );
      return;
    }

    // 2) ข้อมูลอื่นของตัวนี้ (ชื่อ ห้อง โน้ต เวลา ฯลฯ)
    const res = await fetch("/api/bookings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: booking.id, ...payload }),
    });

    if (!res.ok) {
      setSaving(false);
      alert("บันทึกไม่สำเร็จ");
      return;
    }

    // 3) น้องตัวอื่นในบ้าน — ค่าที่ใช้ร่วมกัน + ชื่อ/โปรแกรม/โน้ตของแต่ละตัว
    //    (วันเวลาเลื่อนไปแล้วในข้อ 1 จึงไม่ส่งซ้ำ — โหมดคิวแยกเวลารายตัวจะได้ไม่ถูกทับ)
    if (household) {
      const shared = {
        action: "update",
        customerName: payload.customerName,
        service: payload.service,
        arrivalTime: payload.arrivalTime ?? "",
        transport: transportPayload,
        autoOff,
        silent: true,
        ...(service === "groom" && multiBranch && branchTouched && branchSel ? { branchId: branchSel } : {}),
        ...(service === "room"
          ? {
              room: "room" in payload ? payload.room ?? "" : "",
              roomUnit: "roomUnit" in payload ? payload.roomUnit : 0,
              pickupTime: "pickupTime" in payload ? payload.pickupTime ?? "" : "",
            }
          : {}),
      };
      const results = await Promise.all(
        siblings.map((x) =>
          fetch("/api/bookings", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              id: x.id,
              ...shared,
              catName: String(fd.get(`cat_${x.id}`) || x.catName),
              notes: String(fd.get(`notes_${x.id}`) || ""),
              ...(service === "groom" ? { groomProgram: catPrograms[x.id] || "" } : {}),
            }),
          })
        )
      );
      if (results.some((r) => !r.ok)) {
        setSaving(false);
        alert("บันทึกบางตัวไม่สำเร็จ ลองอีกครั้งนะ");
        onSaved();
        return;
      }
    }

    // 4) ย้ายห้องกลางทาง — ทั้งบ้านอยู่ห้องเดียวกัน (ห้องตั้งร่วมกันในข้อ 3) จึงย้ายไปด้วยกัน
    if (service === "room" && movesTouched) {
      for (const id of [booking.id, ...(household ? siblings.map((x) => x.id) : [])]) {
        await fetch("/api/bookings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, action: "update", roomSegments: roomMoves, silent: true }),
        });
      }
    }

    // 3.5) แก้วัน/เวลาอาบน้ำที่จองไว้แล้ว — เลื่อนทีละนัด (นัดอาบน้ำยังอยู่ในช่วงพัก = นัดเดียว บิลเดียวเหมือนเดิม)
    let bathMoved = 0;
    if (isStay) {
      for (const { b, v } of bathChanges) {
        const r = await fetch("/api/bookings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: b.id, action: "reschedule", applyToGroup: false, date: v.date, time: v.time }),
        });
        if (r.ok) bathMoved += 1;
      }
    }

    // 4) เพิ่มอาบน้ำทีหลัง — นัดอาบน้ำในช่วงพัก ระบบนับเป็นนัดเดียว บิลเดียวกับการเข้าพัก
    let bathAdded = 0;
    if (withBath) {
      for (const cat of bathCats) {
        const r = await fetch("/api/bookings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            customerId: booking.customerId || customerId || undefined,
            customerName: String(fd.get("customer") || booking.customerName),
            lineUserId: booking.lineUserId || undefined,
            service: "groom",
            date: bathDate,
            time: bathTime,
            groomProgram: bathProgram || undefined,
            // สาขาเดียวกับการเข้าพัก
            ...(multiBranch ? { branchId: branchSel || booking.branchId } : {}),
            // ตัวที่กำลังแก้อาจเพิ่งเปลี่ยนชื่อในฟอร์มนี้ — ใช้ชื่อใหม่
            catName: cat === booking.catName ? String(fd.get("cat") || cat) : cat,
          }),
        });
        if (r.ok) bathAdded += 1;
      }
    }

    const count = Number(movedData.movedCount) || 1;
    const inv = movedData.invoice as
      | { kind: "none" }
      | { kind: "updated" | "created_extra"; nights: number; total: number }
      | { kind: "warn"; message: string }
      | undefined;
    // ปุ่มบันทึกอยู่ท้ายฟอร์มยาว — แจ้งผลเป็นป๊อปอัปกลางจอ รวมรายละเอียดไว้ในใบเดียว
    const lines: string[] = [];
    if (count > 1) lines.push(`เลื่อนให้ทั้งบ้านแล้ว (${count} ตัว)`);
    if (inv?.kind === "updated") {
      lines.push(`แก้บิลเดิมเป็น ${inv.nights} คืน · ${inv.total.toLocaleString()} บาท`);
    } else if (inv?.kind === "created_extra") {
      lines.push(`บิลเดิมปิดไปแล้ว — ออกบิลพักต่อ ${inv.nights} คืน · ${inv.total.toLocaleString()} บาท ไว้ในหน้าบิล`);
    }
    if (bathChanges.length) {
      lines.push(
        bathMoved === bathChanges.length
          ? `แก้วัน/เวลาอาบน้ำแล้ว ${bathMoved} ตัว`
          : `แก้วันอาบน้ำได้ ${bathMoved}/${bathChanges.length} ตัว — ลองอีกครั้ง`
      );
    }
    if (withBath) {
      lines.push(
        bathAdded === bathCats.length
          ? `เพิ่มอาบน้ำ ${bathAdded} ตัว · ${bathDate} ${bathTime}`
          : `เพิ่มอาบน้ำได้ ${bathAdded}/${bathCats.length} ตัว — ลองเพิ่มตัวที่เหลืออีกครั้ง`
      );
      if (bathAdded > 0) lines.push("ถ้าออกบิลห้องพักไปแล้ว อย่าลืมเพิ่มค่าอาบน้ำในบิลนั้น");
    }
    if (inv?.kind === "warn") {
      alert(`⚠️ ${inv.message}`);
    } else {
      savedPopup("บันทึกการแก้ไขแล้ว", lines);
    }

    setSaving(false);
    onSaved();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-petflow-chocolate/40 backdrop-blur-[2px] sm:items-center sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="booking-edit-title"
        className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-card px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-petflow sm:rounded-petflow sm:p-5"
      >
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-petflow-line sm:hidden" />
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">Edit booking</p>
            <h2 id="booking-edit-title" className="truncate text-lg font-extrabold text-petflow-chocolate">
              {household
                ? `แก้ไขนัดทั้งบ้าน · ${[booking.catName, ...siblings.map((x) => x.catName)].join(", ")}`
                : `แก้ไขนัด · ${booking.catName}`}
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
        <DepositPanel booking={booking} siblingIds={siblings.map((s) => s.id)} onChanged={onSaved} />
        <Segmented
          value={service}
          onChange={(v) => {
            // นัดห้องพักที่จองไว้แล้ว กด "อาบน้ำ" = เปลี่ยนทั้งนัดเป็นนัดอาบน้ำ (ห้องหาย การ์ดขึ้นเป็นอาบน้ำ)
            // คนมักกดเพราะอยากแก้วันอาบน้ำก่อนกลับ → ถามก่อน และบอกให้ไปแก้ที่กล่องอาบน้ำในห้องพักแทน
            if (
              v === "groom" &&
              booking.service === "room" &&
              !confirm(
                "กด \"อาบน้ำ\" = เปลี่ยนนัดห้องพักนี้ทั้งนัดให้เป็นนัดอาบน้ำ (ไม่มีห้องพักแล้ว)\n\nถ้าแค่อยากแก้วัน/เวลาอาบน้ำก่อนกลับ ให้กด \"ยกเลิก\" แล้วแก้ที่กล่องอาบน้ำในหน้านี้แทน\n\nจะเปลี่ยนเป็นนัดอาบน้ำจริงไหม?"
              )
            )
              return;
            setService(v);
          }}
          className="mb-4"
          options={[
            { id: "groom", label: "อาบน้ำ", icon: "bath" },
            { id: "room", label: "ห้องพัก", icon: "bed" },
          ]}
        />
        <form onSubmit={submit} className="space-y-3">
          <EditField label="ชื่อลูกค้า" name="customer" defaultValue={booking.customerName} required />
          {!household && (
          <div>
              <label className="block text-xs font-bold text-brown-soft">
                ชื่อน้อง{pw.th}
                <input
                  name="cat"
                  value={catName}
                  required
                  onChange={(e) => setCatName(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2.5 text-sm text-brown"
                />
              </label>
              {catChoices.length > 0 && (
                <div
                  className={`mt-2 rounded-petflow-sm p-2.5 ${
                    placeholderCat ? "border border-latte-deep/40 bg-latte/15" : "bg-paper/60"
                  }`}
                >
                  <p className="mb-2 text-[11px] font-bold text-brown-soft">
                    {placeholderCat ? `ลูกค้าบันทึกน้องไว้แล้ว · แตะเลือกตัวที่ใช่` : `น้อง${pw.th}ของลูกค้า · แตะเพื่อเลือก`}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {catChoices.map((n) => {
                      const on = catName.trim() === n.trim();
                      return (
                        <button
                          key={n}
                          type="button"
                          aria-pressed={on}
                          onClick={() => setCatName(on ? booking.catName : n)}
                          className={`inline-flex min-h-[36px] items-center gap-1 rounded-full border px-3 text-xs font-bold transition ${
                            on
                              ? "border-petflow-chocolate bg-petflow-chocolate text-white"
                              : "border-petflow-line bg-card text-brown"
                          }`}
                        >
                          {on && <Icon name="check" size={14} />}
                          {n}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
          {service === "groom" ? (
            <>
              {multiBranch && (
                <label className="block text-xs font-bold text-brown-soft">
                  สาขา
                  <select
                    value={branchSel}
                    onChange={(e) => {
                      setBranchSel(e.target.value);
                      setBranchTouched(true);
                    }}
                    className="mt-1 min-h-[44px] w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2.5 text-sm text-brown"
                  >
                    {/* พนักงานที่ถูกจำกัดสาขาเห็นเฉพาะสาขาของตัวเอง + สาขาเดิมของนัด */}
                    {(siteConfig?.branches || [])
                      .filter((x) => x.id === branchSel || branchesForUser(siteConfig).some((y) => y.id === x.id))
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                  </select>
                  {branchTouched && branchSel !== (booking.branchId || mainBranchId(siteConfig)) && (
                    <span className="mt-1 block text-[11px] font-bold text-wait">
                      ย้ายนัดนี้ไปอีกสาขา ตรวจรอบเวลาและราคาของสาขาใหม่ด้วยนะคะ
                    </span>
                  )}
                </label>
              )}
              <EditField label="วันที่นัด" name="date" type="date" defaultValue={booking.date} required onChange={setGroomDate} />
              <label className="block text-xs font-bold text-brown-soft">
                รอบเวลา
                <input
                  name="time"
                  type="time"
                  list="edit-groom-slots"
                  defaultValue={booking.time || "12:30"}
                  onChange={(e) => setGroomTime(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2.5 text-sm text-brown"
                />
                <datalist id="edit-groom-slots">
                  {groomSlots.map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
                <GroomClashNote clashes={clashes} />
              </label>
              {!household && (
              <label className="block text-xs font-bold text-brown-soft">
                โปรแกรมอาบน้ำ (ไม่บังคับ)
                <select
                  value={groomProgram}
                  onChange={(e) => setGroomProgram(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2.5 text-sm text-brown"
                >
                  <option value="">ยังไม่เลือก — ถามหน้างาน</option>
                  {groomPrograms.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              )}
              <EditField
                label="เวลาที่ลูกค้าแจ้งจะมาส่งน้อง (ถ้ามี)"
                name="arrivalTime"
                type="time"
                defaultValue={booking.arrivalTime || ""}
              />
            </>
          ) : (
            <>
              <label className="block text-xs font-bold text-brown-soft">
                ห้อง
                <select
                  name="room"
                  defaultValue={booking.room || booking.roomType || ""}
                  onChange={(e) => setRoomSel(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2.5 text-sm text-brown"
                >
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.size})
                    </option>
                  ))}
                </select>
              </label>
              {roomSel && !compositionOf(roomSel, boardRooms) && (
                <div className="rounded-petflow-sm border border-petflow-line bg-paper/50 p-3">
                  <input type="hidden" name="roomUnit" value={roomUnit ?? ""} />
                  <p className="flex items-center gap-1.5 text-xs font-bold text-brown-soft">
                    <Icon name="grid" size={14} />
                    เลือกห้องจริง (ไม่บังคับ)
                  </p>
                  <p className="mb-2 text-[10px] text-brown-faint">
                    ไม่เลือก = ให้ระบบจัดห้องให้อัตโนมัติ
                  </p>
                  {freeUnits.length === 0 ? (
                    <p className="text-[10px] text-brown-faint">ไม่มีห้องว่างให้เลือกช่วงนี้</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {freeUnits.map((u) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() => setRoomUnit(roomUnit === u ? null : u)}
                          aria-pressed={roomUnit === u}
                          className={`flex min-h-[40px] items-center gap-1 rounded-full px-3.5 text-xs font-bold transition ${
                            roomUnit === u
                              ? "bg-petflow-chocolate text-card"
                              : "bg-card text-brown-soft ring-1 ring-petflow-line hover:bg-honey/20"
                          }`}
                        >
                          {roomUnit === u && <Icon name="check" size={14} strokeWidth={2.4} />}
                          ห้อง {u}
                          {turnoverLabel(turn, u) && <span className="font-normal text-wait"> · {turnoverLabel(turn, u)}</span>}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <EditField
                label="เช็คอิน"
                name="checkin"
                type="date"
                defaultValue={booking.checkin || booking.date}
                onChange={setCheckinSel}
                required
              />
              <EditField
                label="เช็คเอาท์"
                name="checkout"
                type="date"
                defaultValue={booking.checkout || ""}
                onChange={setCheckoutSel}
                required
              />
              {roomSel && (
                <RoomMovesEditor
                  rooms={rooms}
                  boardRooms={boardRooms}
                  existing={otherStays}
                  checkin={checkinSel}
                  checkout={checkoutSel}
                  firstRoom={roomSel}
                  firstUnit={roomUnit}
                  moves={roomMoves}
                  onChange={(m) => {
                    setRoomMoves(m);
                    setMovesTouched(true);
                  }}
                />
              )}
              {isStay && (
                <div className="rounded-petflow-sm border border-petflow-line bg-paper/50 p-3">
                  <datalist id="edit-bath-slots">
                    {groomSlots.map((t) => (
                      <option key={t} value={t} />
                    ))}
                  </datalist>
                  {bathsInStay.length > 0 && (
                    <div className="mb-3 space-y-2">
                      <p className="flex items-center gap-1.5 text-[11px] font-bold text-brown-soft">
                        <Icon name="bath" size={14} />
                        อาบน้ำที่จองไว้ · แก้วัน/เวลาได้เลย
                      </p>
                      {bathsInStay.map((b) => {
                        const v = bathValue(b);
                        const changed = v.date !== (b.date || "").slice(0, 10) || v.time !== (b.time || "");
                        return (
                          <div key={b.id} className="rounded-petflow-sm bg-card p-2.5 ring-1 ring-petflow-line">
                            <p className="mb-1.5 flex items-center justify-between gap-2 text-xs font-extrabold text-petflow-chocolate">
                              <span className="truncate">{b.catName}</span>
                              {changed && <span className="shrink-0 text-[11px] font-bold text-latte-deep">เดิม {(b.date || "").slice(0, 10)}{b.time ? ` ${b.time}` : ""}</span>}
                            </p>
                            <div className="grid grid-cols-[1fr_auto] gap-2">
                              <input
                                type="date"
                                aria-label={`วันอาบน้ำ ${b.catName}`}
                                value={v.date}
                                onChange={(e) => editBath(b, { date: e.target.value })}
                                className="min-h-[44px] w-full min-w-0 rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2 text-sm text-brown"
                              />
                              <input
                                type="time"
                                list="edit-bath-slots"
                                aria-label={`เวลาอาบน้ำ ${b.catName}`}
                                value={v.time}
                                onChange={(e) => editBath(b, { time: e.target.value })}
                                className="min-h-[44px] w-28 rounded-petflow-sm border border-petflow-line bg-paper px-2 py-2 text-sm text-brown"
                              />
                            </div>
                            {checkinSel && checkoutSel && (
                              <div className="mt-1.5 flex gap-2">
                                {[
                                  { d: checkinSel.slice(0, 10), label: "วันเข้า" },
                                  { d: checkoutSel.slice(0, 10), label: "วันออก" },
                                ].map((o) => (
                                  <button
                                    key={o.label}
                                    type="button"
                                    onClick={() => editBath(b, { date: o.d })}
                                    className={`min-h-[32px] rounded-full px-3 text-[11px] font-bold ${
                                      v.date === o.d ? "bg-petflow-chocolate text-card" : "bg-paper text-brown-soft ring-1 ring-petflow-line"
                                    }`}
                                  >
                                    {o.label}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {bathPick.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setAddBath((v) => !v)}
                      aria-pressed={addBath}
                      className="flex w-full items-center justify-between gap-2 text-left"
                    >
                      <span className="flex items-center gap-1.5 text-xs font-extrabold text-petflow-chocolate">
                        <Icon name="bath" size={15} />
                        {catsNeedBath.length > 0 ? "เพิ่มอาบน้ำ (นัดเดียว บิลเดียว)" : "เพิ่มอาบน้ำอีกรอบ"}
                      </span>
                      <span
                        className={`flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition ${
                          addBath ? "justify-end bg-petflow-chocolate" : "justify-start bg-petflow-line"
                        }`}
                      >
                        <span className="h-5 w-5 rounded-full bg-card shadow" />
                      </span>
                    </button>
                  )}
                  {addBath && bathPick.length > 0 && (
                    <div className="mt-3 space-y-3">
                      {bathPick.length > 1 && (
                        <div className="flex flex-wrap gap-1.5">
                          {bathPick.map((n) => {
                            const on = bathCats.includes(n);
                            return (
                              <button
                                key={n}
                                type="button"
                                aria-pressed={on}
                                onClick={() => setBathCats((p) => (on ? p.filter((x) => x !== n) : [...p, n]))}
                                className={`inline-flex min-h-[36px] items-center gap-1 rounded-full px-3 text-xs font-bold ${
                                  on ? "bg-petflow-chocolate text-card" : "bg-card text-brown-soft ring-1 ring-petflow-line"
                                }`}
                              >
                                {on && <Icon name="check" size={14} />}
                                {n}
                                {!catsNeedBath.includes(n) && <span className="font-normal opacity-70">(มีอาบแล้ว)</span>}
                              </button>
                            );
                          })}
                        </div>
                      )}
                      <div>
                        <label className="block text-xs font-bold text-brown-soft">
                          วันอาบน้ำ
                          <input
                            type="date"
                            value={bathDate}
                            onChange={(e) => {
                              setBathDateTouched(true);
                              setBathDate(e.target.value);
                            }}
                            className="mt-1 min-h-[44px] w-full rounded-petflow-sm border border-petflow-line bg-card px-3 py-2.5 text-sm text-brown"
                          />
                        </label>
                        {checkinSel && checkoutSel && (
                          <div className="mt-1.5 flex gap-2">
                            {[
                              { d: checkinSel, label: "วันเข้า" },
                              { d: checkoutSel, label: "วันออก" },
                            ].map((o) => (
                              <button
                                key={o.label}
                                type="button"
                                onClick={() => {
                                  setBathDateTouched(true);
                                  setBathDate(o.d);
                                }}
                                className={`min-h-[32px] rounded-full px-3 text-[11px] font-bold ${
                                  bathDate === o.d
                                    ? "bg-petflow-chocolate text-card"
                                    : "bg-card text-brown-soft ring-1 ring-petflow-line"
                                }`}
                              >
                                {o.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <label className="block text-xs font-bold text-brown-soft">
                        เวลาอาบน้ำ
                        <input
                          type="time"
                          list="edit-bath-slots"
                          value={bathTime}
                          onChange={(e) => setBathTime(e.target.value)}
                          className="mt-1 min-h-[44px] w-full rounded-petflow-sm border border-petflow-line bg-card px-3 py-2.5 text-sm text-brown"
                        />
                        <GroomClashNote clashes={bathClashes} />
                      </label>
                      <label className="block text-xs font-bold text-brown-soft">
                        โปรแกรมอาบน้ำ (ถ้าเลือกแล้ว)
                        <select
                          value={bathProgram}
                          onChange={(e) => setBathProgram(e.target.value)}
                          className="mt-1 min-h-[44px] w-full rounded-petflow-sm border border-petflow-line bg-card px-3 py-2.5 text-sm text-brown"
                        >
                          <option value="">— ยังไม่ระบุ (เลือกตอนคิดเงิน) —</option>
                          {groomPrograms.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  )}
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <div className="min-w-0">
                  <EditField
                    label="เวลาส่งน้อง (ถ้ามี)"
                    name="arrivalTime"
                    type="time"
                    defaultValue={booking.arrivalTime || ""}
                    onChange={setArrivalSel}
                  />
                </div>
                <div className="min-w-0">
                  <EditField
                    label="เวลารับน้อง (ถ้ามี)"
                    name="pickupTime"
                    type="time"
                    defaultValue={booking.pickupTime || ""}
                    onChange={setPickupSel}
                  />
                </div>
              </div>
            </>
          )}
          {!household && (
            <label className="flex items-start gap-2.5 rounded-petflow-sm border border-honey-deep/40 bg-honey/15 p-3 text-xs font-bold text-petflow-chocolate">
              <input
                type="checkbox"
                checked={applyToSiblings}
                onChange={(e) => setApplyToSiblings(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-latte-deep"
              />
              <span>
                เลื่อนวัน{service === "groom" ? "/เวลา" : "เข้า-ออก"}ให้ทั้งบ้านด้วย
                <span className="block font-normal text-brown-faint">
                  {siblings.length > 0
                    ? `${siblings.map((s) => s.catName).join(", ")} (${siblings.length} ตัว)`
                    : "ทุกตัวในบ้านที่มานัดเดียวกัน (ถ้ามี)"}{" "}
                  — เปลี่ยนแค่วันที่/เวลา ชื่อและโน้ตของแต่ละตัวไม่ถูกแตะ
                  {service === "room" && " · บิลห้องพักจะปรับจำนวนคืนให้เอง"}
                </span>
              </span>
            </label>
          )}
          <TransportPicker
            value={transport}
            onChange={changeTransport}
            homeConfig={
              service === "groom" && (homeServiceOn(siteConfig) || transport.atHome)
                ? configForBranch(siteConfig, (booking as { branchId?: string }).branchId)
                : null
            }
          />
          {household ? (
            <div className="space-y-2">
              <p className="text-xs font-extrabold text-petflow-chocolate">
                {pw.emoji} น้องในนัดนี้ ({siblings.length + 1} ตัว)
              </p>
              {[{ id: booking.id, catName: booking.catName, notes: booking.notes }, ...siblings].map(
                (x) => {
                  const main = x.id === booking.id;
                  return (
                    <div
                      key={x.id}
                      className="space-y-2 rounded-petflow-sm border border-petflow-line bg-paper/50 p-3"
                    >
                      <EditField
                        label={`ชื่อน้อง${pw.th}`}
                        name={main ? "cat" : `cat_${x.id}`}
                        defaultValue={x.catName}
                        required
                      />
                      {service === "groom" && (
                        <label className="block text-xs font-bold text-brown-soft">
                          โปรแกรมอาบน้ำ
                          <select
                            value={main ? groomProgram : catPrograms[x.id] || ""}
                            onChange={(e) =>
                              main
                                ? setGroomProgram(e.target.value)
                                : setCatPrograms((p) => ({ ...p, [x.id]: e.target.value }))
                            }
                            className="mt-1 min-h-[44px] w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2.5 text-sm text-brown"
                          >
                            <option value="">ยังไม่เลือก — ถามหน้างาน</option>
                            {groomPrograms.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      <EditField
                        label="โน้ต"
                        name={main ? "notes" : `notes_${x.id}`}
                        defaultValue={x.notes || ""}
                        textarea
                      />
                    </div>
                  );
                }
              )}
            </div>
          ) : (
            <EditField label="โน้ต" name="notes" defaultValue={booking.notes || ""} textarea />
          )}

          {/* ปิดข้อความอัตโนมัติเฉพาะเคสนี้ — เช่น ลูกค้าประจำที่คุยกันทางแชทอยู่แล้ว */}
          <div className="rounded-petflow-sm border border-petflow-line bg-paper/50 p-3">
            <p className="flex items-center gap-1.5 text-xs font-extrabold text-petflow-chocolate">
              <Icon name="message" size={14} />
              ไม่ต้องส่งอัตโนมัติ (เฉพาะนัดนี้)
            </p>
            <p className="mb-2 mt-0.5 text-[10px] text-brown-faint">
              ติ๊กหัวข้อที่ไม่อยากให้ระบบส่งหาลูกค้ารายนี้ · ไม่กระทบนัดอื่น
            </p>
            <div>
              {relevantAutoMessageTopics(service).filter((t) => cardOn(siteConfig, t.id)).map((t) => (
                <label key={t.id} className="flex min-h-[40px] items-center gap-2.5 text-xs font-bold text-brown-soft">
                  <input
                    type="checkbox"
                    checked={autoOff.includes(t.id)}
                    onChange={() => toggleAuto(t.id)}
                    className="h-4 w-4 shrink-0 accent-latte-deep"
                  />
                  {t.label}
                </label>
              ))}
            </div>
            {autoOff.length > 0 && (
              <p className="mt-2 rounded bg-honey/20 px-2 py-1 text-[10px] font-bold text-petflow-chocolate">
                ปิดอยู่ {autoOff.length} หัวข้อ — ส่งเองด้วยปุ่มส่งการ์ดได้ตามปกติ
              </p>
            )}
          </div>
          <div className="sticky bottom-0 -mx-4 bg-card px-4 pb-1 pt-2 sm:-mx-5 sm:px-5">
            <button
              type="submit"
              disabled={saving}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-petflow-chocolate text-sm font-extrabold text-card shadow-petflow-sm disabled:opacity-50"
            >
              <Icon name="check" size={18} strokeWidth={2.2} />
              {saving ? "กำลังบันทึก…" : "บันทึกการแก้ไข"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
