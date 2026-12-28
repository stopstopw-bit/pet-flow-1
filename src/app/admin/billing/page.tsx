"use client";

import { copyText } from "@/lib/copy-text";
import Link from "next/link";
import { askDepositReceive } from "@/lib/deposit-confirm";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { depositPercentFor } from "@/lib/booking-deposit";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { PosPanel } from "@/components/PosPanel";
import type { BillCategory } from "@/lib/config-types";
import { dayCarePercent, groomSizeKg } from "@/lib/shop-rules";
import { getAllowedMenus } from "@/components/AdminNav";
import { useConfig } from "@/components/ConfigProvider";
import { isFeatureOn } from "@/lib/features";
import { rewardDiscountBaht } from "@/lib/points-reward";
import type { PosProduct } from "@/lib/pos-store";
import { SERVICE_PRESETS, type ServicePreset } from "@/lib/service-presets";
import { CustomerSendButtons } from "@/components/CustomerSendButtons";
import { PreviewSendModal } from "@/components/PreviewSendModal";
import { CancelToCreditButton } from "@/components/CancelToCreditButton";
import { savedPopup, toast } from "@/components/Toast";
import { askSendReceipt } from "@/lib/receipt-ask";
import { Icon, type IconName } from "@/components/Icon";
import { Avatar, EmptyState, MoreMenu, SearchField, Segmented, SectionLabel } from "@/components/ui";
import { bathsMissingFromBill, groupCatNames, groupForBilling, separateBathIds } from "@/lib/booking-group";
import { configForBranch, knownBranchId, readBranchCookie } from "@/lib/branches";
import { formatThaiDateShort } from "@/lib/format-thai-date";
import { catKey, guessBookingForBill, parseCatNames, unbilledBookingGroups } from "@/lib/bill-booking-match";
import { bangkokToday, bangkokDateOf } from "@/lib/bangkok-date";
import {
  GROOM_PROGRAMS,
  resolveGroomSizes,
  groomPrice,
  groomProgram,
  groomSizeLabel,
  resolveGroomPrograms,
  lookupGroomPrograms,
  groomProgramName,
  type GroomSize,
  type GroomProgram,
  allServicePrograms,
} from "@/lib/grooming-prices";
import { priceSignature, findLastPrice } from "@/lib/special-price";
import { groomPrefillForPet, itemIsForPet, lastGroomForPet, type PetCard } from "@/lib/pet-groom-memory";
import { roomPricing, roomNightPrice } from "@/lib/room-board";
import { expandBySegments, type RoomSegment } from "@/lib/room-segments";
import { isRoomLine, roomLineLabel, splitRoomLabel } from "@/lib/stay-line";
import {
  isTransportLabel,
  lastTransportPrice,
  stripTripLabel,
  transportTrips,
  tripLabel,
  type BookingTransport,
  isAtHome,
} from "@/lib/transport";
import { homeFeeLabel, resolveHomeZone } from "@/lib/home-service";
import { dayCareLabel, dayCarePrice, isDayCareLabel, isDayCareStay } from "@/lib/day-care";
import {
  LINE_PROMO_KINDS,
  freeNightsFor,
  isFreeNightsPromo,
  normalizeLineDiscount,
  stripDiscountTag,
  type LinePromo,
  type LinePromoKind,
  type PromoBillRule,
  promoAsLinePromo,
  billRuleLabel,
} from "@/lib/line-discount";
import { NumInput } from "@/components/NumInput";
import {
  SEASON_LABEL,
  normalizeRoomSeasons,
  seasonOn as seasonOnDate,
  seasonalNightPrice,
  seasonsActive,
  splitSeasonTag,
  splitStayBySeason,
  withSeasonTag,
  type RoomSeasonConfig,
  type Season,
} from "@/lib/room-seasons";
import { creditBonusFor, creditTiers, tierBonus } from "@/lib/credit-bonus";

type Customer = {
  id: string;
  name: string;
  phone?: string;
  lineUserId?: string;
  cats: ({ id?: string } & PetCard)[];
  isMember: boolean;
  memberCredit: number;
  /** มัดจำล่วงหน้าคงเหลือ — หักบิลนี้อัตโนมัติ */
  depositCredit?: number;
  /** แต้มสะสมคงเหลือ — แอดมินแลกแทนลูกค้าเป็นส่วนลดบิลได้ */
  points?: number;
};

/** รางวัลแลกแต้มที่เป็นส่วนลดเงิน (ใช้หักบิลได้) */
type PointReward = { id: string; points: number; name: string; value: number };

type Promo = {
  id: string;
  title: { th: string };
  discountPercent?: number;
  discountAmount?: number;
  billRule?: PromoBillRule;
};

type Invoice = {
  id: string;
  total: number;
  subtotal?: number;
  discount?: number;
  deposit?: number;
  promoId?: string;
  promoLabel?: string;
  /** บิลที่หักคอร์ส — ส่วนลดของบิลคือค่าบริการที่จ่ายไปแล้วตอนซื้อคอร์ส ไม่ใช่ส่วนลดจริง */
  packageId?: string;
  packageUnits?: number;
  status: string;
  customerName: string;
  catName: string;
  lineUserId?: string;
  customerId?: string;
  bookingId?: string;
  depositReceivedAt?: string;
  /** มัดจำส่วนที่หักจากเครดิตมัดจำล่วงหน้า */
  depositFromCredit?: number;
  createdAt?: string;
  /** วิธีปิดบิล — member_credit = ตัดเครดิต Member, package = หักคอร์ส */
  paymentMethod?: "transfer" | "member_credit" | "cash" | "package";
  /** เงินที่เข้าร้านจริงของบิลนี้ (รายรับในหน้าการเงินที่ผูกบิล) */
  moneyIn?: number;
  /** 🔁 บิลยังไม่ปิดแต่ยกเลิกนัดแล้วโยกมัดจำเป็นเครดิตไปแล้ว = จบ ไม่ต้องเก็บเงิน */
  creditClosed?: boolean;
  items?: {
    label: string;
    amount: number;
    kind?: string;
    productId?: string;
    offerId?: string;
    packageIds?: string[];
    customCredit?: boolean;
    creditBonus?: number;
    program?: string;
    breed?: string;
    size?: string;
    catName?: string;
    qty?: number;
    unitAmount?: number;
    discount?: number;
    discountPercent?: number;
    discountName?: string;
    creditedAt?: string;
    creditedAmount?: number;
  }[];
};

type Booking = {
  id: string;
  customerId?: string;
  customerName: string;
  catName: string;
  service: "room" | "groom";
  room?: string;
  roomUnit?: number;
  /** ย้ายห้องกลางทาง — ออกบิลแยกบรรทัดตามห้องแต่ละช่วง */
  roomSegments?: RoomSegment[];
  checkin?: string;
  checkout?: string;
  date?: string;
  time?: string;
  status: string;
  autoOff?: string[];
  /** โปรแกรมอาบน้ำที่เลือกไว้ตอนจอง (id ใน GROOM_PROGRAMS) — ถ้ามีจะเลือกไว้ให้อัตโนมัติตอนออกบิล */
  groomProgram?: string;
  transport?: BookingTransport;
  createdAt?: string;
};

type CourseOffer = {
  id: string;
  name: string;
  kind: string;
  price: number;
  totalUses: number;
  creditAmount?: number;
  roomLabel?: string;
  itemLabels?: string[];
  active: boolean;
};

/** ค่าในตัวเลือกคอร์ส = เติมเครดิต Member ยอดเท่าไหร่ก็ได้ */
const CUSTOM_CREDIT = "__custom_credit__";

function courseOfferDetail(o: CourseOffer) {
  if (o.kind === "credit") {
    const total = o.creditAmount ?? o.price;
    const bonus = Math.max(0, total - o.price);
    return `เครดิต Member ${total.toLocaleString()} บาท${bonus ? ` (แถม ${bonus.toLocaleString()})` : ""}`;
  }
  if (o.itemLabels?.length) return o.itemLabels.join(" + ");
  return o.kind === "nights"
    ? `${o.roomLabel || "ทุกห้อง"} ${o.totalUses} คืน`
    : `อาบน้ำ ${o.totalUses} ครั้ง`;
}

type ItemKind = "grooming" | "room" | "service" | "custom" | "freebie" | "package" | "product";
type Item = {
  kind: ItemKind;
  program: string;
  breed: string;
  size: GroomSize;
  roomLabel: string;
  roomPrice: number;
  nights: number;
  label: string;
  amount: number;
  /** น้องแมวตัวไหน — บ้านที่มีหลายตัวจะได้รู้ว่าตัวไหนอาบโปรแกรมอะไร */
  catName?: string;
  /** จำนวนชิ้น (ห้องพักใช้ "คืน" แทน) */
  qty?: number;
  /** ราคาต่อหน่วยที่ตกลงกับลูกค้าคนนี้ — ทับราคากลางของร้านเฉพาะบิลนี้
   *  undefined = ใช้ราคาปกติ, 0 = ตั้งใจให้ฟรี (จึงเช็ค undefined ไม่ใช่ falsy) */
  priceOverride?: number;
  /** ส่วนลดเฉพาะรายการนี้ (หักจากยอดรวมของรายการ ก่อนส่วนลดท้ายบิล) — บาท หรือ % */
  discount?: number;
  discountMode?: "baht" | "percent";
  /** ชื่อโปรลดเฉพาะรายการ (ใส่ให้เองตอนเลือกโปร) */
  discountName?: string;
  /** บรรทัดค่าห้องจากบิลเดิมที่เปิดมาแก้ (โหลดเป็น "พิมพ์เอง") — qty = จำนวนคืน
   *  บันทึกกลับเป็นค่าห้อง "× N คืน" ไม่ใช่ "× N" ระบบต่อคืนจะได้นับคืนที่จ่ายไปแล้วถูก */
  roomLine?: { note?: string };
  /** ห้องพัก: คืนเหล่านี้อยู่ฤดูไหน (ร้านที่เปิดราคาตาม Low/High season) — ขึ้นท้ายชื่อห้องในบิล */
  season?: Season;
  /** สินค้าหน้าร้าน (kind "product") — ออก/แก้/ลบบิลแล้วตัด/คืนสต็อกให้เอง */
  productId?: string;
  /** หัวข้อที่ร้านเพิ่มเอง (options.billCategories) — kind เป็น "service" แต่เลือกรายการจากหัวข้อนี้ */
  cat?: string;
  /** คอร์สที่ขาย (kind "package") — จ่ายบิลแล้วระบบเพิ่มคอร์สให้ลูกค้าเอง */
  offerId?: string;
  /** คอร์สที่เพิ่มให้ลูกค้าไปแล้วจากบรรทัดนี้ — กันเพิ่มซ้ำ */
  packageIds?: string[];
  /** เติมเครดิต Member ยอดเท่าไหร่ก็ได้ (ไม่ผูกคอร์ส) — จ่ายบิลแล้วเติม ยอด + แถม */
  customCredit?: boolean;
  /** ยอดแถมที่ร้านพิมพ์เอง — undefined = คิดตามขั้นโปรเครดิตที่ตั้งไว้ในขายคอร์ส */
  creditBonus?: number;
};

/**
 * ยอดที่ลงบัญชีไปแล้วของบิลที่ยังเปิดอยู่ = มัดจำที่ "กดรับแล้ว" เท่านั้น (มัดจำรอรับยังไม่ใช่เงินเข้า)
 * ตรงกับฝั่งเซิร์ฟเวอร์ที่ตอนปิดบิลเก็บ "ยอดบิล − รายรับที่ผูกบิลนี้" — ป้ายบนปุ่มจะได้ตรงกับยอดที่ลงบัญชีจริง
 */
function receivedOf(inv: { deposit?: number; depositReceivedAt?: string }): number {
  return inv.depositReceivedAt ? inv.deposit || 0 : 0;
}

/**
 * ขั้นของบิลที่ยังไม่ปิด — แยกให้เห็นว่าบิลค้างแต่ละใบรออะไรอยู่ ไม่ดูเหมือนค้างเงินทุกใบ
 * deposit = ตั้งมัดจำไว้แต่ยังไม่ได้รับ · partial = รับมัดจำ/รับบางส่วนแล้ว รอปิดบิล · full = ยังไม่ได้รับเงินเลย
 */
type PendingStage = "deposit" | "partial" | "full";
/** ยังต้องเก็บเงินอยู่ — รอชำระ และยังไม่ได้ 🔁 โยกยอดเป็นเครดิต (บิลแบบนั้นไปอยู่แท็บปิดบิลแล้ว) */
function isOpenBill(inv: { status: string; creditClosed?: boolean }) {
  return inv.status === "pending" && !inv.creditClosed;
}
/** อยู่แท็บไหน — บิลที่โยกเป็นเครดิตแล้วนับเป็น "ปิดบิลแล้ว" */
function billTab(inv: { status: string; creditClosed?: boolean }): "pending" | "paid" {
  return isOpenBill(inv) ? "pending" : "paid";
}
function pendingStageOf(inv: { deposit?: number; depositReceivedAt?: string }): PendingStage {
  if ((inv.deposit || 0) <= 0) return "full";
  return inv.depositReceivedAt ? "partial" : "deposit";
}
const STAGE_META: Record<PendingStage, { label: string; short: string; tone: string; icon: IconName }> = {
  deposit: { label: "รอมัดจำ", short: "รอมัดจำ", tone: "bg-wait/15 text-wait", icon: "clock" },
  partial: { label: "มัดจำแล้ว รอปิดบิล", short: "รอปิดบิล", tone: "bg-latte/20 text-latte-deep", icon: "check" },
  full: { label: "รอชำระเต็ม", short: "รอชำระ", tone: "bg-wait/15 text-wait", icon: "clock" },
};

/** programId มาจากนัด (booking.groomProgram) ถ้ามี — ให้เลือกโปรแกรมที่ลูกค้าเลือกไว้ตอนจองอัตโนมัติ */
function newGrooming(programId?: string, programs: GroomProgram[] = GROOM_PROGRAMS): Item {
  const prog = (programId && programs.find((p) => p.id === programId)) || programs[0];
  return {
    kind: "grooming",
    program: prog.id,
    breed: prog.breeds[0].breed,
    size: "m",
    roomLabel: "",
    roomPrice: 0,
    nights: 1,
    label: "",
    amount: 0,
  };
}

/**
 * บิลนี้มีอาบน้ำ ห้องพัก หรือทั้งคู่ — ใช้กรองว่าปุ่ม "ปิดข้อความอัตโนมัติ" ควรโชว์หัวข้อไหน
 * (บิลอาบน้ำล้วนไม่ควรมีตัวเลือกเรื่องเข้าพักมาให้เลือกโดยไม่มีผล)
 */
function billServiceKind(items?: { label: string; kind?: string }[]): "room" | "groom" | "both" {
  const hasRoom = !!items?.some((it) => it.kind === "room" || /คืน|ห้อง/.test(it.label));
  const hasGroom = !!items?.some((it) => it.kind === "grooming" || /อาบน้ำ|กรูม/.test(it.label));
  if (hasRoom && hasGroom) return "both";
  return hasRoom ? "room" : "groom";
}

/**
 * รายการเดียวใส่ชื่อน้องได้หลายตัว (เช่น แมว 2 ตัวนอนห้องเดียวกัน)
 * เก็บเป็นชื่อคั่นด้วย "," ในฟิลด์เดิม — ไม่ต้องแก้โครงสร้างบิล/ฐานข้อมูล
 */
const CAT_SEP = ", ";

function joinCatNames(names: string[]): string | undefined {
  return names.length ? names.join(CAT_SEP) : undefined;
}

function computeLine(
  it: Item,
  programs: GroomProgram[] = GROOM_PROGRAMS,
  sizeLabels?: Partial<Record<GroomSize, string>>
): ReturnType<typeof computeLineBase> & {
  discount?: number;
  discountPercent?: number;
  discountName?: string;
} {
  const base = computeLineBase(it, programs, sizeLabels);
  const d = Math.max(0, it.discount || 0);
  if (it.kind === "freebie" || d <= 0 || base.amount <= 0) return base;
  // ส่งส่วนลดไปเป็นฟิลด์ของรายการ — เซิร์ฟเวอร์คิดยอด/ป้าย "(ส่วนลด …)" ด้วยสูตรเดียวกันนี้
  // (เมื่อก่อนส่งไปแค่ยอดที่ลดแล้ว แต่เซิร์ฟเวอร์คิดใหม่จากราคาต่อหน่วย ส่วนลดเลยหายตอนออกบิลครั้งแรก)
  return normalizeLineDiscount({
    ...base,
    ...(it.discountMode === "percent" ? { discountPercent: d } : { discount: d }),
    discountName: it.discountName,
  });
}

/** ประเภทของรายการในบิล ตามที่โปรลดเฉพาะรายการติ๊กเลือกได้ */
function linePromoKindOf(it: Item): LinePromoKind | null {
  if (it.roomLine) return "stay";
  if (it.kind === "room") return /day\s*care/i.test(it.roomLabel || "") ? "daycare" : "stay";
  if (it.kind === "grooming") return "grooming";
  if (it.kind === "service") return /รับ\s*-?\s*ส่ง/.test(it.label || "") ? "transport" : "service";
  if (it.kind === "product") return "product";
  return null;
}

/**
 * ใส่ส่วนลดจากโปรที่เลือกให้รายการที่ตรงประเภท — รายการที่ใส่ส่วนลดเองไว้แล้วใช้ของเดิม
 * (ไม่ได้เขียนทับลง state เพิ่มรายการทีหลังก็ได้ส่วนลดเอง เปลี่ยน/เลิกโปรก็กลับเป็นราคาเต็ม)
 */
/** จำนวนคืนของรายการห้องพัก (บรรทัดค่าห้องจากบิลเดิมเก็บคืนไว้ใน qty) */
function stayNightsOf(it: Item): number {
  if (it.roomLine) return Math.max(1, Math.round(it.qty || 1));
  return it.kind === "room" ? it.nights || 0 : 0;
}

/** บิลนี้พักถึงจำนวนคืนที่โปรกำหนดไหม (โปรที่ไม่ได้ตั้งขั้นต่ำ = ใช้ได้ทุกบิล) */
function linePromoQualifies(items: Item[], promo?: LinePromo): boolean {
  if (promo && isFreeNightsPromo(promo))
    return items.some((it) => linePromoKindOf(it) === "stay" && freeNightsFor(promo, stayNightsOf(it)) > 0);
  if (!promo?.minNights) return true;
  return items.some((it) => linePromoKindOf(it) === "stay" && stayNightsOf(it) >= promo.minNights!);
}

function withLinePromo(it: Item, promo?: LinePromo): Item {
  if (!promo || (it.discount || 0) > 0) return it;
  const kind = linePromoKindOf(it);
  // แถมคืนฟรี — ลดเป็นบาทเท่าค่าห้องของคืนที่แถม เฉพาะห้องพัก (ไม่ใช่ Day Care)
  if (isFreeNightsPromo(promo)) {
    if (kind !== "stay") return it;
    const free = freeNightsFor(promo, stayNightsOf(it));
    const unit = it.priceOverride ?? (it.roomLine ? it.amount || 0 : it.roomPrice || 0);
    if (free <= 0 || unit <= 0) return it;
    return { ...it, discount: free * unit, discountMode: "baht", discountName: `${promo.name} แถม ${free} คืน` };
  }
  if (!kind || !promo.kinds.includes(kind)) return it;
  return { ...it, discount: promo.percent, discountMode: "percent", discountName: promo.name };
}

function computeLineBase(
  it: Item,
  programs: GroomProgram[] = GROOM_PROGRAMS,
  sizeLabels?: Partial<Record<GroomSize, string>>
): {
  label: string;
  amount: number;
  catName?: string;
  qty: number;
  unitAmount: number;
  productId?: string;
} {
  const cat = joinCatNames(parseCatNames(it.catName));
  /** ใส่ชื่อน้องนำหน้า ให้เจ้าของอ่านบิลแล้วรู้ทันทีว่าตัวไหนใช้อะไร */
  const withCat = (label: string) => (cat ? `🐾 ${cat} · ${label}` : label);
  const qty = Math.max(1, Math.round(it.qty || 1));

  if (it.kind === "grooming") {
    const prog = groomProgram(it.program, programs);
    const unit = it.priceOverride ?? groomPrice(it.program, it.breed, it.size, programs);
    const base = `${prog?.name || "อาบน้ำ"} · ${it.breed} · ${groomSizeLabel(it.size, sizeLabels)}`;
    return {
      label: withCat(qty > 1 ? `${base} × ${qty}` : base),
      amount: unit * qty,
      catName: cat,
      qty,
      unitAmount: unit,
    };
  }
  if (it.kind === "room") {
    // ห้องพักคิดเป็น "คืน" อยู่แล้ว จึงไม่ใช้ qty ซ้ำ
    const n = Math.max(1, it.nights || 1);
    const unit = it.priceOverride ?? (it.roomPrice || 0);
    return {
      // Day Care นับเป็น "วัน" ไม่ใช่ "คืน" — ระบบต่อคืน/ตรวจบิล/คอร์สคืนจะไม่นับรวม
      label: withCat(
        `${withSeasonTag(it.roomLabel || "ห้องพัก", it.season)} × ${n} ${isDayCareLabel(it.roomLabel) ? "วัน" : "คืน"}`
      ),
      amount: unit * n,
      catName: cat,
      qty: n,
      unitAmount: unit,
    };
  }
  if (it.kind === "freebie") {
    return {
      label: withCat(`🎁 ${it.label || "ของแถม"} (ฟรี)`),
      amount: 0,
      catName: cat,
      qty: 1,
      unitAmount: 0,
    };
  }
  const unit = it.priceOverride ?? (it.amount || 0);
  // ค่ารับ-ส่ง: qty = จำนวนเที่ยว ราคาในช่องคือราคาต่อเที่ยว → "รับ-ส่ง ไป-กลับ × 2"
  if (it.kind === "service" && isTransportLabel(it.label)) {
    const base = `${it.label} ${tripLabel(qty)}`;
    return {
      label: withCat(qty > 1 ? `${base} × ${qty}` : base),
      amount: unit * qty,
      catName: cat,
      qty,
      unitAmount: unit,
    };
  }
  if (it.roomLine) {
    return {
      label: withCat(roomLineLabel(it.label, qty, it.roomLine.note)),
      amount: unit * qty,
      catName: cat,
      qty,
      unitAmount: unit,
    };
  }
  return {
    label: withCat(qty > 1 ? `${it.label} × ${qty}` : it.label),
    amount: unit * qty,
    catName: cat,
    qty,
    unitAmount: unit,
    productId: it.productId,
  };
}

/** ราคากลางของร้านสำหรับรายการนี้ — ไว้เทียบว่าราคาที่คิดอยู่ "พิเศษ" จริงไหม */
function standardUnitPrice(it: Item, programs: GroomProgram[] = GROOM_PROGRAMS): number {
  if (it.kind === "grooming") return groomPrice(it.program, it.breed, it.size, programs);
  if (it.kind === "room") return it.roomPrice || 0;
  if (it.kind === "freebie") return 0;
  return it.amount || 0;
}

/** สรุปการจอง (วัน/เวลา) จากนัดที่ผูกกับบิล — โชว์ในบิล + การ์ดสรุปให้ลูกค้า */
function scheduleLabelFor(bk?: {
  service?: string;
  checkin?: string;
  checkout?: string;
  date?: string;
  time?: string;
}): string {
  if (!bk) return "";
  const isRoom = bk.service === "room" || !!bk.checkin;
  if (isRoom && isDayCareStay({ ...bk, service: "room" })) {
    const d = formatThaiDateShort(bk.checkin || "");
    return d ? `☀️ Day Care ${d}` : "";
  }
  if (isRoom) {
    const inD = formatThaiDateShort(bk.checkin || bk.date || "");
    const outD = bk.checkout ? formatThaiDateShort(bk.checkout) : "";
    let nights = 0;
    if (bk.checkin && bk.checkout) {
      nights = Math.max(
        1,
        Math.round(
          (new Date(`${bk.checkout}T12:00:00`).getTime() -
            new Date(`${bk.checkin}T12:00:00`).getTime()) /
            86400000
        )
      );
    }
    if (!inD) return "";
    return `🏠 เข้าพัก ${inD}${outD ? ` → ${outD}` : ""}${nights ? ` · ${nights} คืน` : ""}`;
  }
  const d = formatThaiDateShort(bk.date || "");
  if (!d) return "";
  return `🛁 นัดอาบน้ำ ${d}${bk.time ? ` · ${bk.time} น.` : ""}`;
}

const KIND_OPTIONS: { id: ItemKind; label: string }[] = [
  { id: "grooming", label: "อาบน้ำ / กรูม" },
  { id: "room", label: "ห้องพัก" },
  { id: "service", label: "บริการเสริม" },
  { id: "product", label: "สินค้าหน้าร้าน" },
  { id: "freebie", label: "ของแถม (ฟรี)" },
  { id: "package", label: "ขายคอร์ส/เครดิต (ไม่ได้แต้ม)" },
  { id: "custom", label: "พิมพ์เอง" },
];

/**
 * ลิงก์ "แก้รายการ" ข้างช่องเลือกหมวด — พาไปหน้าที่ร้านตั้งชื่อ/ราคาของหมวดนั้น
 * (menu = เมนูที่พนักงานต้องมีสิทธิ์ ถึงจะเห็นลิงก์) · พิมพ์เอง ไม่มีลิสต์ให้ตั้ง
 */
const KIND_SETTINGS_LINK: Partial<Record<ItemKind, { href: string; menu: string }>> = {
  grooming: { href: "/admin/settings?tab=groomPrograms", menu: "/admin/settings" },
  room: { href: "/admin/settings?tab=rooms", menu: "/admin/settings" },
  service: { href: "/admin/settings?tab=billing", menu: "/admin/settings" },
  freebie: { href: "/admin/settings?tab=billing", menu: "/admin/settings" },
  product: { href: "/admin/billing?view=pos&pos=products", menu: "/admin/billing" },
  package: { href: "/admin/packages", menu: "/admin/packages" },
};

const FREEBIE_PRESETS = [
  "กล้องวงจรปิด (CCTV)",
  "รับ-ส่ง",
  "ขนม/ทรีท",
];

/**
 * ช่องกรอกตัวเลขที่ "ลบให้ว่างแล้วพิมพ์ใหม่ได้" — เก็บ draft เป็น string ระหว่างพิมพ์
 * ปัญหาเดิม: bind ค่าเป็นตัวเลข + `Number(x)||1` ทุก keystroke พอลบจนว่างมันเด้งกลับเป็น 1
 * ที่นี่ปล่อยให้ว่างได้ระหว่างพิมพ์ แล้วค่อย clamp ตอนออกจากช่อง (blur)
 */
function NumField({
  value,
  min = 0,
  onCommit,
  className,
}: {
  value: number;
  min?: number;
  onCommit: (n: number) => void;
  className?: string;
}) {
  // 0 แสดงเป็นช่องว่าง (placeholder "0") — กดแล้วพิมพ์ได้เลย ไม่ต้องลบ 0 ก่อน
  const show = (n: number) => (n ? String(n) : "");
  const [draft, setDraft] = useState(show(value));
  const [editing, setEditing] = useState(false);
  // ค่าจากภายนอกเปลี่ยน (เช่น เลือกห้องใหม่) ตอนที่ไม่ได้พิมพ์อยู่ → sync ให้ตรง
  useEffect(() => {
    if (!editing) setDraft(show(value));
  }, [value, editing]);
  return (
    <input
      type="text"
      inputMode="numeric"
      placeholder="0"
      value={draft}
      onFocus={() => setEditing(true)}
      onChange={(e) => {
        const raw = e.target.value;
        if (!/^\d*$/.test(raw)) return; // ตัวเลขล้วน (อนุญาตว่าง)
        setDraft(raw);
        if (raw !== "") onCommit(Math.max(min, Number(raw)));
      }}
      onBlur={() => {
        setEditing(false);
        const n = draft === "" ? min : Math.max(min, Number(draft));
        setDraft(show(n));
        onCommit(n);
      }}
      className={className}
    />
  );
}

function BillsView({ tabs }: { tabs: React.ReactNode }) {
  const { config: siteConfig } = useConfig();
  const creditOn = isFeatureOn(siteConfig, "memberCredit");
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [promos, setPromos] = useState<Promo[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [rooms, setRooms] = useState<
    (ServicePreset & { id: string; pricing: ReturnType<typeof roomPricing>; dayCare?: boolean })[]
  >([]);
  const [servicePresets, setServicePresets] = useState<ServicePreset[]>(SERVICE_PRESETS);
  /** สินค้าหน้าร้าน — เลือกใส่บิลได้ (ลูกค้ามาใช้บริการแล้วซื้อของติดมือด้วย) */
  const [posProducts, setPosProducts] = useState<PosProduct[]>([]);
  useEffect(() => {
    fetch("/api/pos/products")
      .then((r) => r.json())
      .then((d) => setPosProducts(d.products || []))
      .catch(() => {});
  }, []);
  /** คอร์สที่ตั้งไว้ในขายคอร์ส — เลือกใส่บิลได้ (ลูกค้าไม่ได้กดซื้อในแอปเอง) ไม่รวมเครดิต Member */
  const [courseOffers, setCourseOffers] = useState<CourseOffer[]>([]);
  useEffect(() => {
    fetch("/api/package-shop")
      .then((r) => r.json())
      .then((d) =>
        setCourseOffers((d.offers || []) as CourseOffer[])
      )
      .catch(() => {});
  }, []);
  /** เติมเครดิตยอดเท่าไหร่ก็ได้ — เปิดรายร้าน automation.creditAnyAmount */
  const [creditAnyOn, setCreditAnyOn] = useState(false);
  /** แถมของบรรทัดเติมเครดิตยอดเอง — ร้านพิมพ์เองก่อน ไม่งั้นคิดตามขั้นโปรเครดิตในขายคอร์ส */
  const creditBonusOfLine = (it: Pick<Item, "creditBonus">, paid: number) =>
    it.creditBonus != null ? Math.max(0, it.creditBonus) : creditBonusFor(paid, courseOffers).bonus;
  const [freebiePresets, setFreebiePresets] = useState<string[]>(FREEBIE_PRESETS);
  /** หัวข้อที่ร้านสร้างเอง (ตั้งค่า › คิดเงิน) — ต่อท้ายช่องเลือกหมวด */
  const [billCategories, setBillCategories] = useState<BillCategory[]>([]);
  /** เมนูที่พนักงานคนนี้เข้าได้ (null = เจ้าของ เห็นทุกเมนู) — ซ่อนลิงก์ "แก้รายการ" ที่กดเข้าไม่ได้ */
  const [allowedMenus, setAllowedMenus] = useState<string[] | null>([]);
  useEffect(() => setAllowedMenus(getAllowedMenus()), []);
  const kindLink = (kind: ItemKind, cat?: string) => {
    const l = cat ? KIND_SETTINGS_LINK.service : KIND_SETTINGS_LINK[kind];
    if (!l) return null;
    if (allowedMenus && !allowedMenus.includes(l.menu)) return null;
    return l.href;
  };
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [bookingId, setBookingId] = useState<string | undefined>(undefined);
  /** น้องที่มาจริงในนัดที่ดึงมาออกบิล — ใช้ตั้งชื่อน้องบนบิล (ไม่ใช่ตัวแรกของบ้าน) */
  const [bookingCats, setBookingCats] = useState<string[]>([]);
  const [showBookings, setShowBookings] = useState(false);

  const [customerId, setCustomerId] = useState("");
  const [search, setSearch] = useState("");
  const [, setShowList] = useState(false);

  const [promoId, setPromoId] = useState("");
  /**
   * โปรตอนเลือกลูกค้า — ลูกค้าใหม่: เลือกโปรลูกค้าใหม่ให้เอง · ลูกค้าเก่า: เริ่มที่ "ไม่ใช้โปร"
   * แล้วแค่เสนอโปรที่มีสิทธิ์ให้กดใช้
   */
  const [suggestedPromo, setSuggestedPromo] = useState<{ id: string; label: string } | null>(null);
  /** ลูกค้าใหม่ไหม (null = ยังไม่รู้) + โปรลูกค้าใหม่ที่เลือกให้อัตโนมัติ */
  const [newCustomerInfo, setNewCustomerInfo] = useState<{
    isNew: boolean;
    promoLabel?: string;
  } | null>(null);
  /** นัดที่กำลังออกบิล — ไม่นับเป็น "เคยมาแล้ว" ตอนดูว่าลูกค้าใหม่ไหม */
  const [billBookingIds, setBillBookingIds] = useState<string[]>([]);
  /** กันผลโปรที่โหลดช้ามาทับ หลังเปลี่ยนลูกค้า/เปิดบิลเดิมไปแล้ว */
  const promoPickSeq = useRef(0);
  /** โปรที่ลูกค้าคนนี้ใช้ไม่ได้ (เหตุผล) — เตือนตอนเลือกโปรเอง */
  const [promoBlocked, setPromoBlocked] = useState<Record<string, string>>({});
  useEffect(() => {
    setPromoBlocked({});
    if (!customerId) return;
    let alive = true;
    const ex = billBookingIds.length ? `&exclude=${encodeURIComponent(billBookingIds.join(","))}` : "";
    fetch(`/api/promos?blockedFor=${encodeURIComponent(customerId)}${ex}`)
      .then((r) => r.json())
      .then((d) => alive && setPromoBlocked(d.blocked || {}))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [customerId, billBookingIds]);
  const [discount, setDiscount] = useState("");
  /** คูปองที่เลือกใช้ในบิลนี้ — เลือกได้หลายใบ */
  const [couponIds, setCouponIds] = useState<string[]>([]);
  /** เพิ่มค่าเพื่อโหลดคูปอง/คอร์สของลูกค้าใหม่ (ลูกค้าคนเดิม แต่คูปองเพิ่งถูกใช้ไป) */
  const [walletReload, setWalletReload] = useState(0);
  /** รางวัลแลกแต้มที่เป็นส่วนลดเงิน — ว่าง = ร้านปิดแต้ม หรือไม่มีรางวัลแบบส่วนลด */
  const [pointRewards, setPointRewards] = useState<PointReward[]>([]);
  // อาบก่อนกลับที่เพิ่มหลังปิดบิลค่าห้อง → ออกบิลแยก (เปิดรายร้าน automation.bathSeparateBill)
  const [bathSepOn, setBathSepOn] = useState(false);
  // กันลืมใส่ค่าอาบน้ำในบิลห้องพัก (เปิดรายร้าน automation.bathBillCheck)
  const [bathCheckOn, setBathCheckOn] = useState(false);
  const [redeeming, setRedeeming] = useState("");
  /** บิลที่กำลังจะแลกแต้มเข้า (จากเมนู ⋯ ของบิล) */
  const [redeemFor, setRedeemFor] = useState<Invoice | null>(null);
  const [customerCoupons, setCustomerCoupons] = useState<
    { id: string; amount: number; reason: string; code: string }[]
  >([]);
  const [packageId, setPackageId] = useState("");
  const [customerPackages, setCustomerPackages] = useState<
    {
      id: string;
      name: string;
      totalUses: number;
      usedUses: number;
      unit?: "use" | "night";
      /** คอร์สคืนที่ผูกประเภทห้อง (แพ็กห้องรายเดือน) — หักได้เฉพาะห้องประเภทนี้ */
      roomType?: string;
      roomLabel?: string;
      /** คอร์สนับครั้งที่ผูกโปรแกรมอาบน้ำ — หักตามจำนวนตัวที่อาบโปรแกรมนี้ในบิล */
      groomProgram?: string;
      /** แพ็กห้องรายเดือนที่ยังจ่ายไม่ครบ — ยังใช้ไม่ได้ */
      locked?: boolean;
      outstanding?: number;
    }[]
  >([]);
  /** พนักงานกดเลือก/ยกเลิกคอร์สเองแล้ว — ไม่เลือกคอร์สห้องให้อัตโนมัติทับอีก */
  const [packageTouched, setPackageTouched] = useState(false);
  const [billDeposit, setBillDeposit] = useState("");
  const [billDepPct, setBillDepPct] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [invoiceBusy, setInvoiceBusy] = useState("");
  const [billFilter, setBillFilter] = useState<"all" | "pending" | "paid">("pending");
  const [pendingStage, setPendingStage] = useState<"all" | PendingStage>("all");
  const [billSearch, setBillSearch] = useState("");
  const [billSort, setBillSort] = useState<
    | "date-desc"
    | "date-asc"
    | "issued-desc"
    | "issued-asc"
    | "amount-desc"
    | "due-desc"
    | "name-asc"
  >("issued-desc");
  // กรองบิลรายเดือน — เปิดมาครั้งแรกเห็นเดือนปัจจุบันเลย ("" = ทุกเดือน)
  const [billMonth, setBillMonth] = useState("");
  // ตารางราคาโปรแกรมอาบน้ำ — ค่าเริ่มต้นของระบบ จนกว่า config จะโหลดเสร็จ (มีโปรแกรมที่ร้านเพิ่มเองด้วย)
  const [groomPrograms, setGroomPrograms] = useState<GroomProgram[]>(GROOM_PROGRAMS);
  const [groomSizeLabels, setGroomSizeLabels] = useState<Partial<Record<GroomSize, string>>>({});
  const [seasons, setSeasons] = useState<RoomSeasonConfig | null>(null);
  const [items, setItems] = useState<Item[]>([newGrooming()]);
  // มัดจำ % ที่ร้านตั้งไว้ (ตั้งค่า › การเงิน) — บิลที่มีห้องพักใช้ % ห้องพัก นอกนั้นใช้ % อาบน้ำ · ขึ้นเป็นปุ่ม ★
  const shopDepositPct = useMemo(() => {
    const dep = siteConfig.bookingDeposit;
    const stay = items.some((it) => it.kind === "room");
    return depositPercentFor(dep, stay ? "room" : "groom") || depositPercentFor(dep, stay ? "groom" : "room");
  }, [siteConfig.bookingDeposit, items]);
  const depositPctOptions = useMemo(
    () => [...new Set([10, 20, 30, 50, ...(shopDepositPct ? [shopDepositPct] : [])])].sort((a, b) => a - b),
    [shopDepositPct]
  );
  // ขายเร็ว ไม่ระบุลูกค้า — ใช้ลูกค้าโครง "ลูกค้าหน้าร้าน" แทน (สำหรับขายสินค้าล้วนๆ ไม่มีนัด)
  const [quickSale, setQuickSale] = useState(false);
  const [products, setProducts] = useState<
    { id: string; name: string; category: string; price: number; imageUrl?: string; stockCount: number }[]
  >([]);
  const [showProductPicker, setShowProductPicker] = useState(false);
  const [productTab, setProductTab] = useState("ทั้งหมด");
  // ส่วนลดกรอกได้ทั้งบาทและเปอร์เซ็นต์ — ร้านคิดโปรเป็น % บ่อย จะได้ไม่ต้องกดเครื่องคิดเลขเอง
  const [discountMode, setDiscountMode] = useState<"baht" | "percent">("baht");
  /**
   * แก้บิลเก่าที่ใช้โปรลดเฉพาะรายการ — ส่วนลดโหลดกลับมาอยู่ในแต่ละรายการแล้ว
   * ยังไม่คิดโปรซ้ำจนกว่าจะเปลี่ยนโปร
   */
  const [lineFromEdit, setLineFromEdit] = useState(false);
  const [creating, setCreating] = useState(false);
  const [pay, setPay] = useState({ bankName: "", accountNumber: "", accountName: "" });
  const [shopName, setShopName] = useState("");
  const [billMsg, setBillMsg] = useState({
    summaryBookingTitle: "สรุปการจอง",
    summaryDepositTitle: "แจ้งมัดจำ",
    summaryFullTitle: "แจ้งยอดชำระ",
    summaryClosing: "",
  });
  const [copied, setCopied] = useState(false);
  const [sending, setSending] = useState(false);
  // UI ล้วน: สรุปแบบไหนที่จะก๊อป/ส่ง · บิลที่เปิดแผ่นรับชำระ · บิลที่เปิดแผ่นส่ง LINE
  const [summaryMode, setSummaryMode] = useState<"booking" | "deposit" | "full">("booking");
  const [payFor, setPayFor] = useState<Invoice | null>(null);
  /** วันที่ออกบิลในฟอร์ม — "" = วันนี้ (วันที่กดออกบิล) */
  const [issueDate, setIssueDate] = useState("");
  /** บิลที่กำลังเปลี่ยนวันที่ (เมนู "เปลี่ยนวันที่บิล") */
  const [dateFor, setDateFor] = useState<{ inv: Invoice; date: string } | null>(null);
  // แผ่นรับมัดจำ/บางส่วน — ใส่ยอด แล้วเลือก โอน/เงินสด แยกปุ่ม (เดิมใช้ prompt+confirm ที่ "ยกเลิก" = โอน)
  const [partialFor, setPartialFor] = useState<Invoice | null>(null);
  const [partialAmt, setPartialAmt] = useState("");
  const [sendFor, setSendFor] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [c, p, i, cfg, b] = await Promise.all([
      fetch("/api/customers"),
      fetch("/api/promos?active=1"),
      fetch("/api/invoices"),
      fetch("/api/config"),
      fetch("/api/bookings"),
    ]);
    // parse ทั้งหมดก่อน แล้วค่อย setState (rooms ก่อน bookings) — กัน auto-pick
    // จาก URL รันก่อนห้องโหลดเสร็จ (ไม่งั้นราคาห้องออกมา 0)
    const [cj, pj, ij, cfgj, bj] = await Promise.all([
      c.json(),
      p.json(),
      i.json(),
      cfg.json(),
      b.json(),
    ]);
    const config = cfgj.config;
    // ราคาอาบน้ำ/นวดของสาขา: เปิดบิลจากนัด = สาขาของนัดนั้น · ไม่งั้น = สาขาที่เลือกดูอยู่ (ทุกสาขา = ราคากลาง)
    const urlBookingId = new URLSearchParams(window.location.search).get("bookingId");
    const urlBooking = urlBookingId
      ? ((bj.bookings || []) as { id: string; branchId?: string }[]).find((x) => x.id === urlBookingId)
      : undefined;
    const priceCfg = config
      ? configForBranch(config, knownBranchId(config, urlBooking?.branchId || readBranchCookie()))
      : config;
    setCustomers(cj.customers || []);
    setPromos(pj.promos || []);
    setInvoices(ij.invoices || []);
    setBathSepOn(config?.automation?.bathSeparateBill === true);
    setBathCheckOn(config?.automation?.bathBillCheck === true);
    setCreditAnyOn(config?.automation?.creditAnyAmount === true);
    const nightly = (config?.rooms || []).map(
      (r: { id: string; name: string; price: number } & Parameters<typeof roomPricing>[0]) => ({
        id: r.id,
        label: `ห้อง ${r.name}`,
        amount: r.price,
        pricing: roomPricing(r),
      })
    );
    // Day Care ของทุกห้อง — % ของราคาห้องตามที่ร้านตั้ง (ค่าน้องตัวที่เกินก็คิด % เดียวกัน) ต่อท้ายรายการห้องพัก
    const daily = nightly.map((r: (typeof nightly)[number]) => ({
      id: r.id,
      label: dayCareLabel(r.label),
      amount: dayCarePrice(r.amount, dayCarePercent(config)),
      pricing: { ...r.pricing, extraPrice: dayCarePrice(r.pricing.extraPrice, dayCarePercent(config)) },
      dayCare: true,
    }));
    setRooms([...nightly, ...daily]);
    // เปิดบริการนวด = โปรแกรมนวดเลือกในบิลได้ด้วย (ร้านยังไม่ตั้งราคานวดเอง ใช้ราคาตัวอย่าง)
    const ownProgs = isFeatureOn(config, "massage")
      ? allServicePrograms(priceCfg?.groomPricePrograms)
      : resolveGroomPrograms(priceCfg?.groomPricePrograms);
    // ต่อท้ายด้วยโปรแกรมที่มีเฉพาะสาขาอื่น — บิล/นัดเก่าของสาขานั้นยังหาชื่อและราคาเจอ
    const ownIds = new Set(ownProgs.map((x) => x.id));
    const progs = [...ownProgs, ...lookupGroomPrograms(config).filter((x) => !ownIds.has(x.id))];
    setGroomPrograms(progs);
    // รายการอาบน้ำที่สร้างไว้ก่อนโหลดค่าร้านเสร็จ ใช้โปรแกรม/พันธุ์ตั้งต้นของระบบ (ร้านแมว)
    // — ถ้าไม่ตรงกับของร้าน เปลี่ยนเป็นตัวแรกของร้าน (ร้านหมาเคยเห็น "แมวไทย" ในบิล)
    setItems((cur) =>
      cur.map((it) => {
        if (it.kind !== "grooming") return it;
        const prog = progs.find((x) => x.id === it.program) || progs[0];
        if (prog.id === it.program && prog.breeds.some((x) => x.breed === it.breed)) return it;
        return { ...it, program: prog.id, breed: prog.breeds[0].breed };
      })
    );
    setGroomSizeLabels(config?.groomSizeLabels || {});
    setSeasons(normalizeRoomSeasons(config?.roomSeasons));
    if (config?.payment) setPay(config.payment);
    setPointRewards(
      config && isFeatureOn(config, "points")
        ? ((config.pointsRewards || []) as { id: string; points: number; reward: { th: string; en: string }; discount?: number }[])
            .map((r) => ({ id: r.id, points: r.points, name: r.reward?.th || "", value: rewardDiscountBaht(r) }))
            .filter((r) => r.value > 0 && r.points > 0)
            .sort((a, b) => a.points - b.points)
        : []
    );
    if (config?.business?.name) setShopName(config.business.name);
    if (config?.billing) setBillMsg(config.billing);
    if (config?.options?.servicePresets?.length) setServicePresets(config.options.servicePresets);
    if (config?.options?.freebies?.length) setFreebiePresets(config.options.freebies);
    setBillCategories((config?.options?.billCategories || []).filter((c: BillCategory) => c?.name));
    // ดึงจากนัดเฉพาะที่ยังไม่จบ — เสร็จสิ้น/ยกเลิก/ไม่มา ไม่ควรโผล่ให้ออกบิลซ้ำอีก
    // (บิลที่ออกไปแล้วตัดออกด้วย paidForGroup ด้านล่าง)
    const ACTIVE_STATUSES = new Set(["pending", "confirmed", "ready"]);
    setBookings(
      (bj.bookings || []).filter((x: Booking) => ACTIVE_STATUSES.has(x.status))
    );
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // โหลดสินค้าหน้าร้านตอนเปิดตัวเลือกครั้งแรกเท่านั้น (ไม่ใช่ทุกบิล) — ยอดขายส่วนใหญ่ไม่มีสินค้า
  useEffect(() => {
    if (!showProductPicker) return;
    // สินค้าชุดเดียวกับ POS (ขายหน้าร้าน) — สินค้าที่ไม่นับสต็อกถือว่ามีของเสมอ
    fetch("/api/pos/products")
      .then((r) => r.json())
      .then((d) =>
        setProducts(
          ((d.products || []) as { id: string; name: string; category?: string; price: number; imageUrl?: string; stock: number; trackStock: boolean }[]).map((p) => ({
            id: p.id,
            name: p.name,
            category: p.category || "",
            price: p.price,
            imageUrl: p.imageUrl,
            stockCount: p.trackStock ? p.stock : Number.POSITIVE_INFINITY,
          }))
        )
      )
      .catch(() => {});
  }, [showProductPicker]);
  // มาจากปุ่ม "คิดเงิน" (หน้าแรก/แถบล่าง, ?view=pending) → เปิดที่บิลรอชำระทั้งหมด พร้อมกดรับชำระ
  const showPendingBills = useCallback(() => {
    setBillFilter("pending");
    setPendingStage("all");
    requestAnimationFrame(() =>
      document.getElementById("bills")?.scrollIntoView({ behavior: "smooth", block: "start" })
    );
  }, []);
  // มาจากประวัติรายตัวในหน้าลูกค้า (?bill=<เลขบิล>) — รายการที่มาจากบิลอย่างเดียว → เปิดรายการบิลแล้วค้นเลขบิลนั้น
  const jumpedToBill = useRef(false);
  useEffect(() => {
    if (jumpedToBill.current || invoices.length === 0) return;
    const billId = new URLSearchParams(window.location.search).get("bill");
    if (!billId) return;
    jumpedToBill.current = true;
    setBillFilter("all");
    setBillMonth("");
    setBillSearch(billId);
    requestAnimationFrame(() =>
      document.getElementById("bills")?.scrollIntoView({ behavior: "smooth", block: "start" })
    );
  }, [invoices]);
  const jumpedToBills = useRef(false);
  useEffect(() => {
    if (jumpedToBills.current || invoices.length === 0) return;
    if (new URLSearchParams(window.location.search).get("view") !== "pending") return;
    jumpedToBills.current = true;
    showPendingBills();
  }, [invoices, showPendingBills]);
  useEffect(() => {
    window.addEventListener("petflow:show-pending-bills", showPendingBills);
    return () => window.removeEventListener("petflow:show-pending-bills", showPendingBills);
  }, [showPendingBills]);

  // ดึงนัดจาก URL อัตโนมัติ (มาจากปุ่ม "ออกบิล" ในตารางนัด) — ทำครั้งเดียว
  const autoPicked = useRef(false);
  useEffect(() => {
    if (autoPicked.current || bookings.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const bId = params.get("bookingId");
    if (!bId) return;
    const bk = bookings.find((b) => b.id === bId);
    if (!bk) return;
    // กดปุ่ม "ออกบิล" จากตารางนัดส่งมาแค่ id เดียว — ดึงทั้งบ้านมาด้วย
    // (กดจากนัดอาบน้ำก่อนกลับ ก็ได้บิลเดียวกับค่าห้อง)
    const sep = bathSepOn ? separateBathIds(bookings, invoices) : undefined;
    const group = groupForBilling(bookings, sep).find((g) => g.some((x) => x.id === bId));
    // นัดห้องพัก ต้องรอ rooms โหลดก่อน ไม่งั้น match ราคาไม่เจอ → ยอด 0
    if ((group || [bk]).some((x) => x.service === "room") && rooms.length === 0) return;
    autoPicked.current = true;
    pickBooking(group || [bk]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookings, rooms]);

  const selected = customers.find((c) => c.id === customerId);
  const seasonOn = seasonsActive(seasons);
  /**
   * ราคากลางต่อคืนของบรรทัดห้อง — ร้านที่เปิดราคาตามฤดู: คิดตาม Low/High (น้ำหนักน้อง หรือประเภทห้อง)
   * ไม่เปิด/Day Care/ไม่รู้ฤดู = ราคาห้อง + ค่าตัวที่เกินแบบเดิม
   */
  const stdRoomPrice = (
    r: (typeof rooms)[number],
    names: string[],
    season: Season | undefined,
    cust: Customer | undefined = selected
  ): number => {
    const n = Math.max(1, names.length);
    if (!season || r.dayCare || !seasonsActive(seasons)) return roomNightPrice(r.amount, r.pricing, n);
    const weights = (names.length ? names : [""]).map(
      (nm) => (nm ? cust?.cats.find((c) => catKey(c.name) === catKey(nm))?.weightKg : undefined) ??
        (cust?.cats.length === 1 ? cust.cats[0].weightKg : undefined)
    );
    return seasonalNightPrice({ cfg: seasons, season, roomPrice: r.amount, pricing: r.pricing, weights });
  };

  // โหลดคูปอง + คอร์สที่ใช้ได้ของลูกค้าที่เลือก
  useEffect(() => {
    setCouponIds([]);
    setPackageId("");
    setPackageTouched(false);
    if (!customerId) {
      setCustomerCoupons([]);
      setCustomerPackages([]);
      return;
    }
    let alive = true;
    fetch(`/api/coupons?customerId=${customerId}&active=1`)
      .then((r) => r.json())
      .then((d) => {
        if (alive) setCustomerCoupons(d.coupons || []);
      })
      .catch(() => {});
    fetch(`/api/packages?customerId=${customerId}&active=1`)
      .then((r) => r.json())
      .then((d) => {
        if (alive) setCustomerPackages(d.packages || []);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [customerId, walletReload]);

  // บ้านเดียวกัน + นัดเดียวกัน = 1 รายการในลิสต์ ออกบิลใบเดียว
  //
  // บิลของบ้านรวมผูกกับ "นัดตัวแรก" ตัวเดียว ถ้าตัดทั้งกลุ่มเมื่อเจอบิลที่จ่ายแล้ว
  // บ้านที่ออกบิลไปแค่บางตัว (พนักงานลบบางแถวออก) จะหายทั้งกลุ่ม อีกหลายตัวออกบิลไม่ได้เลย
  // จึงดูจาก "ชื่อน้องที่ถูกออกบิลไปแล้ว" แทน แล้วเหลือเฉพาะตัวที่ยังไม่ได้ออกบิล
  const bookingGroups = unbilledBookingGroups(
    bookings,
    invoices,
    bathSepOn ? separateBathIds(bookings, invoices) : undefined
  )
    // เรียงตามวันนัด ไม่ใช่วันที่กดจอง: วันนี้/ที่ผ่านมาแล้ว (ใกล้วันนี้ก่อน) ขึ้นบนสุด
    // เพราะเป็นนัดที่ต้องคิดเงินตอนนี้ ตามด้วยนัดล่วงหน้า (ใกล้สุดก่อน)
    .sort((a, b) => {
      const today = bangkokToday();
      const key = (g: Booking[]) => `${g[0].checkin || g[0].date || ""} ${g[0].time || ""}`;
      const ka = key(a);
      const kb = key(b);
      const aDue = ka.slice(0, 10) <= today;
      const bDue = kb.slice(0, 10) <= today;
      if (aDue !== bDue) return aDue ? -1 : 1;
      return aDue ? kb.localeCompare(ka) : ka.localeCompare(kb);
    });
  // โปรลดเฉพาะรายการ / แถมคืนฟรี = โปรในรายการโปรที่มี billRule — ลดทีละรายการ ไม่ลดทั้งบิล
  const linePromo = lineFromEdit ? undefined : promoAsLinePromo(promos.find((p) => p.id === promoId));
  // โปรที่ตั้งขั้นต่ำไว้ (เช่น พัก 30 คืนขึ้นไป) ลดให้เฉพาะบิลที่พักถึง
  const linePromoOk = linePromoQualifies(items, linePromo);
  const lines = items.map((it) =>
    computeLine(withLinePromo(it, linePromoOk ? linePromo : undefined), groomPrograms, groomSizeLabels)
  );
  /** ยอดที่โปรลดเฉพาะรายการลดให้ในบิลนี้ (ไม่นับรายการที่ใส่ส่วนลดเองไว้) */
  const linePromoOff = lines.reduce(
    (sum, l, i) =>
      sum + ((items[i].discount || 0) > 0 || !l.discountName ? 0 : l.unitAmount * l.qty - l.amount),
    0
  );
  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const selectedPromo = promos.find((p) => p.id === promoId);
  // เลือกโปรเองได้ทุกตัว แต่เตือนถ้าลูกค้าไม่เข้าเงื่อนไข (ระบบเช็คจากกลุ่มลูกค้า/ลูกค้าใหม่/ใช้ไปแล้ว
  // ส่วนเงื่อนไขที่เขียนในชื่อโปร เช่น "พัก 7 คืนขึ้นไป" เทียบกับจำนวนคืนในบิล)
  const promoMinNights = Number(selectedPromo?.title.th.match(/(\d+)\s*คืนขึ้นไป/)?.[1] || 0);
  const billNights = items.reduce(
    (n, it) =>
      n +
      (it.kind === "room" && !isDayCareLabel(it.roomLabel)
        ? Math.max(1, it.nights || 1)
        : it.roomLine
          ? Math.max(1, it.qty || 1)
          : 0),
    0
  );
  const promoWarning = !selectedPromo
    ? ""
    : promoBlocked[selectedPromo.id]
      ? promoBlocked[selectedPromo.id]
      : promoMinNights > 0 && billNights < promoMinNights
        ? `บิลนี้พัก ${billNights} คืน — โปรนี้ต้องพัก ${promoMinNights} คืนขึ้นไป`
        : "";
  const promoDiscount = selectedPromo && !promoAsLinePromo(selectedPromo)
    ? Math.min(
        subtotal,
        Math.max(
          selectedPromo.discountPercent
            ? Math.round((subtotal * selectedPromo.discountPercent) / 100)
            : 0,
          selectedPromo.discountAmount || 0
        )
      )
    : 0;
  const discountInput = Math.max(0, Number(discount) || 0);
  const manualDiscount =
    discountMode === "percent"
      ? // คิด % จากยอดรวมหลังหักโปรแล้ว และไม่ให้เกินยอดที่เหลือ
        Math.min(
          Math.max(0, subtotal - promoDiscount),
          Math.round(((subtotal - promoDiscount) * Math.min(100, discountInput)) / 100)
        )
      : discountInput;
  const couponAmount = customerCoupons
    .filter((c) => couponIds.includes(c.id))
    .reduce((s, c) => s + (c.amount || 0), 0);

  const pickedPackage = customerPackages.find((p) => p.id === packageId);
  const packageLeft = pickedPackage
    ? pickedPackage.totalUses - pickedPackage.usedUses
    : 0;
  /**
   * คอร์สแบบคืน: หักตามจำนวนคืนที่พักจริง แล้วคลุมเฉพาะค่าห้องของคืนที่หักได้
   * (ค่าอาบน้ำ/ของเสริมในบิลเดียวกันยังต้องจ่าย) ถ้าคืนที่เหลือไม่พอ
   * จะคลุมเท่าที่เหลือ แล้วส่วนที่เกินลูกค้าจ่ายเพิ่มตามปกติ
   */
  // คอร์สผูกประเภทห้อง → นับเฉพาะบรรทัดห้องประเภทนั้น (หักตามห้องที่พักจริง)
  const lineMatchesRoom = (
    it: Item | undefined,
    pk?: { roomType?: string; roomLabel?: string }
  ) => {
    if (!it || it.kind !== "room") return false;
    // คอร์สคืนไม่หัก Day Care (ไม่ได้ค้างคืน)
    if (isDayCareLabel(it.roomLabel)) return false;
    if (!pk?.roomType) return true;
    const rid = rooms.find((r) => r.label === it.roomLabel)?.id;
    return rid === pk.roomType || (!!pk.roomLabel && it.roomLabel === pk.roomLabel);
  };
  const roomLines = lines
    .map((l, i) => ({ ...l, kind: items[i]?.kind, match: lineMatchesRoom(items[i], pickedPackage) }))
    .filter((l) => l.kind === "room" && l.match);
  const billHasRoom = items.some((it) => it.kind === "room" && !isDayCareLabel(it.roomLabel));
  const nightsOnBill = roomLines.reduce((n, l) => n + Math.max(1, l.qty || 1), 0);
  const nightsToUse =
    pickedPackage?.unit === "night" ? Math.min(packageLeft, nightsOnBill) : 0;
  const nightsCover = (() => {
    if (!nightsToUse) return 0;
    let left = nightsToUse;
    let covered = 0;
    for (const l of roomLines) {
      if (left <= 0) break;
      const take = Math.min(left, Math.max(1, l.qty || 1));
      covered += take * (l.unitAmount || 0);
      left -= take;
    }
    return covered;
  })();

  /**
   * คอร์สนับครั้งผูกโปรแกรม: หักตามจำนวนตัว (qty) ที่อาบโปรแกรมนั้นในบิล
   * บ้านมา 2 ตัวอาบโปรแกรมเดียวกัน = หัก 2 ครั้ง · คลุมเฉพาะค่าโปรแกรมนั้น
   * โปรแกรมอื่น/ห้องพัก/ของเสริมในบิลเดียวกันยังคิดตามปกติ
   */
  const groomLinesOf = (pk?: { groomProgram?: string }) =>
    pk?.groomProgram
      ? lines.filter(
          (_, i) => items[i]?.kind === "grooming" && items[i]?.program === pk.groomProgram
        )
      : [];
  const programLines = groomLinesOf(pickedPackage);
  const programUsesOnBill = programLines.reduce((n, l) => n + Math.max(1, l.qty || 1), 0);
  const programUsesToUse = pickedPackage?.groomProgram
    ? Math.min(packageLeft, programUsesOnBill)
    : 0;
  const programCover = (() => {
    let left = programUsesToUse;
    let covered = 0;
    for (const l of programLines) {
      if (left <= 0) break;
      const take = Math.min(left, Math.max(1, l.qty || 1));
      covered += take * (l.unitAmount || 0);
      left -= take;
    }
    return covered;
  })();
  /** หน่วยที่จะหักจากคอร์สในบิลนี้ (คืน หรือ ครั้งของโปรแกรม) — ไม่ระบุ = 1 แบบเดิม */
  const packageUnitsToUse = nightsToUse || programUsesToUse;

  // ลูกค้ามีแพ็กห้องรายเดือนตรงกับห้องในบิล → เลือกคอร์สให้เลย (แบบ Member ที่หักอัตโนมัติ)
  // ถ้ามีหลายห้องในบิล เลือกคอร์สที่คลุมคืนได้มากสุด · พนักงานกดยกเลิกได้ ไม่เลือกทับอีก
  const autoRoomPackageId = (() => {
    if (packageTouched || packageId || editingId) return "";
    let best = "";
    let bestNights = 0;
    for (const pk of customerPackages) {
      if (pk.locked) continue;
      const isRoomPack = pk.unit === "night" && !!pk.roomType;
      // คอร์สอาบน้ำที่ผูกโปรแกรม เลือกให้อัตโนมัติด้วย (หักตามตัวที่อาบโปรแกรมนั้น)
      const isProgramPack = pk.unit !== "night" && !!pk.groomProgram;
      if (!isRoomPack && !isProgramPack) continue;
      const left = pk.totalUses - pk.usedUses;
      const onBill = isRoomPack
        ? items
            .filter((it) => lineMatchesRoom(it, pk))
            .reduce((n, it) => n + Math.max(1, it.nights || 1), 0)
        : items
            .filter((it) => it.kind === "grooming" && it.program === pk.groomProgram)
            .reduce((n, it) => n + Math.max(1, Math.round(it.qty || 1)), 0);
      const n = Math.min(left, onBill);
      if (n > bestNights) {
        best = pk.id;
        bestNights = n;
      }
    }
    return best;
  })();
  useEffect(() => {
    if (autoRoomPackageId) setPackageId(autoRoomPackageId);
  }, [autoRoomPackageId]);

  // แก้บิลที่หักคอร์สไปแล้ว — ไม่ให้เลือกคอร์สซ้ำ (ส่วนที่คอร์สคลุมอยู่ในส่วนลดที่โหลดมาแล้ว)
  const editingHasPackage = !!editingId && !!invoices.find((i) => i.id === editingId)?.packageId;
  // คอร์สนับครั้ง: หัก 1 ครั้ง → คลุมยอดที่เหลือทั้งบิลให้เป็น 0 (จ่ายไปแล้วตอนซื้อคอร์ส)
  const packageCovers = !packageId
    ? 0
    : pickedPackage?.unit === "night"
      ? Math.min(nightsCover, Math.max(0, subtotal - promoDiscount - manualDiscount - couponAmount))
      : pickedPackage?.groomProgram
        ? Math.min(programCover, Math.max(0, subtotal - promoDiscount - manualDiscount - couponAmount))
        : Math.max(0, subtotal - promoDiscount - manualDiscount - couponAmount);
  const total = Math.max(
    0,
    subtotal - promoDiscount - manualDiscount - couponAmount - packageCovers
  );
  // มัดจำของบิลนี้ (กรอกในฟอร์ม) → คงเหลือ = ยอดสุทธิ − มัดจำ
  const depositAmount = Math.min(total, Math.max(0, Number(billDeposit) || 0));
  const remaining = Math.max(0, total - depositAmount);

  const buildSummary = (mode: "booking" | "deposit" | "full") => {
    const catName = selected?.cats[0]?.name || "น้อง";
    const L: string[] = [];
    L.push(`🐾 ${shopName}`);
    L.push(
      mode === "deposit"
        ? billMsg.summaryDepositTitle
        : mode === "full"
          ? billMsg.summaryFullTitle
          : billMsg.summaryBookingTitle
    );
    L.push("");
    if (selected) L.push(`ลูกค้า: ${selected.name} · 🐾 ${catName}`);
    L.push("— รายการ —");
    for (const l of lines) {
      if (!l.label.trim()) continue;
      L.push(`• ${l.label}${l.amount > 0 ? ` — ${l.amount.toLocaleString()} บาท` : ""}`);
    }
    if (promoDiscount + manualDiscount > 0)
      L.push(`ส่วนลด: -${(promoDiscount + manualDiscount).toLocaleString()} บาท`);
    L.push(`ยอดสุทธิ: ${total.toLocaleString()} บาท`);
    if (mode === "deposit" && depositAmount > 0) {
      L.push(`มัดจำที่ต้องโอน: ${depositAmount.toLocaleString()} บาท`);
      L.push(`ยอดคงเหลือ (ชำระก่อนเข้าพัก): ${remaining.toLocaleString()} บาท`);
    }
    if (mode === "full") L.push(`ยอดที่ต้องโอน: ${total.toLocaleString()} บาท`);
    if (mode !== "booking" && pay.accountNumber) {
      L.push("");
      L.push("— โอนเงิน —");
      L.push(pay.bankName);
      L.push(`เลขบัญชี: ${pay.accountNumber}`);
      L.push(`ชื่อบัญชี: ${pay.accountName}`);
    }
    return L.join("\n");
  };

  const buildSummaryPayload = (mode: "booking" | "deposit" | "full") => {
    const catName = selected?.cats[0]?.name || "น้อง";
    const title =
      mode === "deposit"
        ? billMsg.summaryDepositTitle
        : mode === "full"
          ? billMsg.summaryFullTitle
          : billMsg.summaryBookingTitle;
    const bk = bookings.find((b) => b.id === bookingId);
    const scheduleText = scheduleLabelFor(bk) || undefined;
    return {
      mode,
      title,
      closing: "",
      customerName: selected?.name || "",
      catName,
      scheduleText,
      items: lines
        .filter((l) => l.label.trim())
        .map((l) => ({ label: l.label, amount: l.amount })),
      subtotal,
      discount: promoDiscount + manualDiscount,
      total,
      deposit: mode === "deposit" ? depositAmount : 0,
      remaining: mode === "deposit" ? remaining : 0,
      bankName: pay.bankName,
      accountNumber: pay.accountNumber,
      accountName: pay.accountName,
    };
  };

  // ส่งสรุปจากหน้าคิดเงิน: ขอพรีวิวก่อนเสมอ → กดยืนยันในพรีวิวถึงส่งจริง
  // ref กันกดรัว (state ยังไม่ทันอัปเดต ปุ่มยังไม่ disabled → ส่งซ้ำ 2 ใบ)
  const summaryBusy = useRef(false);
  const [summaryPreview, setSummaryPreview] = useState<{
    lineUserId: string;
    summary: ReturnType<typeof buildSummaryPayload>;
    messages: Record<string, unknown>[];
  } | null>(null);
  const sendSummaryLine = async (mode: "booking" | "deposit" | "full") => {
    if (!selected || summaryBusy.current) return;
    if (!selected.lineUserId) return toast("ลูกค้ายังไม่ได้ผูก LINE — ส่งไม่ได้", "error");
    summaryBusy.current = true;
    setSending(true);
    try {
      const summary = buildSummaryPayload(mode);
      const res = await fetch("/api/line/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lineUserId: selected.lineUserId, summary, preview: true }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(d.preview)) {
        setSummaryPreview({ lineUserId: selected.lineUserId, summary, messages: d.preview });
      } else {
        toast("โหลดตัวอย่างไม่สำเร็จ", "error");
      }
    } finally {
      summaryBusy.current = false;
      setSending(false);
    }
  };
  const confirmSummarySend = async () => {
    if (!summaryPreview || summaryBusy.current) return;
    summaryBusy.current = true;
    setSending(true);
    try {
      const res = await fetch("/api/line/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lineUserId: summaryPreview.lineUserId, summary: summaryPreview.summary }),
      });
      toast(res.ok ? "ส่งการ์ดเข้า LINE ลูกค้าแล้ว 📨" : "ส่งไม่สำเร็จ", res.ok ? "success" : "error");
      if (res.ok) setSummaryPreview(null);
    } finally {
      summaryBusy.current = false;
      setSending(false);
    }
  };

  const copySummary = async (mode: "booking" | "deposit" | "full") => {
    try {
      await copyText(buildSummary(mode));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast("ก๊อปไม่สำเร็จ", "error");
    }
  };

  const filtered =
    search.trim().length === 0
      ? customers.slice(0, 8)
      : customers
          .filter((c) => {
            const q = search.toLowerCase();
            return (
              c.name.toLowerCase().includes(q) ||
              (c.phone || "").includes(q) ||
              c.cats.some((cat) => cat.name.toLowerCase().includes(q))
            );
          })
          .slice(0, 8);

  const pickCustomer = async (c: Customer, bookingIds: string[] = []) => {
    setCustomerId(c.id);
    // บรรทัดอาบน้ำเริ่มต้นที่ยังไม่มีใครแตะ → เลือกขน/ไซส์ตามน้อง (บ้านที่มีตัวเดียว)
    setItems((prev) => {
      const first = prev[0];
      const def = newGrooming(undefined, groomPrograms);
      const untouched =
        prev.length === 1 &&
        first.kind === "grooming" &&
        !first.catName &&
        first.priceOverride === undefined &&
        first.program === def.program &&
        first.breed === def.breed &&
        first.size === def.size;
      return untouched ? [prefillGroom(first, c)] : prev;
    });
    setSearch(c.name);
    setShowList(false);
    setPromoId("");
    setSuggestedPromo(null);
    setNewCustomerInfo(null);
    setBillBookingIds(bookingIds);
    const seq = ++promoPickSeq.current;
    // ค่ารับ-ส่งที่ใส่ไว้ก่อนเลือกลูกค้า → เปลี่ยนเป็นราคาต่อเที่ยวที่ลูกค้าคนนี้จ่ายครั้งล่าสุด
    const lastTrip = lastTransportPrice(invoices, c.id);
    if (lastTrip) {
      setItems((prev) =>
        prev.map((it) =>
          it.kind === "service" && isTransportLabel(it.label)
            ? { ...it, amount: lastTrip.unitAmount }
            : it
        )
      );
    }
    try {
      const ex = bookingIds.length ? `&exclude=${encodeURIComponent(bookingIds.join(","))}` : "";
      const res = await fetch(`/api/promos?autoFor=${c.id}&subtotal=${subtotal}${ex}`);
      const { promo, newCustomer, newCustomerPromo } = await res.json();
      if (seq !== promoPickSeq.current) return;
      // ลูกค้าใหม่ → ใส่โปรลูกค้าใหม่ให้เลย (เช่น ลด 5%) พร้อมป้ายบอกใต้ช่องโปร
      // ลูกค้าเก่า → "ไม่ใช้โปร" แล้วแค่เสนอโปรที่มีสิทธิ์ให้กดใช้เอง
      if (newCustomer && newCustomerPromo) {
        setPromoId(newCustomerPromo.id);
        setNewCustomerInfo({ isNew: true, promoLabel: newCustomerPromo.label });
      } else {
        setNewCustomerInfo({ isNew: Boolean(newCustomer) });
        if (promo) setSuggestedPromo({ id: promo.id, label: promo.label });
      }
    } catch {
      /* ไม่มีโปรก็ข้าม */
    }
  };

  const clearCustomer = () => {
    setCustomerId("");
    setSearch("");
    setPromoId("");
    setSuggestedPromo(null);
    promoPickSeq.current++;
    setNewCustomerInfo(null);
    setBillBookingIds([]);
    setBookingId(undefined);
    setBookingCats([]);
    setShowList(true);
  };

  const nightsBetween = (ci?: string, co?: string) => {
    if (!ci || !co) return 1;
    const a = new Date(ci).getTime();
    const b = new Date(co).getTime();
    const n = Math.round((b - a) / 86400000);
    return n > 0 ? n : 1;
  };

  /**
   * ดึงนัดมาออกบิล — บ้านเดียวกัน วันเดียวกัน ออกเป็นบิลใบเดียว
   * (แมวแต่ละตัวเป็นคนละแถวในระบบ แต่เจ้าของคนเดียว จ่ายทีเดียว)
   */
  const pickBooking = async (group: Booking[]) => {
    const bk = group[0];
    setBookingId(bk.id);
    setBookingCats(Array.from(new Set(group.map((g) => g.catName).filter(Boolean))));
    setShowBookings(false);
    const cust = customers.find((c) => c.id === bk.customerId);
    if (cust) await pickCustomer(cust, group.map((g) => g.id));
    else setSearch(bk.customerName);

    // นัดนี้เคยออกบิลไปแล้วหรือยัง — 1 นัดออกได้แค่ 1 บิลเท่านั้น
    // มีบิลค้างอยู่แล้ว → เปิดมาแก้ไขบิลเดิมแทนสร้างซ้ำ, จ่ายจบแล้ว → ห้ามออกซ้ำ
    // เช็คทุกตัวในกลุ่ม เพราะบิลเก่าอาจผูกกับตัวไหนก็ได้
    const ids = new Set(group.map((g) => g.id));
    const matches = invoices.filter((i) => i.bookingId && ids.has(i.bookingId));
    const existing = matches.find((i) => i.status !== "paid") || matches[0];
    if (existing) {
      if (existing.status === "paid") {
        toast(
          "นัดนี้ออกบิลและชำระแล้ว — ถ้าลูกค้าอยู่ต่อ ให้แก้ \"วันออก\" ที่นัด ระบบจะออกบิลพักต่อเฉพาะคืนที่เพิ่มให้เอง",
          "error"
        );
        return;
      }
      toast("นัดนี้มีบิลค้างอยู่แล้ว — เปิดมาแก้ไขบิลเดิมให้แทน", "info");
      editInvoice(existing);
      return;
    }

    // ตั้งชื่อน้องให้แต่ละบรรทัดเมื่อมาหลายตัว จะได้รู้ว่าตัวไหนใช้บริการอะไร
    const many = new Set(group.map((g) => g.catName)).size > 1;
    // อาบน้ำก่อนกลับ = อยู่ในกลุ่มเดียวกับการเข้าพัก → บิลเดียว: บรรทัดห้อง + บรรทัดอาบน้ำ
    const groomLines = (list: Booking[]): Item[] =>
      list.map((g) =>
        prefillGroom(
          { ...newGrooming(g.groomProgram, groomPrograms), catName: many ? g.catName : undefined },
          cust,
          g.catName,
          !!g.groomProgram
        )
      );
    const stayPart = group.filter((g) => g.service === "room");
    if (stayPart.length > 0) {
      // คิดค่าห้องเป็นรายห้อง ไม่ใช่รายตัว: น้องที่อยู่ห้องเดียวกันรวมเป็นบรรทัดเดียว
      // ห้องที่ล็อกเลขไว้ = ห้องตามเลขนั้น · ไม่ได้ล็อก = จัดเต็มห้องละ cap ตัวตามที่ระบบจัดห้องทำ
      // ย้ายห้องกลางทาง = แตกเป็นช่วงละห้อง แต่ละช่วงเป็นบรรทัดค่าห้องของตัวเอง
      const units = new Map<string, Booking[]>();
      for (const g of expandBySegments(stayPart)) {
        // วันเข้า/ออกต่างกัน (บ้านเดียวกันแต่ต่อคืนไม่เท่ากัน) = คนละบรรทัด คืนของใครของมัน
        const k = `${g.checkin || ""}|${g.checkout || ""}|${g.room || ""}#${g.roomUnit ?? "auto"}`;
        units.set(k, [...(units.get(k) || []), g]);
      }
      const lines: Booking[][] = [];
      for (const [k, cats] of units) {
        const matched = rooms.find((r) => cats[0].room && r.id === cats[0].room);
        const cap = k.endsWith("#auto") ? matched?.pricing.cap || 1 : cats.length;
        for (let i = 0; i < cats.length; i += cap) lines.push(cats.slice(i, i + cap));
      }
      setItems([
        ...lines.flatMap((cats): Item[] => {
          const g = cats[0];
          // เข้า-ออกวันเดียวกัน = Day Care → ใช้ราคา Day Care ของห้องนั้น
          const day = isDayCareStay(g);
          const pool = rooms.filter((r) => !!r.dayCare === day);
          // นัดเก็บ room เป็น id → จับคู่กับ id ก่อน แล้วค่อย fallback เป็นชื่อ
          const matched =
            pool.find((r) => g.room && r.id === g.room) ||
            pool.find((r) => g.room && r.label.includes(g.room));
          const price = matched?.amount ?? pool[0]?.amount ?? 0;
          const n = cats.length;
          const names = cats.map((c) => c.catName);
          const nights = nightsBetween(g.checkin, g.checkout);
          const line: Item = {
            ...newGrooming(undefined, groomPrograms),
            kind: "room" as const,
            // ต้องตรงกับตัวเลือกห้องในบิล (ไม่ต่อท้ายอะไร) — ตัวไหนอยู่ห้องนี้ดูจากชิปชื่อน้อง
            roomLabel: matched?.label || pool[0]?.label || (g.room ? `ห้อง ${g.room}` : "ห้องพัก"),
            roomPrice: matched ? roomNightPrice(price, matched.pricing, n) : price,
            nights,
            catName: many ? names.join(", ") : undefined,
          };
          // ราคาตามฤดู: แตกเป็นบรรทัดละฤดู (พักคร่อม Low → High = 2 บรรทัด คืนของใครของมัน)
          const parts = seasonOn && !day && matched && g.checkin && g.checkout
            ? splitStayBySeason(g.checkin, g.checkout, seasons)
            : [];
          if (!parts.length || !matched) return [line];
          if (names.length <= 1) {
            return parts.map((p) => ({
              ...line,
              season: p.season,
              nights: p.nights,
              roomPrice: stdRoomPrice(matched, names, p.season, cust),
            }));
          }
          // หลายตัวอยู่ห้องเดียวกัน: แยกค่าห้องเป็นรายตัว ร้านใส่ราคาของแต่ละตัวในบิลได้
          // (ตัวแรกราคาเต็ม ตัวต่อไปเริ่มที่ราคาตัวเพิ่มของฤดูนั้น — ไม่ได้ตั้งไว้ = ตามน้ำหนักของตัวนั้น)
          return parts.flatMap((p) => {
            const first = stdRoomPrice(matched, [names[0]], p.season, cust);
            return names.map((name, idx) => ({
              ...line,
              season: p.season,
              nights: p.nights,
              catName: name,
              roomPrice:
                idx === 0
                  ? first
                  : Math.max(0, stdRoomPrice(matched, [names[0], name], p.season, cust) - first),
            }));
          });
        }),
        ...groomLines(group.filter((g) => g.service === "groom")),
      ]);
    } else {
      setItems(groomLines(group));
    }
    // นัดที่ใช้บริการรับ-ส่ง → ใส่ค่ารับ-ส่งให้เลย (รับ-ส่งทีเดียวทั้งบ้าน จึงเป็นบรรทัดเดียว)
    const trips = Math.max(0, ...group.map((g) => transportTrips(g.transport)));
    if (trips > 0) {
      const preset =
        servicePresets.find((p) => isTransportLabel(p.label)) || { label: "รับ-ส่ง", amount: 0 };
      const last = lastTransportPrice(invoices, bk.customerId);
      setItems((prev) => [
        ...prev,
        {
          ...newGrooming(undefined, groomPrograms),
          kind: "service" as const,
          label: preset.label,
          amount: last?.unitAmount ?? preset.amount,
          qty: trips,
        },
      ]);
    }
    // บริการนอกสถานที่ (ช่างไปที่บ้าน) → ใส่ค่าเดินทางตามที่ตกลงตอนจอง (บ้านละครั้ง ไม่ใช่ต่อตัว)
    const homeT = group.map((g) => g.transport).find((t) => isAtHome(t));
    if (homeT) {
      const hc = configForBranch(siteConfig, (bk as { branchId?: string }).branchId);
      const fee =
        typeof homeT.homeFee === "number" ? homeT.homeFee : resolveHomeZone(hc, homeT.homeZoneId)?.fee ?? 0;
      setItems((prev) => [
        ...prev,
        {
          ...newGrooming(undefined, groomPrograms),
          kind: "service" as const,
          label: [homeFeeLabel(hc), homeT.homeZone].filter(Boolean).join(" · "),
          amount: fee,
          qty: 1,
        },
      ]);
    }
    if (many) {
      toast(`ดึงนัดบ้านนี้มาแล้ว ${new Set(group.map((g) => g.catName)).size} ตัว — ออกบิลใบเดียว 🧾`, "success");
    }
  };

  /** ราคาเก่าที่พนักงานกด "ใช้ราคาปกติ" ไปแล้ว — อย่าถามซ้ำในบิลใบเดียวกัน */
  const [dismissedRecalls, setDismissedRecalls] = useState<Set<string>>(new Set());
  const dismissRecall = (sig: string) =>
    setDismissedRecalls((prev) => new Set(prev).add(sig));

  /**
   * เลือก ขน/ไซส์ (และโปรแกรม) ให้บรรทัดอาบน้ำตามที่น้องตัวนี้เคยอาบครั้งล่าสุด
   * ยังไม่เคยมา → เดาจากการ์ดน้อง (พันธุ์/ขนสั้น-ยาว/น้ำหนัก) · ดู pet-groom-memory.ts
   * petName ว่าง = บ้านที่มีน้องตัวเดียว
   */
  const prefillGroom = (
    item: Item,
    cust: Customer | undefined,
    petName?: string,
    keepProgram = false
  ): Item => {
    if (item.kind !== "grooming" || !cust) return item;
    const pet = petName
      ? cust.cats.find((c) => catKey(c.name) === catKey(petName))
      : cust.cats.length === 1
        ? cust.cats[0]
        : undefined;
    if (!pet) return item;
    const pf = groomPrefillForPet({
      invoices,
      pet,
      onlyPet: cust.cats.length === 1,
      customerId: cust.id,
      programs: groomPrograms,
      sizeLabels: groomSizeLabels,
      sizeKg: groomSizeKg(siteConfig),
      currentProgram: item.program,
      keepProgram,
    });
    if (!pf) return item;
    return {
      ...item,
      program: pf.program ?? item.program,
      breed: pf.breed ?? item.breed,
      size: pf.size ?? item.size,
    };
  };

  /** ตั้งราคาต่อหน่วยของรายการ — ตรงกับราคากลางก็ล้าง override ทิ้ง
   *  ไม่งั้นบิลจะค้างราคาที่ "เท่าราคาปกติพอดี" ไว้ แล้วขึ้นป้ายราคาพิเศษหลอกตา */
  const setUnitPrice = (idx: number, n: number) => {
    const it = items[idx];
    if (!it) return;
    const std = standardUnitPrice(it, groomPrograms);
    if (it.kind === "service" || it.kind === "custom" || it.kind === "package" || it.kind === "product") {
      // สามอย่างนี้ราคาอยู่ในช่อง amount อยู่แล้ว แก้ตรงนั้นตรงไปตรงมากว่า
      updateItem(idx, { amount: n, priceOverride: undefined });
      return;
    }
    updateItem(idx, { priceOverride: n === std ? undefined : n });
  };

  const updateItem = (idx: number, patch: Partial<Item>) =>
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));

  /** ราคาเริ่มต้นของบริการเสริม — ค่ารับ-ส่งใช้ราคาต่อเที่ยวที่ลูกค้าคนนี้จ่ายครั้งล่าสุด (ถ้ามี) */
  const servicePriceFor = (p?: ServicePreset) => {
    if (!p) return 0;
    if (isTransportLabel(p.label)) {
      return lastTransportPrice(invoices, customerId)?.unitAmount ?? p.amount;
    }
    return p.amount;
  };

  const changeKind = (idx: number, kind: ItemKind) => {
    // เลือกจาก dropdown นี้ได้เฉพาะ kind ที่พิมพ์เอง (ไม่มี "product" เป็นตัวเลือก) —
    // ต้องล้าง productId เสมอ ไม่งั้นเปลี่ยนจากสินค้าไปเป็นรายการอื่นแล้วจะยังไปตัดสต็อกสินค้าเดิมตอนบันทึกบิล
    let patch: Partial<Item> = { kind, productId: undefined };
    if (kind === "grooming") {
      const prog = groomPrograms[0];
      patch = { kind, program: prog.id, breed: prog.breeds[0].breed, size: "m" };
    } else if (kind === "room") {
      // ร้านที่คิดราคาตามฤดู — เริ่มที่ฤดูของวันนี้ (กดเปลี่ยนในบรรทัดได้)
      const season = seasonsActive(seasons) ? seasonOnDate(bangkokToday(), seasons) : undefined;
      patch = {
        kind,
        season,
        roomLabel: rooms[0]?.label || "",
        roomPrice: rooms[0] ? stdRoomPrice(rooms[0], parseCatNames(items[idx]?.catName), season) : 0,
        nights: 1,
      };
    } else if (kind === "service") {
      const p = servicePresets[0];
      patch = { kind, label: p?.label || "", amount: servicePriceFor(p) };
    } else if (kind === "product") {
      const p = posProducts[0];
      patch = { kind, productId: p?.id, label: p?.name || "", amount: p?.price || 0 };
    } else if (kind === "freebie") {
      patch = { kind, label: freebiePresets[0] || "", amount: 0 };
    } else {
      patch = { kind, label: "", amount: 0 };
    }
    // เปลี่ยนประเภทแล้ว ไม่ใช่บรรทัดค่าห้องจากบิลเดิมอีกต่อไป
    updateItem(idx, { ...patch, roomLine: undefined, cat: undefined });
  };

  /** เลือกหัวข้อที่ร้านเพิ่มเอง — ลงบิลเป็นบริการ เริ่มที่รายการแรกของหัวข้อ */
  const changeCategory = (idx: number, catId: string) => {
    const c = billCategories.find((x) => x.id === catId);
    const first = c?.items[0];
    updateItem(idx, {
      kind: "service",
      cat: catId,
      productId: undefined,
      roomLine: undefined,
      label: first?.label || "",
      amount: first?.amount || 0,
      priceOverride: undefined,
    });
  };

  const changeProgram = (idx: number, program: string) => {
    const prog = groomProgram(program, groomPrograms);
    updateItem(idx, { program, breed: prog?.breeds[0].breed || "" });
  };

  const removeItem = (idx: number) =>
    setItems((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)));

  /** แตะสินค้าจากกริด — มีอยู่แล้วในบิลก็บวก qty ต่อ ไม่มีก็เพิ่มบรรทัดใหม่ (บรรทัดว่างเริ่มต้นถูกกรองทิ้งตอนส่งอยู่แล้ว) */
  const addProduct = (p: { id: string; name: string; price: number }) => {
    setItems((prev) => {
      const idx = prev.findIndex((it) => it.kind === "product" && it.productId === p.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: (next[idx].qty || 1) + 1 };
        return next;
      }
      return [
        ...prev,
        { ...newGrooming(undefined, groomPrograms), kind: "product", productId: p.id, label: p.name, amount: p.price, qty: 1 },
      ];
    });
    toast(`เพิ่ม ${p.name} แล้ว — แตะสินค้าอื่นต่อได้เลย`, "success");
  };

  const resetForm = () => {
    // ยังอยู่โหมดขายเร็วต่อ (ขายของหน้าร้านหลายเจ้าติดกัน) — เริ่มบิลถัดไปด้วยตะกร้าว่าง
    // ไม่งั้นแถวอาบน้ำเริ่มต้น 450฿ จะโผล่มาอีกทุกครั้งทั้งที่ไม่มีใครตั้งใจขาย
    setItems(quickSale ? [] : [newGrooming(undefined, groomPrograms)]);
    // คูปองที่ติ๊กไว้ถูกใช้ไปกับบิลที่เพิ่งบันทึกแล้ว — ต้องล้าง + โหลดกระเป๋าใหม่
    // เมื่อก่อนค้างอยู่ เปิดแก้บิลของลูกค้าคนเดิมต่อ คูปองที่ใช้แล้วยังติ๊กอยู่ → "แก้ไขไม่สำเร็จ"
    setCouponIds([]);
    setWalletReload((n) => n + 1);
    setPromoId("");
    setSuggestedPromo(null);
    setDiscount("");
    setDiscountMode("baht");
    setPromoId("");
    setSuggestedPromo(null);
    promoPickSeq.current++;
    setNewCustomerInfo(null);
    setBillBookingIds([]);
    setLineFromEdit(false);
    setBillDeposit("");
    setBillDepPct(null);
    setBookingId(undefined);
    setBookingCats([]);
    setEditingId(null);
    setIssueDate("");
  };

  const createBill = async () => {
    let cust = selected;
    // แก้ไขบิลเดิมไม่ต้องมีลูกค้าตอนนี้ (customerId ผูกไว้ตั้งแต่ตอนเปิดแก้ไขแล้ว)
    // บิลใหม่ที่ไม่ได้เลือกลูกค้า ต้องเปิดโหมด "ขายเร็ว" ก่อน ไม่งั้นบังคับให้เลือกเหมือนเดิม
    if (!editingId && !cust) {
      if (!quickSale) return toast("เลือกลูกค้าก่อน", "error");
      setCreating(true);
      const wRes = await fetch("/api/customers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "get_or_create_walkin" }),
      });
      const wData = await wRes.json().catch(() => ({}));
      if (!wData.ok) {
        setCreating(false);
        return toast("สร้างลูกค้าขายเร็วไม่สำเร็จ", "error");
      }
      cust = wData.customer;
    }
    if (subtotal <= 0) return toast("ใส่รายการอย่างน้อย 1 อย่าง", "error");
    setCreating(true);
    // ชื่อน้องของบิล = ตัวที่ติ๊กไว้ในรายการ (ตัวที่มาจริง)
    // ไม่ใช่แมวตัวแรกของบ้าน — บ้านมี 3 ตัวแต่มา 2 ตัว ต้องไม่มีชื่อตัวที่ไม่ได้มา
    const billedCatNames = Array.from(
      new Set(items.flatMap((it) => parseCatNames(it.catName)))
    );
    const cat =
      billedCatNames.join(CAT_SEP) || bookingCats.join(CAT_SEP) || cust?.cats[0]?.name || "น้อง";
    // เก็บของแถม (ฟรี) ด้วย — label มี แต่ยอด 0
    // โปรแกรมอาบน้ำติดไปกับรายการ — ให้เซิร์ฟเวอร์เช็คคอร์สที่ผูกโปรแกรมได้
    const payloadItems = items
      .map((it, i) => ({
        ...lines[i],
        kind: it.roomLine
          ? ("room" as const)
          : it.kind === "room" && isDayCareLabel(it.roomLabel)
            ? ("service" as const)
            : it.kind,
        ...(it.kind === "grooming" ? { program: it.program, breed: it.breed, size: it.size } : {}),
        ...(it.kind === "product" && it.productId ? { productId: it.productId } : {}),
        ...(it.kind === "package" && it.offerId
          ? { offerId: it.offerId, ...(it.packageIds?.length ? { packageIds: it.packageIds } : {}) }
          : {}),
        ...(it.kind === "package" && !it.offerId && it.customCredit
          ? {
              customCredit: true,
              creditBonus: creditBonusOfLine(it, lines[i].amount),
              ...(it.packageIds?.length ? { packageIds: it.packageIds } : {}),
            }
          : {}),
      }))
      .filter((l) => l.label.trim());

    if (editingId) {
      // แก้ไขบิลเดิม
      const res = await fetch("/api/invoices", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingId,
          action: "update",
          items: payloadItems,
          // ชื่อน้องหัวบิลตามรายการที่เหลือ — เอาน้องออกจากบิลแล้วชื่อยังค้างที่หัวบิล/การ์ด LINE
          catName: billedCatNames.join(CAT_SEP) || undefined,
          // ส่งค่าจริงเสมอ ("" = ไม่ใช้โปร, 0 = ไม่มีส่วนลดเพิ่ม) — เมื่อก่อนส่ง undefined
          // เซิร์ฟเวอร์เลยคงโปร/ส่วนลดเดิมไว้ กดแก้บิลแล้วยอดไม่เปลี่ยน
          // เลือกคอร์สมาหักตอนแก้บิล (เช่น บิลต่อคืน) — ส่วนที่คอร์สคลุมรวมเป็นส่วนลดของบิล
          extraDiscount: manualDiscount + packageCovers,
          deposit: depositAmount || 0,
          promoId,
          // คูปองที่เลือกตอนแก้บิล (เช่น เพิ่งแลกแต้มแทนลูกค้า) — เมื่อก่อนไม่ได้ส่ง ส่วนลดคูปองเลยไม่ลง
          couponIds: couponIds.length ? couponIds : undefined,
          ...(packageId ? { packageId, packageUnits: packageUnitsToUse || undefined } : {}),
          issueDate: issueDate || bangkokToday(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      setCreating(false);
      if (res.ok) {
        savedPopup("แก้ไขบิลแล้ว");
        resetForm();
        load();
      } else {
        toast(
          data.error === "already_paid"
            ? "บิลปิดแล้ว แก้ไขไม่ได้"
            : data.error === "coupon_invalid"
              ? "คูปองที่เลือกใช้ไปแล้วหรือหมดอายุ — เอาคูปองออกแล้วบันทึกใหม่"
            : data.error === "save_failed"
              ? `บันทึกบิลไม่ลง${data.message ? `: ${data.message}` : ""}`
            : data.error === "package_unavailable"
              ? "หักคอร์สไม่ได้ (คืนในคอร์สไม่พอ?)"
              : typeof data.error === "string" && /[\u0E00-\u0E7F]/.test(data.error)
                ? data.error
                : data.error === "out_of_stock"
                  ? `สต็อกไม่พอ: ${data.message || ""}`
                  : "แก้ไขไม่สำเร็จ",
          "error"
        );
        if (data.error === "coupon_invalid") {
          setCouponIds([]);
          setWalletReload((n) => n + 1);
        }
      }
      return;
    }

    const res = await fetch("/api/invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create",
        customerId: cust!.id,
        lineUserId: cust!.lineUserId,
        customerName: cust!.name,
        catName: cat,
        items: payloadItems,
        promoId: promoId || undefined,
        // ยอดคูปองไม่ส่งไปเป็นตัวเลขแล้ว — เซิร์ฟเวอร์คิดจากคูปองจริงเองผ่าน couponId
        // (กันหน้าเว็บโดนแก้ค่าแล้วส่งยอดลดมาเอง)
        extraDiscount: (manualDiscount + packageCovers) || undefined,
        deposit: depositAmount || undefined,
        bookingId: bookingId || undefined,
        couponIds: couponIds.length ? couponIds : undefined,
        packageId: packageId || undefined,
        packageUnits: packageUnitsToUse || undefined,
        // วันที่บนบิล — ค่าเริ่มต้นวันที่กดออกบิล (ไม่ใช่วันเข้าพัก)
        issueDate: issueDate || bangkokToday(),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setCreating(false);
      toast(data.error || "ออกบิลไม่สำเร็จ", "error");
      return;
    }
    setCreating(false);
    if (data.invoice) {
      savedPopup(`ออกบิลแล้ว ${Number(data.invoice.total).toLocaleString()} บาท`, [
        depositAmount > 0 ? `มัดจำ ${depositAmount} · คงเหลือ ${remaining}` : "",
      ]);
      resetForm();
      load();
    } else {
      toast("ออกบิลไม่สำเร็จ", "error");
    }
  };

  const editInvoice = (inv: Invoice) => {
    if (inv.status === "paid") return toast("บิลปิดแล้ว แก้ไขไม่ได้ (ลบได้อย่างเดียว)", "error");
    if (inv.customerId) setCustomerId(inv.customerId);
    // ส่วนลดคูปองที่บิลใช้ไปแล้วอยู่ใน "ส่วนลดเพิ่ม" ของบิลแล้ว — เริ่มแบบไม่ติ๊กคูปอง
    // และโหลดกระเป๋าใหม่ (ลูกค้าคนเดิม useEffect ไม่วิ่งซ้ำ คูปองที่ใช้แล้วเลยค้างในรายการ)
    setCouponIds([]);
    setWalletReload((n) => n + 1);
    const invCust = customers.find((c) => c.id === inv.customerId);
    // โหลดรายการเป็นแบบ "พิมพ์เอง" (แก้ยอด/ชื่อได้) — เก็บของแถมฟรีด้วย
    setItems(
      (inv.items || []).map((raw) => {
        // ส่วนลดเฉพาะรายการ: ถอดป้าย "(ส่วนลด …)" ออกจากชื่อ แล้วคิดจากราคาก่อนลด
        // ช่อง "ลดเฉพาะรายการนี้" จะโหลดกลับมาให้ด้านล่าง (เมื่อก่อนหายตอนเปิดแก้บิล)
        const it = {
          ...raw,
          label: stripDiscountTag(raw.label),
          amount:
            raw.unitAmount !== undefined
              ? raw.unitAmount * Math.max(1, Math.round(raw.qty || 1))
              : raw.amount,
        };
        const qty = Math.max(1, Math.round(it.qty || 1));
        if (it.amount > 0 && isRoomLine(it)) {
          const { base: tagged, note } = splitRoomLabel(it.label.replace(/^(?:🐱|🐶|🐾) .+? · /, ""));
          const { base, season } = splitSeasonTag(tagged);
          const unit = it.unitAmount ?? Math.round(it.amount / qty);
          // ห้องที่ยังมีในร้าน → กลับมาเป็น "ห้องพัก" เปลี่ยนห้อง/จำนวนคืนได้ ติ๊กน้องเพิ่มแล้วค่าน้องเกินคิดใหม่
          // (บรรทัดพักต่อที่มีหมายเหตุ หรือห้องที่ลบไปแล้ว ยังเป็น "พิมพ์เอง" แบบเดิม)
          const r = !note ? rooms.find((x) => x.label === base && !x.dayCare) : undefined;
          if (r) {
            const std = stdRoomPrice(r, parseCatNames(it.catName), season, invCust);
            return {
              ...newGrooming(undefined, groomPrograms),
              kind: "room" as const,
              season,
              roomLabel: r.label,
              roomPrice: std,
              nights: qty,
              catName: it.catName,
              priceOverride: unit === std ? undefined : unit,
            };
          }
          return {
            ...newGrooming(undefined, groomPrograms),
            kind: "custom" as const,
            label: tagged,
            roomLine: { note: note || undefined },
            catName: it.catName,
            qty,
            amount: it.unitAmount ?? Math.round(it.amount / qty),
          };
        }
        if (it.kind === "package") {
          return {
            ...newGrooming(undefined, groomPrograms),
            kind: "package" as const,
            label: it.label.replace(/^🐱 .+? · /, "").replace(/ × \d+$/, ""),
            offerId: it.offerId,
            packageIds: it.packageIds,
            customCredit: it.customCredit,
            creditBonus: it.customCredit ? it.creditBonus : undefined,
            catName: it.catName,
            qty,
            amount: it.unitAmount ?? Math.round(it.amount / qty),
          };
        }
        if (it.amount > 0 && isTransportLabel(it.label)) {
          // ค่ารับ-ส่ง → กลับมาเป็นบริการรับ-ส่ง เลือกเที่ยวเดียว/ไป-กลับได้เหมือนตอนออกบิล
          return {
            ...newGrooming(undefined, groomPrograms),
            kind: "service" as const,
            label: stripTripLabel(it.label.replace(/^(?:🐱|🐶|🐾) .+? · /, "").replace(/ × \d+$/, "")),
            catName: it.catName,
            qty,
            amount: it.unitAmount ?? Math.round(it.amount / qty),
          };
        }
        // อาบน้ำ → กลับมาเป็นโปรแกรมอาบน้ำ (บิลบันทึกโปรแกรม/ขน/ไซส์ไว้) เปลี่ยนโปรแกรมได้
        const prog = it.kind === "grooming" && it.program ? groomProgram(it.program, groomPrograms) : undefined;
        if (prog && it.amount > 0) {
          const breed = prog.breeds.some((b) => b.breed === it.breed) ? it.breed! : prog.breeds[0].breed;
          const size = (["kitten", "m", "l"].includes(it.size || "") ? it.size : "m") as GroomSize;
          const unit = it.unitAmount ?? Math.round(it.amount / qty);
          const std = groomPrice(prog.id, breed, size, groomPrograms);
          return {
            ...newGrooming(undefined, groomPrograms),
            kind: "grooming" as const,
            program: prog.id,
            breed,
            size,
            catName: it.catName,
            qty,
            priceOverride: unit === std ? undefined : unit,
          };
        }
        if (it.kind === "product" && it.productId) {
          return {
            ...newGrooming(undefined, groomPrograms),
            kind: "product" as const,
            productId: it.productId,
            label: it.label.replace(/^(?:🐱|🐶|🐾) .+? · /, "").replace(/ × \d+$/, ""),
            catName: it.catName,
            qty,
            amount: it.unitAmount ?? Math.round(it.amount / qty),
          };
        }
        return {
          ...newGrooming(undefined, groomPrograms),
          kind: it.amount > 0 ? ("custom" as const) : ("freebie" as const),
          // ถอดคำนำหน้าชื่อน้อง/ตัวคูณออก แล้วเก็บกลับเป็นฟิลด์ — กันชื่อน้องซ้อนกันตอนบันทึกใหม่
          label: it.label
            .replace(/^(?:🐱|🐶|🐾) .+? · /, "")
            .replace(/ × \d+$/, "")
            .replace(/^🎁 /, "")
            .replace(/ \(ฟรี\)$/, ""),
          catName: it.catName,
          qty,
          // ช่องราคาของรายการ "พิมพ์เอง" คือราคาต่อหน่วย
          amount: it.unitAmount ?? Math.round(it.amount / qty),
        };
      }).map((item, k) => {
        const raw = inv.items![k];
        if (raw.discountPercent)
          return {
            ...item,
            discount: raw.discountPercent,
            discountMode: "percent" as const,
            discountName: raw.discountName,
          };
        // บิลเก่าไม่มีฟิลด์ส่วนลด → ถอดจากส่วนต่างราคาเต็มกับยอดจริง
        const off =
          raw.discount ??
          (raw.unitAmount !== undefined
            ? raw.unitAmount * Math.max(1, Math.round(raw.qty || 1)) - raw.amount
            : 0);
        return off > 0 && item.kind !== "freebie"
          ? { ...item, discount: off, discountMode: "baht" as const, discountName: raw.discountName }
          : item;
      })
    );
    setBillDeposit(inv.deposit ? String(inv.deposit) : "");
    setBillDepPct(null);
    // โหลดโปร/ส่วนลดท้ายบิลที่บิลใช้อยู่จริงกลับมาให้เห็น — เมื่อก่อนฟอร์มขึ้น "ไม่ใช้โปร"
    // ทั้งที่บิลยังลดอยู่ (คิดแบบเดียวกับ calcPromoDiscount ฝั่งเซิร์ฟเวอร์)
    const oldPromo = promos.find((p) => p.id === inv.promoId);
    const oldSubtotal = inv.subtotal ?? 0;
    const oldPromoOff = oldPromo && !promoAsLinePromo(oldPromo)
      ? Math.min(
          oldSubtotal,
          Math.max(
            oldPromo.discountPercent ? Math.round((oldSubtotal * oldPromo.discountPercent) / 100) : 0,
            oldPromo.discountAmount || 0
          )
        )
      : 0;
    const keptExtra = Math.max(0, (inv.discount || 0) - oldPromoOff);
    // บิลเดิม = ใช้โปรที่บันทึกไว้ ไม่ใส่โปรลูกค้าใหม่ให้ซ้ำ
    promoPickSeq.current++;
    setNewCustomerInfo(null);
    setPromoId(oldPromo ? oldPromo.id : "");
    setSuggestedPromo(null);
    setDiscount(keptExtra ? String(keptExtra) : "");
    setDiscountMode("baht");
    setLineFromEdit(true); // ส่วนลดจากโปรเดิมโหลดกลับมาเป็นส่วนลดของแต่ละรายการแล้ว
    setEditingId(inv.id);
    setIssueDate(inv.createdAt ? bangkokDateOf(inv.createdAt) : "");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // เปิดแก้บิลจาก URL (?edit=<id>) — มาจากปุ่ม "แก้รายการ / ราคา" ที่หน้าเอกสาร ทำครั้งเดียว
  const autoEdited = useRef(false);
  useEffect(() => {
    if (autoEdited.current) return;
    const id = new URLSearchParams(window.location.search).get("edit");
    if (!id) return;
    const inv = invoices.find((x) => x.id === id);
    if (!inv) return;
    autoEdited.current = true;
    editInvoice(inv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoices]);

  /**
   * ผูกบิลเข้ากับนัดด้วยมือ — ใช้ตอนบิลไม่มีนัดผูกอยู่ (เช่นบิลเก่า/พิมพ์เองไม่ได้ดึงจากนัด)
   * ปุ่มส่งการ์ดที่ต้องอิงนัด (แจ้งเตือนนัด/ส่งชุดการ์ด) จะกลับมาใช้ได้หลังผูกแล้ว
   */
  const linkInvoiceToBooking = async (invId: string, bookingId: string) => {
    setInvoiceBusy(`${invId}:link_booking`);
    try {
      const res = await fetch("/api/invoices", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: invId, action: "link_booking", bookingId }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        toast("ผูกนัดให้บิลแล้ว — ปุ่มส่งการ์ดกลับมาแล้ว 🔗", "success");
        load();
      } else if (data.error === "customer_mismatch") {
        toast("นัดนี้เป็นของลูกค้าคนอื่น — ผูกไม่ได้ (กันส่งการ์ดผิดคน)", "error");
      } else {
        toast("ผูกนัดไม่สำเร็จ", "error");
      }
    } finally {
      setInvoiceBusy("");
    }
  };

  /** แลกแต้มแทนลูกค้าในฟอร์มออกบิล/แก้บิล → ได้คูปอง แล้วเลือกใส่บิลนี้ให้ทันที */
  const redeemPointsInForm = async (r: PointReward) => {
    if (!selected || redeeming) return;
    const have = selected.points ?? 0;
    if (
      !confirm(
        `แลก ${r.points} แต้มของ ${selected.name} เป็นส่วนลด ${r.value.toLocaleString()} ฿ ใส่บิลนี้?\n` +
          `แต้มเหลือ ${(have - r.points).toLocaleString()} แต้ม`
      )
    )
      return;
    setRedeeming(r.id);
    try {
      const res = await fetch("/api/points", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "admin_redeem",
          customerId: selected.id,
          lineUserId: selected.lineUserId,
          displayName: selected.name,
          rewardId: r.id,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.coupon?.id) {
        toast(typeof data.error === "string" ? data.error : "แลกแต้มไม่สำเร็จ", "error");
        return;
      }
      setCustomerCoupons((prev) => [data.coupon, ...prev.filter((c) => c.id !== data.coupon.id)]);
      setCouponIds((prev) => [...prev.filter((x) => x !== data.coupon.id), data.coupon.id]);
      setCustomers((prev) =>
        prev.map((c) => (c.id === selected.id ? { ...c, points: data.points } : c))
      );
      toast(`แลกแต้มแล้ว ลด ${r.value.toLocaleString()} ฿ ในบิลนี้ · เหลือ ${data.points} แต้ม`, "success");
    } finally {
      setRedeeming("");
    }
  };

  /** แลกแต้มเข้าบิลที่ออกไปแล้ว (เมนู ⋯) — หักแต้ม + ลดยอดบิลทันที */
  const RedeemPointsModal = () => {
    if (!redeemFor) return null;
    const inv = redeemFor;
    const cust = customers.find((c) => c.id === inv.customerId);
    const have = cust?.points ?? 0;
    const due = Math.max(0, inv.total - receivedOf(inv));
    return (
      <div
        className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:items-center"
        onClick={() => setRedeemFor(null)}
      >
        <div
          className="w-full max-w-sm rounded-petflow bg-card p-4 shadow-petflow"
          onClick={(e) => e.stopPropagation()}
        >
          <p className="mb-1 flex items-center justify-center gap-1.5 text-center text-sm font-extrabold text-petflow-chocolate">
            <Icon name="gift" size={18} />
            แลกแต้มเป็นส่วนลดบิล
          </p>
          <p className="mb-3 text-center text-xs text-brown-soft">
            {inv.customerName} มี <b className="text-petflow-chocolate">{have.toLocaleString()}</b> แต้ม · ยอดค้าง{" "}
            {due.toLocaleString()} ฿
          </p>
          <div className="space-y-2">
            {pointRewards.map((r) => {
              const short = have < r.points;
              const over = r.value > due;
              const busy = invoiceBusy === `${inv.id}:redeem_points`;
              return (
                <button
                  key={r.id}
                  type="button"
                  disabled={short || over || busy}
                  onClick={async () => {
                    setRedeemFor(null);
                    await invoiceAction(
                      inv.id,
                      "redeem_points",
                      `แลกแต้มแล้ว 🎁 ลดบิล ${r.value.toLocaleString()} ฿`,
                      `แลก ${r.points} แต้มของ ${inv.customerName} เป็นส่วนลด ${r.value.toLocaleString()} ฿ เข้าบิลนี้เลย?\n` +
                        `ยอดบิลจะเหลือ ${(inv.total - r.value).toLocaleString()} ฿ · แต้มเหลือ ${(have - r.points).toLocaleString()} แต้ม`,
                      { rewardId: r.id }
                    );
                  }}
                  className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-petflow-sm bg-paper px-3.5 py-2.5 text-left disabled:opacity-40"
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-extrabold text-petflow-chocolate">
                      ลด {r.value.toLocaleString()} ฿
                    </span>
                    <span className="block truncate text-[11px] text-brown-soft">
                      {short ? `แต้มไม่พอ (ขาด ${(r.points - have).toLocaleString()})` : over ? "ส่วนลดมากกว่ายอดค้าง" : r.name}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-full bg-latte-deep px-3 py-1 text-xs font-extrabold text-card">
                    {r.points.toLocaleString()} แต้ม
                  </span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => setRedeemFor(null)}
            className="mt-3 min-h-[44px] w-full rounded-petflow-sm bg-paper py-3 text-sm font-bold text-brown-soft"
          >
            ยกเลิก
          </button>
        </div>
      </div>
    );
  };

  const invoiceAction = async (
    id: string,
    action: string,
    okMsg: string,
    confirmMsg?: string,
    extra?: Record<string, unknown>
  ) => {
    if (confirmMsg && !confirm(confirmMsg)) return;
    setInvoiceBusy(`${id}:${action}`);
    try {
      const res = await fetch("/api/invoices", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action, ...extra }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        toast(okMsg, "success");
        if (editingId === id) resetForm();
        load();
      } else {
        toast(
          data.error === "already_received"
            ? "รับมัดจำบิลนี้ไปแล้ว"
            : data.error === "already_credited"
              ? "บิลนี้โยกเป็นเครดิตไปแล้ว"
            : typeof data.error === "string" && /[\u0E00-\u0E7F]/.test(data.error)
              ? data.error
              : "ไม่สำเร็จ",
          "error"
        );
      }
    } finally {
      setInvoiceBusy("");
    }
  };

  /** บิลที่กำลังจะตัดเครดิต — โชว์สรุปให้ดูก่อนว่าหักเท่าไหร่ เหลือเท่าไหร่ */
  const [confirmCredit, setConfirmCredit] = useState<Invoice | null>(null);

  const CreditConfirmModal = () => {
    if (!confirmCredit) return null;
    const inv = confirmCredit;
    const cust = customers.find((c) => c.id === inv.customerId);
    const balance = cust?.memberCredit ?? 0;
    const due = Math.max(0, inv.total - receivedOf(inv));
    const after = balance - due;
    const short = after < 0;
    return (
      <div
        className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:items-center"
        onClick={() => setConfirmCredit(null)}
      >
        <div
          className="w-full max-w-sm rounded-petflow bg-card p-4 shadow-petflow"
          onClick={(e) => e.stopPropagation()}
        >
          <p className="mb-3 flex items-center justify-center gap-1.5 text-center text-sm font-extrabold text-petflow-chocolate">
            <Icon name="card" size={18} />
            ตัดจากเครดิต Member
          </p>
          <div className="space-y-1.5 rounded-petflow-sm bg-paper px-3 py-2.5 text-xs">
            <div className="flex justify-between">
              <span className="text-brown-soft">ยอดที่ต้องเก็บ</span>
              <span className="font-bold text-brown">{due.toLocaleString()} ฿</span>
            </div>
            <div className="flex justify-between">
              <span className="text-brown-soft">เครดิตคงเหลือตอนนี้</span>
              <span className="font-bold text-brown">{balance.toLocaleString()} ฿</span>
            </div>
            <div className="flex justify-between border-t border-petflow-line pt-1.5">
              <span className="font-bold text-brown-soft">หลังหัก จะเหลือ</span>
              <span
                className={`font-extrabold ${short ? "text-red-600" : "text-ok"}`}
              >
                {after.toLocaleString()} ฿
              </span>
            </div>
          </div>
          {short && (
            <p className="mt-2 flex items-start gap-2 rounded-petflow-sm bg-red-50 px-3 py-2 text-[11px] font-bold text-red-700">
              <Icon name="alert" size={16} />
              เครดิตไม่พอ ขาดอีก {Math.abs(after).toLocaleString()} ฿ —
              เติมเครดิตก่อน หรือเก็บเป็นเงินสด/โอนแทน
            </p>
          )}
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => setConfirmCredit(null)}
              className="min-h-[44px] flex-1 rounded-petflow-sm bg-paper py-3 text-sm font-bold text-brown-soft"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              disabled={short || !!invoiceBusy}
              onClick={() => {
                const id = inv.id;
                setConfirmCredit(null);
                markPaid(id, "member_credit");
              }}
              className="min-h-[44px] flex-1 rounded-petflow-sm bg-gradient-to-r from-honey to-honey-deep py-3 text-sm font-extrabold text-petflow-chocolate disabled:opacity-40"
            >
              ยืนยันตัดเครดิต
            </button>
          </div>
        </div>
      </div>
    );
  };

  const markPaid = async (
    id: string,
    method: "transfer" | "member_credit" | "cash" | "package",
    channel?: string
  ) => {
    // กันกดรัว — ปุ่มนี้เมื่อก่อนไม่มีตัวล็อก กดสองทีเสี่ยงลงบัญชีซ้ำ
    if (invoiceBusy) return;
    setInvoiceBusy(`${id}:mark_paid`);
    try {
      const res = await fetch("/api/invoices", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action: "mark_paid", paymentMethod: method, paymentChannel: channel }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        // ร้านเปิด "ถามว่าจะส่งใบเสร็จไหม" → ถามต่อ · ไม่งั้นบอกว่าใบเสร็จต้องกดส่งเอง
        toast(
          method === "package"
            ? "ปิดบิลแล้ว — หักจากคอร์ส ไม่มีเงินเข้า ✅"
            : "รับเงินแล้ว — ลงบัญชี + แต้ม ✅" +
                (data.receiptAsk ? "" : " (ใบเสร็จกดส่งเองที่ปุ่ม ส่ง LINE)"),
          "success"
        );
        load();
        await askSendReceipt(id, data);
      } else if (data.error === "package_not_covered") {
        toast("บิลนี้ยังมียอดต้องเก็บ หรือไม่ได้หักคอร์ส — ใช้รับเงินแบบปกติ", "error");
      } else if (data.error === "insufficient_credit") {
        toast("เครดิต Member ไม่พอ", "error");
      } else if (data.error === "invalid" || data.error === "already_paid") {
        toast("บิลนี้ปิดไปแล้ว (อาจกดซ้ำ) — รีเฟรชให้แล้วนะคะ", "error");
        load();
      } else {
        toast("ไม่สำเร็จ", "error");
      }
    } finally {
      setInvoiceBusy("");
    }
  };

  /**
   * รับเงินบางส่วน — ลูกค้าพักยาว/ต่อคืน จ่ายเป็นงวด ลงรายรับตามวันที่รับจริง บิลยังเปิดอยู่
   * งวดที่ทำให้จ่ายครบ จะปิดบิลต่อให้เลย (ตอนปิดเก็บแค่ยอดที่ยังค้าง = 0 ไม่ลงบัญชีซ้ำ)
   */
  const receivePartial = (inv: Invoice) => {
    if (invoiceBusy) return;
    setPartialAmt("");
    setPartialFor(inv);
  };

  const submitPartial = async (inv: Invoice, method: "transfer" | "cash") => {
    if (invoiceBusy) return;
    const amount = Math.round(Number(partialAmt.replace(/[,\s฿]/g, "")) || 0);
    if (amount <= 0) {
      toast("ใส่จำนวนเงินให้ถูกนะ", "error");
      return;
    }
    setPartialFor(null);
    setInvoiceBusy(`${inv.id}:receive_payment`);
    let fullyPaid = false;
    try {
      const res = await fetch("/api/invoices", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: inv.id, action: "receive_payment", amount, paymentMethod: method }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        fullyPaid = !!data.fullyPaid;
        toast(
          fullyPaid
            ? "รับครบแล้ว — กำลังปิดบิล"
            : `รับแล้ว ${amount.toLocaleString()} · ค้างอีก ${Number(data.remaining).toLocaleString()} บาท`,
          "success"
        );
      } else if (data.error === "over_due") {
        toast(`เกินยอดที่ค้าง — ค้างอยู่ ${Number(data.due).toLocaleString()} บาท`, "error");
      } else if (data.error === "nothing_due") {
        toast("บิลนี้ไม่มียอดค้างแล้ว — กดปิดบิลได้เลย", "info");
      } else {
        toast("ไม่สำเร็จ", "error");
      }
    } finally {
      setInvoiceBusy("");
    }
    if (fullyPaid) await markPaid(inv.id, method);
    else load();
  };

  /**
   * แผ่นรับชำระ (bottom sheet) — ปุ่มรับเงินทุกแบบของบิลรวมไว้ที่เดียว แทนปุ่มเรียงยาวบนการ์ด
   * แต่ละแถวเรียกฟังก์ชันเดิมทั้งหมด (markPaid / invoiceAction / receivePartial / หัก Member)
   */
  const PaySheet = () => {
    if (!payFor) return null;
    const inv = payFor;
    const hasDep = (inv.deposit ?? 0) > 0;
    const cust = customers.find((c) => c.id === inv.customerId);
    const isMember = !!cust?.isMember;
    // เรียกเก็บมัดจำไว้ก่อนมีบิล (หรือจากการ์ดของน้องอีกตัวในบ้าน) → ไปค้างเป็นเครดิต ดึงเข้าบิลได้เลย ไม่ต้องกรอกยอด
    const pendingCredit = hasDep ? 0 : Math.min(inv.total, cust?.depositCredit ?? 0);
    // มัดจำที่ยังไม่ได้กดรับ ไม่หักออก — ปิดบิลตอนนี้ระบบลงรับเต็มยอดบิล
    const got = receivedOf(inv);
    const due = Math.max(0, inv.total - got);
    const close = () => setPayFor(null);
    // บิลที่หักคอร์สจนยอดเหลือ 0 — ปิดบิลได้เลยโดยไม่ต้องเลือกโอน/เงินสด (ลูกค้าจ่ายค่าคอร์สไปแล้ว)
    const coveredByCourse = !!inv.packageId && due === 0;
    // กันลืมใส่ค่าอาบน้ำ — มีอาบระหว่างพักแต่บิลค่าห้องยังไม่มีค่าอาบ → เตือน + ถามก่อนปิดบิล
    const bathMiss =
      bathCheckOn && inv.bookingId
        ? bathsMissingFromBill(bookings, invoices, bathSepOn ? separateBathIds(bookings, invoices) : undefined).get(
            inv.bookingId
          ) || 0
        : 0;
    const bathOk = () =>
      bathMiss <= 0 ||
      window.confirm(
        `บิลนี้ยังไม่มีค่าอาบน้ำ${bathMiss > 1 ? ` (${bathMiss} ตัว)` : ""} ทั้งที่มีนัดอาบระหว่างพัก\n\nกด "ยกเลิก" แล้วแก้ไขบิลเพื่อเพิ่มค่าอาบก่อน\nหรือกด "ตกลง" ถ้าไม่ต้องคิดค่าอาบ (เช่น หักคอร์ส/แถมฟรี)`
      );
    const rows: { key: string; icon: string; title: string; sub?: string; run: () => unknown; when: boolean }[] = [
      {
        key: "package",
        icon: "ticket",
        title: "ปิดบิล · หักจากคอร์ส",
        sub: "จ่ายค่าคอร์สไปแล้ว · ไม่มีเงินเข้า ไม่ลงรายรับ",
        when: coveredByCourse,
        run: () => bathOk() && markPaid(inv.id, "package"),
      },
      {
        key: "apply_deposit_credit",
        icon: "money",
        title: "รับมัดจำแล้ว (ที่เรียกเก็บไว้)",
        sub: `${pendingCredit.toLocaleString()} ฿ · ผูกเข้าบิลนี้ ลงบัญชีให้`,
        when: pendingCredit > 0,
        run: () => invoiceAction(inv.id, "apply_deposit_credit", "รับมัดจำแล้ว 💰"),
      },
      {
        key: "receive_deposit",
        icon: "money",
        title: "รับมัดจำแล้ว",
        sub: `${(inv.deposit || 0).toLocaleString()} ฿ · ลงบัญชี (ถามก่อนส่งการ์ดขอบคุณ)`,
        when: hasDep && !inv.depositReceivedAt,
        run: () => {
          const ask = askDepositReceive(inv.customerName, inv.deposit || 0, !!inv.lineUserId);
          if (!ask) return;
          invoiceAction(
            inv.id,
            "receive_deposit",
            ask.notify ? "รับมัดจำแล้ว 💰 + ส่งการ์ดขอบคุณแล้ว" : "รับมัดจำแล้ว 💰 (ไม่ได้ส่งการ์ด)",
            undefined,
            { notify: ask.notify }
          );
        },
      },
      {
        key: "transfer",
        icon: "wallet",
        title: got > 0 ? "รับเงินที่เหลือ · โอน (ปิดบิล)" : "รับเต็มจำนวน · โอน (ปิดบิล)",
        sub: `${due.toLocaleString()} ฿ · ปิดบิล ลงบัญชี + แต้ม`,
        when: !coveredByCourse,
        run: () => bathOk() && markPaid(inv.id, "transfer"),
      },
      {
        key: "cash",
        icon: "money",
        title: got > 0 ? "รับเงินที่เหลือ · เงินสด (ปิดบิล)" : "รับเต็มจำนวน · เงินสด (ปิดบิล)",
        sub: `${due.toLocaleString()} ฿`,
        when: !coveredByCourse,
        run: () => bathOk() && markPaid(inv.id, "cash"),
      },
      // ช่องทางที่ร้านเพิ่มเอง (ตั้งค่า › บัญชี) — ลงบัญชีแบบไม่ใช่เงินสด จดชื่อช่องทางไว้
      ...(siteConfig?.payment?.extraMethods || [])
        .filter((m) => m.trim())
        .map((m) => ({
          key: `x:${m}`,
          icon: "card" as IconName,
          title: `${got > 0 ? "รับเงินที่เหลือ" : "รับเต็มจำนวน"} · ${m} (ปิดบิล)`,
          sub: `${due.toLocaleString()} ฿`,
          when: !coveredByCourse,
          run: () => bathOk() && markPaid(inv.id, "transfer", m),
        })),
      {
        key: "member",
        icon: "card",
        title: "หักเครดิต Member",
        sub: "ดูยอดก่อนยืนยัน",
        when: isMember && !coveredByCourse,
        run: () => bathOk() && setConfirmCredit(inv),
      },
      {
        key: "partial",
        icon: "chart",
        // บิลที่ยังไม่ได้ตั้งมัดจำ ใช้แถวนี้ "รับแค่มัดจำ" ได้เลย (ใส่ยอดเอง บิลยังเปิดอยู่)
        title: hasDep ? "รับเงินบางส่วน" : "รับแค่มัดจำ / บางส่วน",
        sub: "ใส่ยอดเอง · บิลยังเปิด ค้างที่เหลือไว้เก็บทีหลัง",
        when: !coveredByCourse,
        run: () => receivePartial(inv),
      },
    ];
    return (
      <div
        className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 sm:items-center sm:p-3"
        onClick={close}
      >
        <div
          className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-card px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3 shadow-petflow sm:rounded-petflow"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-petflow-line sm:hidden" />
          <div className="mb-3 flex items-center gap-3">
            <Avatar name={inv.customerName} />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">Payment · รับชำระ</p>
              <p className="truncate text-sm font-extrabold text-petflow-chocolate">
                {inv.customerName} · {inv.catName}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-base font-extrabold text-petflow-chocolate">{due.toLocaleString()} ฿</p>
              <p className="text-[10px] text-brown-soft">ยอดค้าง</p>
            </div>
          </div>
          {bathMiss > 0 && (
            <div className="mb-3 flex items-start gap-2 rounded-petflow-sm border border-wait/40 bg-wait/10 px-3 py-2 text-xs font-bold text-wait">
              <Icon name="alert" size={16} strokeWidth={2.2} className="mt-px shrink-0" />
              <span>
                ยังไม่ได้ใส่ค่าอาบน้ำ{bathMiss > 1 ? ` (${bathMiss} ตัว)` : ""} — มีนัดอาบระหว่างพัก แต่บิลนี้ยังไม่มีรายการอาบน้ำ
                แก้ไขบิลเพิ่มค่าอาบก่อนรับเงิน
              </span>
            </div>
          )}
          {got > 0 && (
            <div className="mb-3 space-y-1 rounded-petflow-sm bg-paper/60 px-3 py-2 text-xs">
              <div className="flex justify-between text-brown-soft">
                <span>ยอดบิล</span>
                <span>{inv.total.toLocaleString()} ฿</span>
              </div>
              <div className="flex justify-between font-bold text-ok">
                <span>มัดจำ (รับแล้ว)</span>
                <span>−{got.toLocaleString()} ฿</span>
              </div>
              <div className="flex justify-between border-t border-petflow-line pt-1 font-extrabold text-petflow-chocolate">
                <span>รับรอบนี้ให้ครบ</span>
                <span>{due.toLocaleString()} ฿</span>
              </div>
            </div>
          )}
          <ul className="divide-y divide-petflow-line overflow-hidden rounded-petflow-sm border border-petflow-line">
            {rows
              .filter((r) => r.when)
              .map((r) => (
                <li key={r.key}>
                  <button
                    type="button"
                    disabled={!!invoiceBusy}
                    onClick={() => {
                      close();
                      r.run();
                    }}
                    className="flex min-h-[52px] w-full items-center gap-3 px-3 py-2.5 text-left active:bg-paper disabled:opacity-40"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-honey/25 text-petflow-chocolate">
                      <Icon name={r.icon} size={20} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-extrabold text-petflow-chocolate">{r.title}</span>
                      {r.sub && <span className="block truncate text-[11px] text-brown-soft">{r.sub}</span>}
                    </span>
                    <Icon name="chevron" size={16} className="text-brown-faint" />
                  </button>
                </li>
              ))}
          </ul>
          <button
            type="button"
            onClick={close}
            className="mt-3 min-h-[44px] w-full rounded-petflow-sm bg-paper text-sm font-bold text-brown-soft"
          >
            ยกเลิก
          </button>
        </div>
      </div>
    );
  };

  // เรียกเป็นฟังก์ชัน (ไม่ใช่ <Component />) ช่องกรอกยอดจะได้ไม่หลุดโฟกัสทุกครั้งที่พิมพ์
  const partialSheet = () => {
    if (!partialFor) return null;
    const inv = partialFor;
    const remaining = Math.max(0, inv.total - receivedOf(inv));
    const amount = Math.round(Number(partialAmt.replace(/[,\s฿]/g, "")) || 0);
    const over = amount > remaining;
    const ok = amount > 0 && !over && !invoiceBusy;
    const close = () => setPartialFor(null);
    return (
      <div
        className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 sm:items-center sm:p-3"
        onClick={close}
      >
        <div
          className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-card px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3 shadow-petflow sm:rounded-petflow"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-petflow-line sm:hidden" />
          <div className="mb-3 flex items-center gap-3">
            <Avatar name={inv.customerName} />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">รับมัดจำ / บางส่วน</p>
              <p className="truncate text-sm font-extrabold text-petflow-chocolate">
                {inv.customerName} · {inv.catName}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-base font-extrabold text-petflow-chocolate">{remaining.toLocaleString()} ฿</p>
              <p className="text-[10px] text-brown-soft">ยอดค้าง</p>
            </div>
          </div>
          <label className="block text-xs font-bold text-brown-soft">
            รับรอบนี้กี่บาท
            <input
              autoFocus
              inputMode="numeric"
              value={partialAmt}
              onChange={(e) => setPartialAmt(e.target.value)}
              placeholder="เช่น 1000"
              className="mt-1 w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-3 text-lg font-extrabold text-petflow-chocolate"
            />
          </label>
          <p className={`mt-1 text-[11px] ${over ? "font-bold text-red-600" : "text-brown-soft"}`}>
            {over
              ? `เกินยอดที่ค้าง (${remaining.toLocaleString()} บาท)`
              : `ยอดบิล ${inv.total.toLocaleString()} · บิลยังเปิดอยู่ ค้างที่เหลือไว้เก็บทีหลัง`}
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {(
              [
                ["transfer", "wallet", "รับแบบโอน"],
                ["cash", "money", "รับเงินสด"],
              ] as const
            ).map(([m, icon, label]) => (
              <button
                key={m}
                type="button"
                disabled={!ok}
                onClick={() => submitPartial(inv, m)}
                className="flex min-h-[52px] items-center justify-center gap-2 rounded-petflow-sm bg-petflow-chocolate text-sm font-extrabold text-card disabled:opacity-40"
              >
                <Icon name={icon} size={18} />
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={close}
            className="mt-2 min-h-[44px] w-full rounded-petflow-sm bg-paper text-sm font-bold text-brown-soft"
          >
            ยกเลิก
          </button>
        </div>
      </div>
    );
  };

  const sub = "w-full rounded-lg border border-petflow-line bg-paper px-3 py-2 text-sm";
  const field =
    "w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2 text-sm";

  return (
    <div>
      <CreditConfirmModal />
      <RedeemPointsModal />
      <PaySheet />
      {dateFor && (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 sm:items-center sm:p-3"
          onClick={() => setDateFor(null)}
        >
          <div
            className="w-full max-w-sm rounded-t-[28px] bg-card px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4 shadow-petflow sm:rounded-petflow"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-sm font-extrabold text-petflow-chocolate">เปลี่ยนวันที่บิล</p>
            <p className="mt-0.5 text-[11px] text-brown-soft">
              {dateFor.inv.customerName} · {dateFor.inv.catName}
            </p>
            <input
              type="date"
              value={dateFor.date}
              onChange={(e) => setDateFor({ ...dateFor, date: e.target.value })}
              className="mt-3 w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2.5 text-base font-bold text-petflow-chocolate"
            />
            {dateFor.inv.status === "paid" && (
              <p className="mt-2 text-[11px] text-brown-soft">
                บิลปิดแล้ว — วันที่บนใบเสร็จและรายรับของบิลนี้จะเปลี่ยนตามด้วย
              </p>
            )}
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setDateFor(null)}
                className="min-h-[44px] flex-1 rounded-full bg-paper text-sm font-bold text-brown"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={!dateFor.date || invoiceBusy === `${dateFor.inv.id}:set_issue_date`}
                onClick={async () => {
                  const { inv, date } = dateFor;
                  setDateFor(null);
                  await invoiceAction(inv.id, "set_issue_date", `เปลี่ยนวันที่บิลเป็น ${formatThaiDateShort(date)} แล้ว`, undefined, {
                    issueDate: date,
                  });
                }}
                className="min-h-[44px] flex-1 rounded-full bg-gradient-to-r from-honey to-honey-deep text-sm font-extrabold text-petflow-chocolate disabled:opacity-50"
              >
                บันทึก
              </button>
            </div>
          </div>
        </div>
      )}
      {partialSheet()}
      <div className="mb-4 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">Billing</p>
          <h1 className="text-lg font-extrabold text-petflow-chocolate">
            {editingId ? "แก้ไขบิล" : "คิดเงิน · ออกบิล"}
          </h1>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {/* ตรวจบิลเทียบนัดทั้งร้าน — หาบิลซ้ำ/คิดคืนเกิน */}
          <a
            href="/admin/billing/check"
            aria-label="ตรวจบิลซ้ำ"
            title="ตรวจบิลซ้ำ"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-petflow-line bg-card text-petflow-chocolate shadow-petflow-sm"
          >
            <Icon name="search" size={16} />
          </a>
          {/* เรียกดูใบเสร็จ / ใบกำกับภาษี / ใบเสนอราคา ที่เคยออกไปแล้ว */}
          <a
            href="/admin/billing/docs"
            className="flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full border border-petflow-line bg-card px-3.5 text-xs font-extrabold text-petflow-chocolate shadow-petflow-sm"
          >
            <Icon name="doc" size={15} />
            เอกสารที่ออกแล้ว
          </a>
        </div>
      </div>
      {tabs}

      <div className="mb-6 space-y-5 rounded-petflow bg-card p-4 shadow-petflow-sm">
        {/* ── ดึงจากนัด ── */}
        {bookings.length > 0 && (
          <div>
            <button
              type="button"
              onClick={() => setShowBookings((v) => !v)}
              className="flex min-h-[48px] w-full items-center gap-3 rounded-petflow-sm border border-latte/50 bg-latte/10 px-3 py-2 text-left"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-latte/30 text-petflow-chocolate">
                <Icon name="calendar" size={18} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-extrabold text-petflow-chocolate">ดึงจากนัด</span>
                <span className="block text-[11px] text-brown-soft">
                  {bookingGroups.length} นัดที่ยังไม่ได้ออกบิล
                </span>
              </span>
              <Icon
                name="chevron"
                size={16}
                className={`text-brown-faint transition ${showBookings ? "rotate-90" : ""}`}
              />
            </button>
            {showBookings && (
              <ul className="mt-2 max-h-72 divide-y divide-petflow-line overflow-y-auto rounded-petflow-sm border border-petflow-line bg-card">
                {bookingGroups.length === 0 && (
                  <li>
                    <EmptyState icon="calendar" title="ไม่มีนัดค้างออกบิล" />
                  </li>
                )}
                {bookingGroups.map((group) => {
                  const bk = group[0];
                  const cats = new Set(group.map((g) => g.catName)).size;
                  const withBath = bk.service === "room" && group.some((g) => g.service === "groom");
                  return (
                    <li key={group.map((g) => g.id).join(",")}>
                      <button
                        type="button"
                        onClick={() => pickBooking(group)}
                        className="flex w-full items-center gap-3 px-3 py-2.5 text-left active:bg-paper"
                      >
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-honey/25 text-petflow-chocolate">
                          <Icon name={bk.service === "room" ? "bed" : "bath"} size={20} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-bold text-petflow-chocolate">
                              {groupCatNames(group)} · {bk.customerName}
                            </span>
                            {cats > 1 && (
                              <span className="shrink-0 rounded-full bg-latte/25 px-1.5 py-px text-[10px] font-extrabold text-latte-deep">
                                {cats} ตัว
                              </span>
                            )}
                          </span>
                          <span className="block truncate text-[11px] text-brown-soft">
                            {bk.service === "room"
                              ? `${isDayCareStay(bk) ? `Day Care ${bk.checkin}` : `${bk.checkin || "?"} → ${bk.checkout || "?"}`}${bk.room ? ` · ${bk.room}` : ""}`
                              : bk.date || ""}
                            {withBath ? " · + อาบน้ำก่อนกลับ" : ""}
                            {group.length > 1 ? " · บิลใบเดียว" : ""}
                          </span>
                        </span>
                        <Icon name="chevron" size={16} className="text-brown-faint" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {/* แก้บิล: วันที่บิลไว้บนสุด ให้เห็นทันที (ช่องเดิมท้ายฟอร์มอยู่ไกลจนหาไม่เจอ) */}
        {editingId && (
          <label className="flex items-center justify-between gap-3 rounded-petflow-sm border border-honey-deep/40 bg-honey/15 px-3 py-2">
            <span className="flex items-center gap-1.5 text-xs font-extrabold text-petflow-chocolate">
              <Icon name="calendar" size={15} />
              วันที่บิล
            </span>
            <input
              type="date"
              value={issueDate || bangkokToday()}
              onChange={(e) => setIssueDate(e.target.value)}
              className="rounded-full border border-petflow-line bg-card px-3 py-1.5 text-sm font-bold text-petflow-chocolate"
            />
          </label>
        )}

        {/* ── ค้นหาลูกค้า (แบบเดียวกับหน้าจองคิว) ── */}
        <section>
          <SectionLabel>Customer · ลูกค้า</SectionLabel>
          {selected ? (
            <div className="rounded-petflow-sm border border-honey/60 bg-honey/10 px-3 py-3">
              <div className="flex items-center gap-3">
                <Avatar name={selected.name} />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-extrabold text-petflow-chocolate">{selected.name}</span>
                    {selected.isMember && (
                      <span className="shrink-0 rounded-full bg-honey/50 px-1.5 py-px text-[9px] font-extrabold text-petflow-chocolate">
                        MEMBER {selected.memberCredit.toLocaleString()}฿
                      </span>
                    )}
                  </p>
                  <p className="truncate text-[11px] text-brown-soft">
                    {[
                      selected.cats.map((c) => c.name).join(", ") || "—",
                      selected.lineUserId ? "LINE ✓" : "ยังไม่ผูก LINE",
                    ].join(" · ")}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={clearCustomer}
                  className="min-h-[40px] shrink-0 rounded-full bg-card px-3.5 text-xs font-bold text-latte-deep shadow-petflow-sm"
                >
                  เปลี่ยน
                </button>
              </div>
              {(selected.depositCredit ?? 0) > 0 && (
                <p className="mt-2 flex items-center gap-1.5 rounded-lg bg-ok/10 px-2.5 py-1.5 text-[11px] font-bold text-ok">
                  <Icon name="money" size={14} />
                  มีเครดิตมัดจำล่วงหน้า {selected.depositCredit!.toLocaleString()} บาท — ออกบิลนี้จะหักให้อัตโนมัติ
                </p>
              )}
            </div>
          ) : quickSale ? (
            <div className="flex items-center justify-between gap-2 rounded-petflow-sm border border-honey-deep/50 bg-honey/15 px-3 py-2">
              <span className="text-sm font-bold text-petflow-chocolate">
                ⚡ ขายเร็ว ไม่ระบุลูกค้า — ขายสินค้าหน้าร้านอย่างเดียวได้เลย
              </span>
              <button
                type="button"
                onClick={() => {
                  setQuickSale(false);
                  // กลับไปโหมดปกติ (มีลูกค้า/นัด) — คืนแถวอาบน้ำเริ่มต้นให้เหมือนเดิม
                  setItems([newGrooming(undefined, groomPrograms)]);
                }}
                className="shrink-0 text-xs font-bold text-wait"
              >
                ✕ เปลี่ยน
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setQuickSale(true);
                  // ขายเร็วมักเป็นบิลซื้อสินค้าล้วนๆ ไม่มีอาบน้ำ — ล้างแถวอาบน้ำเริ่มต้นทิ้ง
                  // ไม่งั้นค้างเป็นรายการ 450฿ ที่ไม่มีใครตั้งใจขาย ติดไปในบิลโดยไม่รู้ตัว
                  setItems([]);
                }}
                className="mb-2 flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-petflow-sm bg-honey/25 py-2 text-xs font-extrabold text-petflow-chocolate"
              >
                <Icon name="sparkle" size={14} />
                ขายเร็ว ไม่ระบุลูกค้า (ขายของหน้าร้านอย่างเดียว)
              </button>
              <SearchField
                value={search}
                onChange={(v) => {
                  setSearch(v);
                  setShowList(true);
                }}
                placeholder="ค้นหาชื่อ เบอร์ หรือชื่อน้อง"
              />
              <p className="mb-1 mt-3 px-1 text-[11px] font-bold text-brown-soft">
                {search.trim() ? `ผลการค้นหา ${filtered.length} ราย` : "ลูกค้าล่าสุด"}
              </p>
              <ul className="max-h-80 divide-y divide-petflow-line overflow-y-auto rounded-petflow-sm border border-petflow-line bg-card">
                {filtered.length === 0 ? (
                  <li>
                    <EmptyState icon="users" title="ไม่พบลูกค้า" sub="ลองค้นด้วยเบอร์ หรือชื่อน้อง" />
                  </li>
                ) : (
                  filtered.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => pickCustomer(c)}
                        className="flex w-full items-center gap-3 px-3 py-2.5 text-left active:bg-paper"
                      >
                        <Avatar name={c.name} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-bold text-petflow-chocolate">{c.name}</span>
                            {c.lineUserId && (
                              <span className="shrink-0 rounded-full bg-ok/15 px-1.5 py-px text-[9px] font-bold text-ok">
                                LINE
                              </span>
                            )}
                            {c.isMember && (
                              <span className="shrink-0 rounded-full bg-honey/40 px-1.5 py-px text-[9px] font-bold text-petflow-chocolate">
                                MEMBER
                              </span>
                            )}
                          </span>
                          <span className="block truncate text-[11px] text-brown-soft">
                            {[
                              c.phone || "ไม่มีเบอร์",
                              c.cats.length ? c.cats.map((cat) => cat.name).join(", ") : "ยังไม่มีน้องในระบบ",
                            ].join(" · ")}
                          </span>
                        </span>
                        <Icon name="chevron" size={16} className="text-brown-faint" />
                      </button>
                    </li>
                  ))
                )}
              </ul>
            </>
          )}
        </section>

        {/* ── รายการ ── */}
        <section>
          <SectionLabel>Items · รายการ</SectionLabel>
          <div className="space-y-3">
            {items.map((item, i) => {
              const line = computeLine(item, groomPrograms, groomSizeLabels);
              const prog = groomProgram(item.program, groomPrograms);
              const stdUnit = standardUnitPrice(item, groomPrograms);
              const isSpecial =
                item.priceOverride !== undefined && item.priceOverride !== stdUnit;
              const sig = priceSignature(line.label);
              /** ค่ารับ-ส่ง — เลือกเที่ยวเดียว/ไป-กลับแทนช่องจำนวน ราคาเป็นต่อเที่ยว */
              const isTrip = item.kind === "service" && isTransportLabel(item.label);
              const lastTrip = isTrip ? lastTransportPrice(invoices, customerId) : null;
              // น้องตัวไหน (ตัวเดียว) — ราคา/การอาบครั้งก่อนจะดูของตัวนี้ก่อน ไม่ใช่ของทั้งบ้าน
              const pickedPets = parseCatNames(item.catName);
              const onlyPet = (selected?.cats.length || 0) === 1;
              const petName =
                pickedPets.length === 1 ? pickedPets[0] : onlyPet ? selected?.cats[0].name : undefined;
              const isThisPet = petName
                ? (it: { label: string; catName?: string }) => itemIsForPet(it, petName, onlyPet)
                : undefined;
              // เตือนเฉพาะตอนที่ยังคิดราคาปกติอยู่ และราคาเก่าต่างจากราคาปกติจริงๆ
              const past =
                item.kind === "freebie" || item.priceOverride !== undefined || isTrip
                  ? null
                  : findLastPrice(invoices, customerId, sig, isThisPet);
              const petLast =
                item.kind === "grooming" && petName
                  ? lastGroomForPet(invoices, petName, onlyPet, customerId)
                  : null;
              const recall =
                past && past.unitAmount !== stdUnit && !dismissedRecalls.has(sig)
                  ? past
                  : null;
              return (
                <div
                  key={i}
                  className="space-y-2.5 rounded-petflow-sm border border-petflow-line bg-paper/40 p-3"
                >
                  <div className="flex items-center gap-2">
                    <select
                      value={item.cat && billCategories.some((c) => c.id === item.cat) ? `cat:${item.cat}` : item.kind}
                      onChange={(e) =>
                        e.target.value.startsWith("cat:")
                          ? changeCategory(i, e.target.value.slice(4))
                          : changeKind(i, e.target.value as ItemKind)
                      }
                      className="min-h-[40px] min-w-0 flex-1 rounded-lg border border-petflow-line bg-card px-3 py-2 text-sm font-bold"
                    >
                      {/* รายการสินค้าจากกริดเท่านั้นที่มี kind นี้ — ไม่ให้เลือกเองจาก dropdown
                          (เปลี่ยนจาก dropdown จะล้าง productId ทิ้งเสมอ ดู changeKind) แต่ยังต้อง
                          มี option ไว้โชว์ค่าปัจจุบัน ไม่งั้น select จะโชว์ว่างเปล่า */}
                      {item.kind === "product" && (
                        <option value="product" hidden>
                          🛒 สินค้า
                        </option>
                      )}
                      {KIND_OPTIONS.filter((k) => k.id !== "custom").map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.label}
                        </option>
                      ))}
                      {billCategories.map((c) => (
                        <option key={c.id} value={`cat:${c.id}`}>
                          {c.name}
                        </option>
                      ))}
                      <option value="custom">พิมพ์เอง</option>
                    </select>
                    {kindLink(item.kind, item.cat) && (
                      <Link
                        href={kindLink(item.kind, item.cat)!}
                        target="_blank"
                        rel="noopener"
                        title="เพิ่ม/แก้ชื่อและราคาของหมวดนี้ (เปิดแท็บใหม่ บิลนี้ไม่หาย)"
                        className="flex min-h-[40px] shrink-0 items-center gap-1 rounded-lg border border-petflow-line bg-paper px-2.5 text-xs font-bold text-brown-soft active:bg-card"
                      >
                        <Icon name="edit" size={14} />
                        แก้รายการ
                      </Link>
                    )}
                    {items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeItem(i)}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-brown-soft active:bg-paper"
                        aria-label="ลบรายการ"
                      >
                        <Icon name="trash" size={18} />
                      </button>
                    )}
                  </div>

                  {/* บ้านที่มีแมวหลายตัว — ระบุว่ารายการนี้ของน้องตัวไหน
                      โชว์เฉพาะตอนที่ลูกค้ามีแมวมากกว่า 1 ตัว จะได้ไม่รกโดยไม่จำเป็น */}
                  {(selected?.cats.length || 0) > 1 && item.kind !== "freebie" && (
                    <div className="rounded-petflow-sm border border-petflow-line bg-paper px-2.5 py-2">
                      <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold text-brown-soft">
                        <Icon name="paw" size={14} />
                        รายการนี้ของน้องตัวไหน — เลือกได้หลายตัว (เช่น นอนห้องเดียวกัน)
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {selected?.cats.map((c) => {
                          const picked = parseCatNames(item.catName);
                          const key = catKey(c.name);
                          const on = picked.some((n) => catKey(n) === key);
                          return (
                            <button
                              key={c.id || c.name}
                              type="button"
                              onClick={() => {
                                const names = on
                                  ? picked.filter((n) => catKey(n) !== key)
                                  : [...picked, c.name];
                                const next = { ...item, catName: joinCatNames(names) };
                                // ห้องพัก: ค่าตัวที่เกินคิด "ต่อคืน" — ติ๊กเพิ่ม/เอาออกแล้วราคาต่อคืนต้องตามจำนวนน้องทันที
                                // (เมื่อก่อนคิดใหม่เฉพาะตอนเปลี่ยนห้อง ร้านต้องพิมพ์ค่าตัวที่เกินเองแล้วกลายเป็นราคาพิเศษ)
                                if (item.kind === "room") {
                                  const r = rooms.find((x) => x.label === item.roomLabel);
                                  if (r) {
                                    next.roomPrice = stdRoomPrice(r, names, item.season);
                                    if (next.priceOverride === next.roomPrice) next.priceOverride = undefined;
                                  }
                                }
                                // เลือกน้องตัวเดียว → เติมขน/ไซส์ตามที่ตัวนั้นเคยอาบ (โปรแกรมที่เลือกไว้แล้วไม่เปลี่ยน)
                                updateItem(
                                  i,
                                  names.length === 1 && item.priceOverride === undefined
                                    ? prefillGroom(
                                        next,
                                        selected,
                                        names[0],
                                        item.program !== groomPrograms[0]?.id
                                      )
                                    : next
                                );
                              }}
                              className={`flex min-h-[36px] items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold ${
                                on
                                  ? "bg-latte-deep text-white"
                                  : "bg-card text-brown-soft"
                              }`}
                            >
                              {on && <Icon name="check" size={13} strokeWidth={2.4} />}
                              {c.name}
                            </button>
                          );
                        })}
                      </div>
                      {parseCatNames(item.catName).length === 0 && (
                        <p className="mt-1 text-[10px] text-brown-faint">
                          ไม่ติ๊ก = ไม่ระบุตัว (ใช้ได้ปกติ)
                        </p>
                      )}
                    </div>
                  )}

                  {item.kind === "grooming" && (
                    <>
                      <select
                        value={item.program}
                        onChange={(e) => changeProgram(i, e.target.value)}
                        className={sub}
                      >
                        {groomPrograms.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={item.breed}
                          onChange={(e) => updateItem(i, { breed: e.target.value })}
                          className={sub}
                        >
                          {prog?.breeds.map((b) => (
                            <option key={b.breed} value={b.breed}>
                              {b.breed}
                            </option>
                          ))}
                        </select>
                        <select
                          value={item.size}
                          onChange={(e) =>
                            updateItem(i, { size: e.target.value as GroomSize })
                          }
                          className={sub}
                        >
                          {resolveGroomSizes(groomSizeLabels).map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </>
                  )}

                  {item.kind === "room" && (
                    <div className="flex gap-2">
                      <select
                        value={item.roomLabel}
                        onChange={(e) => {
                          const r = rooms.find((x) => x.label === e.target.value);
                          // ค่าห้องเป็นรายห้อง — นับน้องที่อยู่บรรทัดนี้ เพื่อบวกค่าแมวตัวที่เกิน
                          updateItem(i, {
                            roomLabel: e.target.value,
                            roomPrice: r ? stdRoomPrice(r, parseCatNames(item.catName), item.season) : 0,
                          });
                        }}
                        className={`${sub} min-w-0 flex-1`}
                      >
                        <optgroup label="ค้างคืน">
                          {rooms
                            .filter((r) => !r.dayCare)
                            .map((r) => (
                              <option key={r.label} value={r.label}>
                                {r.label} ({r.amount}฿/คืน)
                              </option>
                            ))}
                        </optgroup>
                        <optgroup label={`Day Care (${dayCarePercent(siteConfig)}% ของราคาห้อง ไม่ค้างคืน)`}>
                          {rooms
                            .filter((r) => r.dayCare)
                            .map((r) => (
                              <option key={r.label} value={r.label}>
                                {r.label} ({r.amount}฿/วัน)
                              </option>
                            ))}
                        </optgroup>
                      </select>
                      <div className="flex shrink-0 items-center gap-1">
                        <NumField
                          value={item.nights || 1}
                          min={1}
                          onCommit={(n) => updateItem(i, { nights: n })}
                          className="w-16 rounded-lg border border-petflow-line bg-paper px-2 py-2 text-center text-sm"
                        />
                        <span className="text-xs font-bold text-brown-soft">
                          {isDayCareLabel(item.roomLabel) ? "วัน" : "คืน"}
                        </span>
                      </div>
                    </div>
                  )}
                  {/* ร้านที่คิดราคาตาม Low/High season — เปลี่ยนฤดูของบรรทัดนี้ได้ ราคาคิดใหม่ให้ */}
                  {item.kind === "room" && seasonOn && !isDayCareLabel(item.roomLabel) && (
                    <div className="flex flex-wrap gap-1.5">
                      {([undefined, "low", "high"] as (Season | undefined)[]).map((s) => {
                        const on = item.season === s;
                        return (
                          <button
                            key={s || "none"}
                            type="button"
                            onClick={() => {
                              const r = rooms.find((x) => x.label === item.roomLabel);
                              const roomPrice = r ? stdRoomPrice(r, parseCatNames(item.catName), s) : item.roomPrice;
                              updateItem(i, {
                                season: s,
                                roomPrice,
                                priceOverride: item.priceOverride === roomPrice ? undefined : item.priceOverride,
                              });
                            }}
                            className={`min-h-[32px] rounded-full px-3 py-1 text-[11px] font-bold ${
                              on ? "bg-latte-deep text-white" : "bg-paper text-brown-soft"
                            }`}
                          >
                            {s ? SEASON_LABEL[s] : "ราคาห้องปกติ"}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {item.kind === "service" && item.cat && (() => {
                    const c = billCategories.find((x) => x.id === item.cat);
                    const list = c?.items || [];
                    return list.length === 0 ? (
                      <p className="rounded-lg bg-paper px-3 py-2 text-[11px] text-brown-soft">
                        หัวข้อนี้ยังไม่มีรายการ เพิ่มได้ที่ ตั้งค่า › คิดเงิน
                      </p>
                    ) : (
                      <select
                        value={item.label}
                        onChange={(e) => {
                          const p = list.find((x) => x.label === e.target.value);
                          updateItem(i, { label: e.target.value, amount: p ? p.amount : item.amount, priceOverride: undefined });
                        }}
                        className={sub}
                      >
                        {!list.some((x) => x.label === item.label) && (
                          <option value={item.label}>{item.label || "เลือกรายการ"}</option>
                        )}
                        {list.map((p) => (
                          <option key={p.label} value={p.label}>
                            {p.label} · {p.amount.toLocaleString()} ฿
                          </option>
                        ))}
                      </select>
                    );
                  })()}

                  {item.kind === "service" && !item.cat && (
                    <select
                      value={item.label}
                      onChange={(e) => {
                        const p = servicePresets.find((x) => x.label === e.target.value);
                        updateItem(i, {
                          label: e.target.value,
                          amount: p ? servicePriceFor(p) : item.amount,
                        });
                      }}
                      className={sub}
                    >
                      {servicePresets.map((p) => (
                        <option key={p.label} value={p.label}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  )}

                  {item.kind === "product" &&
                    (posProducts.length === 0 ? (
                      <p className="rounded-lg bg-paper px-3 py-2 text-[11px] text-brown-soft">
                        ยังไม่มีสินค้า เพิ่มได้ที่แท็บ ขายหน้าร้าน › สินค้า
                      </p>
                    ) : (
                      <select
                        value={item.productId || ""}
                        onChange={(e) => {
                          const p = posProducts.find((x) => x.id === e.target.value);
                          if (p) updateItem(i, { productId: p.id, label: p.name, amount: p.price, priceOverride: undefined });
                        }}
                        className={sub}
                      >
                        {!posProducts.some((p) => p.id === item.productId) && (
                          <option value={item.productId || ""}>{item.label || "เลือกสินค้า"}</option>
                        )}
                        {posProducts.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} · {p.price.toLocaleString()} ฿
                            {p.trackStock ? ` (เหลือ ${p.stock})` : ""}
                          </option>
                        ))}
                      </select>
                    ))}

                  {item.kind === "package" && courseOffers.length > 0 && (
                    <select
                      value={item.offerId || (item.customCredit ? CUSTOM_CREDIT : "")}
                      onChange={(e) => {
                        const o = courseOffers.find((x) => x.id === e.target.value);
                        updateItem(
                          i,
                          o
                            ? { offerId: o.id, label: o.name, amount: o.price, priceOverride: undefined, customCredit: undefined, creditBonus: undefined }
                            : e.target.value === CUSTOM_CREDIT
                            ? {
                                offerId: undefined,
                                customCredit: true,
                                creditBonus: undefined,
                                label: "เติมเครดิต Member",
                                amount: 0,
                                qty: 1,
                                priceOverride: undefined,
                              }
                            : { offerId: undefined, customCredit: undefined, creditBonus: undefined }
                        );
                      }}
                      className={sub}
                    >
                      <option value="">— เลือกคอร์สที่ตั้งไว้ (หรือพิมพ์ชื่อเองด้านล่าง) —</option>
                      {(creditAnyOn || item.customCredit) && (
                        <option value={CUSTOM_CREDIT}>💳 เติมเครดิต Member ยอดเท่าไหร่ก็ได้ (แถมตามโปร)</option>
                      )}
                      {courseOffers.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name} · {courseOfferDetail(o)} · {o.price.toLocaleString()} ฿
                          {o.active ? "" : " (โปรลับ)"}
                        </option>
                      ))}
                    </select>
                  )}
                  {(item.kind === "custom" || item.kind === "package") && (
                    <input
                      value={item.label}
                      onChange={(e) => updateItem(i, { label: e.target.value })}
                      placeholder={
                        item.kind === "package"
                          ? "ชื่อคอร์ส/แพ็กเกจ เช่น Member Package 10,000"
                          : "พิมพ์ชื่อรายการ"
                      }
                      className={sub}
                    />
                  )}
                  {item.kind === "package" && !item.offerId && item.customCredit && (() => {
                    const auto = creditBonusFor(line.amount, courseOffers);
                    const bonus = creditBonusOfLine(item, line.amount);
                    const tiers = creditTiers(courseOffers);
                    return (
                      <div className="space-y-1.5 rounded-lg bg-honey/15 px-3 py-2">
                        <p className="text-[11px] text-brown-soft">
                          ใส่ยอดที่ลูกค้าจ่ายในช่องราคาด้านล่าง · แถมคิดตามโปรเครดิตที่ตั้งไว้ในขายคอร์ส
                          {tiers.length > 0
                            ? ` (${tiers
                                .map((t) => `${t.price.toLocaleString()} แถม ${tierBonus(t).toLocaleString()}`)
                                .join(" · ")})`
                            : " (ยังไม่ได้ตั้งโปรเครดิต)"}
                        </p>
                        <div className="flex items-center gap-2">
                          <span className="shrink-0 text-[11px] font-bold text-brown-soft">แถมเครดิต</span>
                          <NumField
                            value={bonus}
                            min={0}
                            onCommit={(n) => updateItem(i, { creditBonus: n === auto.bonus ? undefined : n })}
                            className="h-10 w-24 rounded-lg border border-petflow-line bg-paper px-3 text-right text-sm font-bold"
                          />
                          <span className="text-[11px] text-brown-faint">บาท</span>
                          {item.creditBonus != null && item.creditBonus !== auto.bonus && (
                            <button
                              type="button"
                              onClick={() => updateItem(i, { creditBonus: undefined })}
                              className="text-[11px] font-bold text-latte-deep underline"
                            >
                              ใช้ตามโปร ({auto.bonus.toLocaleString()})
                            </button>
                          )}
                        </div>
                        {line.amount + bonus > 0 && (
                          <p className="text-xs font-bold text-petflow-chocolate">
                            ลูกค้าได้เครดิตรวม {(line.amount + bonus).toLocaleString()} บาท
                            <span className="font-normal text-brown-soft">
                              {" "}(จ่าย {line.amount.toLocaleString()} + แถม {bonus.toLocaleString()}
                              {item.creditBonus == null && auto.tier ? ` ตามโปร ${auto.tier.name}` : ""})
                            </span>
                          </p>
                        )}
                      </div>
                    );
                  })()}
                  {item.kind === "package" && (
                    <p className="text-[10px] text-brown-faint">
                      {(item.offerId && courseOffers.find((o) => o.id === item.offerId)?.kind === "credit") ||
                      (!item.offerId && item.customCredit)
                        ? "จ่ายบิลแล้วระบบเติมเครดิต Member (รวมยอดแถม) ให้ลูกค้าเอง · "
                        : item.offerId
                        ? "จ่ายบิลแล้วระบบเพิ่มคอร์สนี้ให้ลูกค้าเอง · "
                        : "พิมพ์ชื่อเอง = แค่ลงยอดในบิล ต้องไปเพิ่มคอร์สให้ลูกค้าเองที่หน้าลูกค้า · "}
                      ยอดนี้ไม่นับเป็นฐานแต้ม — ลูกค้าจะได้แต้มตอนเอาคอร์สมาใช้บริการ
                      (คอร์สแบบเครดิตได้แต้มตอนเติมอยู่แล้ว)
                    </p>
                  )}

                  {item.kind === "freebie" && (
                    <>
                      <input
                        value={item.label}
                        onChange={(e) => updateItem(i, { label: e.target.value })}
                        placeholder="ของแถม (เช่น กล้องวงจรปิด)"
                        list={`freebies-${i}`}
                        className={sub}
                      />
                      <datalist id={`freebies-${i}`}>
                        {freebiePresets.map((f) => (
                          <option key={f} value={f} />
                        ))}
                      </datalist>
                    </>
                  )}

                  {/* จำนวนชิ้น — ซื้อหลายอันไม่ต้องเพิ่มทีละบรรทัด
                      ห้องพักไม่มีช่องนี้ เพราะคิดเป็น "คืน" อยู่แล้ว */}
                  {isTrip && (
                    <div className="space-y-1">
                      <Segmented
                        value={(item.qty || 1) >= 2 ? "2" : "1"}
                        onChange={(v) => updateItem(i, { qty: Number(v) })}
                        options={[
                          { id: "1", label: "เที่ยวเดียว" },
                          { id: "2", label: "ไป-กลับ ×2" },
                        ]}
                      />
                      <p className="text-[11px] text-brown-faint">
                        {line.unitAmount.toLocaleString()} ฿/เที่ยว × {line.qty} = {line.amount.toLocaleString()} ฿
                        {lastTrip
                          ? ` · ครั้งก่อนจ่าย ${lastTrip.unitAmount.toLocaleString()} ฿/เที่ยว${
                              lastTrip.when ? ` (${lastTrip.when.slice(0, 10)})` : ""
                            }`
                          : ""}
                      </p>
                    </div>
                  )}

                  {item.kind !== "room" && item.kind !== "freebie" && !isTrip && (
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-bold text-brown-soft">{item.roomLine ? "จำนวนคืน" : "จำนวน"}</span>
                      <button
                        type="button"
                        onClick={() =>
                          updateItem(i, { qty: Math.max(1, (item.qty || 1) - 1) })
                        }
                        className="h-10 w-10 shrink-0 rounded-full border border-petflow-line bg-card text-base font-extrabold text-brown disabled:opacity-40"
                        disabled={(item.qty || 1) <= 1}
                        aria-label="ลดจำนวน"
                      >
                        −
                      </button>
                      <NumField
                        value={item.qty || 1}
                        min={1}
                        onCommit={(n) => updateItem(i, { qty: n })}
                        className="h-10 w-14 rounded-lg border border-petflow-line bg-paper px-2 text-center text-sm font-bold"
                      />
                      <button
                        type="button"
                        onClick={() => updateItem(i, { qty: (item.qty || 1) + 1 })}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-petflow-line bg-card text-brown"
                        aria-label="เพิ่มจำนวน"
                      >
                        <Icon name="plus" size={16} strokeWidth={2.2} />
                      </button>
                      {(item.qty || 1) > 1 && (
                        <span className="text-[11px] text-brown-faint">
                          {line.unitAmount.toLocaleString()} ฿ × {line.qty}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-[11px] text-brown-faint">
                      {line.label}
                    </span>
                    {item.kind === "freebie" ? (
                      <span className="flex shrink-0 items-center gap-1 text-sm font-extrabold text-ok">
                        <Icon name="gift" size={16} />
                        ฟรี
                      </span>
                    ) : (
                      <div className="flex shrink-0 items-center gap-1.5">
                        {item.kind === "room" ? (
                          // ราคาในช่องคือ "ต่อคืน" (รวมค่าตัวที่เกินแล้ว) — ยอดคือ ราคาต่อคืน × จำนวนคืน ก่อนส่วนลด
                          <span className="text-[10px] text-brown-faint">
                            × {line.qty} คืน = {(line.unitAmount * line.qty).toLocaleString()} ฿
                          </span>
                        ) : (item.qty || 1) > 1 ? (
                          <span className="text-[10px] text-brown-faint">
                            = {line.amount.toLocaleString()} ฿
                          </span>
                        ) : null}
                        <NumField
                          value={line.unitAmount}
                          min={0}
                          onCommit={(n) => setUnitPrice(i, n)}
                          className={`h-10 w-24 rounded-lg border bg-paper px-3 text-right text-sm font-bold ${
                            isSpecial
                              ? "border-honey-deep text-honey-deep"
                              : "border-petflow-line"
                          }`}
                        />
                      </div>
                    )}
                  </div>

                  {item.kind !== "freebie" && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-brown-soft">
                      <span className="flex items-center gap-1">
                        <Icon name="ticket" size={14} />
                        ลดเฉพาะรายการนี้
                      </span>
                      <NumField
                        value={item.discount || 0}
                        min={0}
                        onCommit={(n) => updateItem(i, { discount: n || undefined })}
                        className="h-9 w-16 rounded-lg border border-petflow-line bg-paper px-2 text-right text-xs font-bold"
                      />
                      <select
                        value={item.discountMode || "baht"}
                        onChange={(e) =>
                          updateItem(i, { discountMode: e.target.value as "baht" | "percent" })
                        }
                        className="h-9 rounded-lg border border-petflow-line bg-paper px-1.5 text-xs"
                      >
                        <option value="baht">บาท</option>
                        <option value="percent">%</option>
                      </select>
                      {(item.discount || 0) > 0 && (
                        <span className="text-ok">
                          = {line.amount.toLocaleString()} ฿
                        </span>
                      )}
                      {!(item.discount || 0) && line.discountName && (
                        <span className="text-ok">
                          {line.discountName} -{line.discountPercent}% = {line.amount.toLocaleString()} ฿
                        </span>
                      )}
                    </div>
                  )}

                  {isSpecial && (
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-honey/15 px-2.5 py-1">
                      <span className="flex items-center gap-1 text-[11px] font-bold text-brown">
                        <Icon name="star" size={14} />
                        ราคาพิเศษ (ปกติ {stdUnit.toLocaleString()} ฿)
                      </span>
                      <button
                        type="button"
                        onClick={() => updateItem(i, { priceOverride: undefined })}
                        className="min-h-[32px] px-1 text-[11px] font-bold text-latte-deep underline"
                      >
                        ใช้ราคาปกติ
                      </button>
                    </div>
                  )}

                  {petLast && (
                    <p className="flex items-start gap-1 text-[11px] text-brown-soft">
                      <Icon name="paw" size={13} />
                      <span>
                        ครั้งก่อน{petName}: {petLast.programName} · {petLast.breed} · {petLast.sizeLabel} ·{" "}
                        <b className="text-brown">฿{petLast.unitAmount.toLocaleString()}</b>
                        {petLast.when ? ` (${petLast.when.slice(0, 10)})` : ""}
                      </span>
                    </p>
                  )}

                  {/* เคยให้ราคาอื่นกับลูกค้าคนนี้มาก่อน — ถามก่อน ไม่เปลี่ยนให้เอง
                      เพราะราคาพิเศษครั้งก่อนอาจเป็นโปรที่จบไปแล้ว */}
                  {recall && (
                    <div className="rounded-lg border border-honey-deep/40 bg-honey/10 px-2 py-1.5">
                      <p className="flex items-start gap-1 text-[11px] font-bold text-brown">
                        <Icon name="clock" size={14} />
                        ครั้งก่อนลูกค้าคนนี้จ่าย {recall.unitAmount.toLocaleString()} ฿
                        {recall.when ? ` (${recall.when.slice(0, 10)})` : ""} · ราคาปกติ{" "}
                        {stdUnit.toLocaleString()} ฿
                      </p>
                      <div className="mt-1.5 flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => setUnitPrice(i, recall.unitAmount)}
                          className="min-h-[36px] flex-1 rounded-full bg-honey-deep/80 px-3 text-[11px] font-extrabold text-petflow-chocolate"
                        >
                          ใช้ราคาเดิม {recall.unitAmount.toLocaleString()} ฿
                        </button>
                        <button
                          type="button"
                          onClick={() => dismissRecall(sig)}
                          className="min-h-[36px] flex-1 rounded-full border border-petflow-line bg-card px-3 text-[11px] font-bold text-brown-soft"
                        >
                          ใช้ราคาปกติ
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() =>
                setItems((prev) => [...prev, prefillGroom(newGrooming(undefined, groomPrograms), selected)])
              }
              className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-petflow-sm border border-dashed border-latte/60 bg-latte/10 py-2.5 text-sm font-extrabold text-latte-deep transition active:scale-[.98]"
            >
              <Icon name="plus" size={18} />
              เพิ่มรายการ
            </button>
            <button
              type="button"
              onClick={() => setShowProductPicker((v) => !v)}
              className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-petflow-sm border border-dashed border-sky-deep/50 bg-sky/20 py-2.5 text-sm font-extrabold text-sky-deep transition active:scale-[.98]"
            >
              <Icon name="cart" size={18} />
              เพิ่มสินค้า
            </button>
          </div>

          {showProductPicker && (
            <div className="mt-2 rounded-petflow-sm border border-petflow-line bg-card p-2.5">
              {products.length === 0 ? (
                <EmptyState icon="bag" title="ยังไม่มีสินค้า" sub="ไปเพิ่มที่เมนู “สินค้าหน้าร้าน” ก่อน" />
              ) : (
                <>
                  <div className="mb-2 flex gap-1.5 overflow-x-auto">
                    {["ทั้งหมด", ...new Set(products.map((p) => p.category).filter(Boolean))].map(
                      (t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setProductTab(t)}
                          className={`shrink-0 rounded-full px-3 py-1.5 text-[11px] font-bold transition ${
                            productTab === t
                              ? "bg-honey/40 text-petflow-chocolate"
                              : "bg-paper text-brown-soft"
                          }`}
                        >
                          {t}
                        </button>
                      )
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {products
                      .filter((p) => productTab === "ทั้งหมด" || p.category === productTab)
                      .map((p) => {
                        const outOfStock = p.stockCount <= 0;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            disabled={outOfStock}
                            onClick={() => addProduct(p)}
                            className="relative flex flex-col items-center gap-1 rounded-petflow-sm border border-petflow-line bg-paper/50 p-2 text-center transition active:scale-[.97] disabled:opacity-40"
                          >
                            <span className="relative flex h-14 w-14 items-center justify-center overflow-hidden rounded-petflow-sm bg-card">
                              {p.imageUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={p.imageUrl}
                                  alt=""
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <Icon name="bag" size={20} className="text-brown-soft" />
                              )}
                              {outOfStock && (
                                <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-[10px] font-extrabold text-white">
                                  หมด
                                </span>
                              )}
                            </span>
                            <span className="line-clamp-2 text-[10px] font-bold text-brown">
                              {p.name}
                            </span>
                            <span className="text-[10px] font-extrabold text-latte-deep">
                              {p.price.toLocaleString()}฿
                            </span>
                          </button>
                        );
                      })}
                  </div>
                </>
              )}
            </div>
          )}
        </section>

        {/* ── โปร + ส่วนลด ── */}
        <section>
        <SectionLabel>Discount · โปร / ส่วนลด</SectionLabel>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-xs font-bold text-brown-soft">
            <span className="flex items-center justify-between gap-2">
              โปรโมชั่น
              <Link
                href="/admin/promos"
                className="text-[11px] font-bold text-latte-deep underline-offset-2 hover:underline"
              >
                + ตั้งโปร
              </Link>
            </span>
            {/* โปรทุกแบบอยู่ในรายการโปรเดียว: ลดทั้งบิล / ลดเฉพาะรายการ / แถมคืนฟรี / แต้ม */}
            <select
              value={promoId}
              onChange={(e) => {
                // แก้บิลเดิมแล้วเปลี่ยน/เลิกโปรลดเฉพาะรายการ — ส่วนลดของโปรเดิมโหลดมาเป็นส่วนลดรายการ
                // ต้องถอดออกด้วย ไม่งั้นเลือก "ไม่ใช้โปร" แล้วส่วนลดยังค้างอยู่ในบิล (แก้แล้วไม่หาย)
                const oldLp = promoAsLinePromo(promos.find((p) => p.id === promoId));
                if (oldLp) {
                  const fromOld = (n?: string) => !!n && (n === oldLp.name || n.startsWith(`${oldLp.name} แถม `));
                  setItems((prev) =>
                    prev.map((it) =>
                      fromOld(it.discountName)
                        ? { ...it, discount: undefined, discountMode: undefined, discountName: undefined }
                        : it
                    )
                  );
                }
                setPromoId(e.target.value);
                setLineFromEdit(false);
              }}
              className={`mt-1 min-h-[40px] ${field}`}
            >
              <option value="">ไม่ใช้โปร</option>
              {promos.map((p) => {
                const lp = promoAsLinePromo(p);
                return (
                  <option key={p.id} value={p.id}>
                    {p.title.th}
                    {lp
                      ? ` (${billRuleLabel(lp)})`
                      : `${p.discountPercent ? ` (${p.discountPercent}%)` : ""}${p.discountAmount ? ` (-${p.discountAmount}฿)` : ""}`}
                  </option>
                );
              })}
            </select>
            {linePromo && (
              <span className={`mt-1 block text-[11px] font-bold ${linePromoOff > 0 ? "text-ok" : "text-wait"}`}>
                {isFreeNightsPromo(linePromo)
                  ? `จอง ${linePromo.freeEvery} คืน แถมฟรี ${linePromo.freeNights} คืน · ห้องพัก`
                  : `ลด ${linePromo.percent}% เฉพาะ ${
                      LINE_PROMO_KINDS.filter((k) => linePromo.kinds.includes(k.id))
                        .map((k) => k.label)
                        .join(" · ") || "—"
                    }`}
                {linePromoOff > 0
                  ? ` = -${linePromoOff.toLocaleString()} บาท`
                  : !linePromoOk
                    ? isFreeNightsPromo(linePromo)
                      ? ` (ต้องพักครบ ${linePromo.freeEvery! + linePromo.freeNights!} คืน บิลนี้ยังไม่ถึง)`
                      : ` (ต้องพักตั้งแต่ ${linePromo.minNights} คืน บิลนี้ยังไม่ถึง)`
                    : " (บิลนี้ยังไม่มีรายการที่เข้าโปร)"}
              </span>
            )}
            {promoWarning && (
              <span className="mt-1 flex items-start gap-1 text-[11px] font-bold text-wait">
                <Icon name="alert" size={13} className="mt-px shrink-0" />
                {promoWarning}
              </span>
            )}
            {newCustomerInfo?.isNew && !editingId && (
              <span className="mt-1 flex items-start gap-1 text-[11px] font-bold text-ok">
                <Icon name="sparkle" size={13} className="mt-px shrink-0" />
                {newCustomerInfo.promoLabel
                  ? promoId
                    ? `ลูกค้าใหม่ — ใส่โปร "${newCustomerInfo.promoLabel}" ให้แล้ว`
                    : "ลูกค้าใหม่ — เอาโปรลูกค้าใหม่ออกแล้ว"
                  : "ลูกค้าใหม่ — ยังไม่มีโปรลูกค้าใหม่ (ตั้งได้ที่หน้าโปรโมชั่น)"}
              </span>
            )}
          </label>
          <label className="block text-xs font-bold text-brown-soft">
            ส่วนลดเพิ่ม
            <div className="mt-1 flex gap-1.5">
              <NumInput
                type="number"
                min="0"
                max={discountMode === "percent" ? 100 : undefined}
                inputMode="numeric"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                placeholder="0"
                className={`min-h-[40px] min-w-0 flex-1 ${field}`}
              />
              <Segmented
                value={discountMode}
                onChange={setDiscountMode}
                options={[
                  { id: "baht", label: "฿" },
                  { id: "percent", label: "%" },
                ]}
                className="w-28 shrink-0"
              />
            </div>
            {discountMode === "percent" && discountInput > 0 && (
              <span className="mt-1 block text-[10px] font-normal text-brown-faint">
                ลด {Math.min(100, discountInput)}% = {manualDiscount.toLocaleString()} บาท
              </span>
            )}
          </label>

          {customerCoupons.length > 0 && (
            <div>
              <span className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-brown-soft">
                <Icon name="ticket" size={14} />
                คูปองของลูกค้า (แตะเพื่อใช้ · เลือกได้หลายใบ)
              </span>
              <div className="flex flex-wrap gap-2">
                {customerCoupons.map((cp) => (
                  <button
                    key={cp.id}
                    type="button"
                    onClick={() =>
                      setCouponIds((prev) =>
                        prev.includes(cp.id) ? prev.filter((x) => x !== cp.id) : [...prev, cp.id]
                      )
                    }
                    className={`flex min-h-[40px] items-center gap-1 rounded-full px-3.5 py-2 text-xs font-bold ${
                      couponIds.includes(cp.id)
                        ? "bg-latte-deep text-card"
                        : "bg-paper text-brown-soft"
                    }`}
                  >
                    {couponIds.includes(cp.id) && <Icon name="check" size={13} strokeWidth={2.4} />}฿{cp.amount} · {cp.reason}
                  </button>
                ))}
              </div>
            </div>
          )}

          {selected && pointRewards.length > 0 && (
            <div>
              <span className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-brown-soft">
                <Icon name="gift" size={14} />
                แลกแต้มแทนลูกค้า (มี {(selected.points ?? 0).toLocaleString()} แต้ม)
              </span>
              <div className="flex flex-wrap gap-2">
                {pointRewards.map((r) => {
                  const short = (selected.points ?? 0) < r.points;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      disabled={short || !!redeeming}
                      onClick={() => redeemPointsInForm(r)}
                      className="flex min-h-[40px] items-center gap-1 rounded-full bg-paper px-3.5 py-2 text-xs font-bold text-brown-soft disabled:opacity-40"
                    >
                      {redeeming === r.id ? "กำลังแลก…" : `${r.points.toLocaleString()} แต้ม → ลด ฿${r.value.toLocaleString()}`}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {customerPackages.length > 0 && !editingHasPackage && (
            <div>
              <span className="mb-1.5 flex items-start gap-1.5 text-xs font-bold text-brown-soft">
                <Icon name="ticket" size={14} />
                คอร์สของลูกค้า (ใช้ร่วมกันได้ทั้งบ้าน)
              </span>
              <div className="flex flex-wrap gap-2">
                {customerPackages.map((pk) => (
                  <button
                    key={pk.id}
                    type="button"
                    disabled={pk.locked && packageId !== pk.id}
                    title={
                      pk.locked
                        ? `ค้างจ่าย ${(pk.outstanding || 0).toLocaleString()} บาท — ต้องจ่ายครบก่อนใช้`
                        : undefined
                    }
                    onClick={() => {
                      setPackageTouched(true);
                      setPackageId((prev) => (prev === pk.id ? "" : pk.id));
                    }}
                    className={`flex min-h-[40px] items-center gap-1 rounded-full px-3.5 py-2 text-left text-xs font-bold disabled:opacity-50 ${
                      packageId === pk.id ? "bg-sage text-card" : "bg-paper text-brown-soft"
                    }`}
                  >
                    {packageId === pk.id && <Icon name="check" size={13} strokeWidth={2.4} />}
                    {pk.roomType && <Icon name="bed" size={14} />}
                    {pk.roomType ? pk.roomLabel || pk.name : pk.name}
                    {pk.groomProgram &&
                      !pk.name.includes(groomProgramName(pk.groomProgram, groomPrograms) || "\u0000") &&
                      ` · ${groomProgramName(pk.groomProgram, groomPrograms) || "โปรแกรมที่ลบไปแล้ว"}`}{" "}
                    (เหลือ{" "}
                    {pk.totalUses - pk.usedUses}/{pk.totalUses} {pk.unit === "night" ? "คืน" : "ครั้ง"})
                    {pk.locked && ` · ค้างจ่าย ${(pk.outstanding || 0).toLocaleString()}`}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        </section>

        {pickedPackage?.unit === "night" && (
          <p className="rounded-petflow-sm bg-sage/15 px-3 py-2 text-[11px] font-bold text-ok">
            {nightsToUse > 0
              ? `หักคอร์ส ${nightsToUse} คืน (คลุมค่าห้าง ${nightsCover.toLocaleString()} บาท)`.replace(
                  "ค่าห้าง",
                  "ค่าห้อง"
                )
              : pickedPackage.roomType && billHasRoom
                ? `คอร์สนี้ใช้ได้กับ${pickedPackage.roomLabel || "ห้องอีกประเภท"}เท่านั้น — ห้องในบิลนี้ไม่ตรง`
                : "บิลนี้ไม่มีรายการห้องพัก หรือคอร์สหมดคืนแล้ว — ยังหักไม่ได้"}
            {nightsToUse > 0 && nightsOnBill > nightsToUse && (
              <span className="block font-normal text-brown-soft">
                บิลนี้พัก {nightsOnBill} คืน แต่คอร์สเหลือ {nightsToUse} คืน — ส่วนที่เกินคิดเงินตามปกติ
              </span>
            )}
          </p>
        )}

        {pickedPackage?.groomProgram && (
          <p className="rounded-petflow-sm bg-sage/15 px-3 py-2 text-[11px] font-bold text-ok">
            {programUsesToUse > 0
              ? `หักคอร์ส ${programUsesToUse} ครั้ง (คลุมค่า${
                  groomProgramName(pickedPackage.groomProgram, groomPrograms) || "โปรแกรมนี้"
                } ${programCover.toLocaleString()} บาท)`
              : `คอร์สนี้ใช้ได้กับ${
                  groomProgramName(pickedPackage.groomProgram, groomPrograms) || "โปรแกรมอื่น"
                }เท่านั้น — บิลนี้ยังไม่มีรายการโปรแกรมนี้`}
            {programUsesToUse > 0 && programUsesOnBill > programUsesToUse && (
              <span className="block font-normal text-brown-soft">
                บิลนี้อาบ {programUsesOnBill} ครั้ง แต่คอร์สเหลือ {programUsesToUse} ครั้ง — ส่วนที่เกินคิดเงินตามปกติ
              </span>
            )}
          </p>
        )}

        {suggestedPromo && promoId !== suggestedPromo.id && !editingId && (
          <button
            type="button"
            onClick={() => {
              setPromoId(suggestedPromo.id);
              setLineFromEdit(false);
            }}
            className="flex w-full items-center gap-1.5 rounded-petflow-sm bg-sage/15 px-3 py-2 text-left text-[11px] font-bold text-ok"
          >
            <Icon name="sparkle" size={14} />
            ลูกค้าคนนี้มีสิทธิ์โปร &quot;{suggestedPromo.label}&quot; · กดเพื่อใช้
          </button>
        )}

        {/* ── สรุปยอด ── */}
        <div className="space-y-1.5 rounded-petflow-sm bg-paper/70 px-3.5 py-3 text-sm">
          <div className="flex justify-between text-brown-soft">
            <span>ยอดรวม</span>
            <span>{subtotal.toLocaleString()} ฿</span>
          </div>
          {(promoDiscount > 0 || manualDiscount > 0) && (
            <div className="flex justify-between text-wait">
              <span>ส่วนลด</span>
              <span>-{(promoDiscount + manualDiscount).toLocaleString()} ฿</span>
            </div>
          )}
          {couponAmount > 0 && (
            <div className="flex justify-between text-wait">
              <span>คูปอง</span>
              <span>-{couponAmount.toLocaleString()} ฿</span>
            </div>
          )}
          <div className="flex justify-between border-t border-petflow-line pt-1 text-base font-extrabold text-petflow-chocolate">
            <span>ยอดสุทธิ</span>
            <span>{total.toLocaleString()} ฿</span>
          </div>
          {/* มัดจำของบิลนี้ (ถ้ามี) — กด % หรือใส่เอง */}
          <div className="flex items-center justify-between gap-2 border-t border-petflow-line pt-1.5">
            <span className="text-xs font-bold text-brown-soft">มัดจำ (ถ้ามี)</span>
            <NumInput
              type="number"
              min="0"
              inputMode="numeric"
              placeholder="0"
              value={billDeposit}
              onChange={(e) => {
                setBillDeposit(e.target.value);
                setBillDepPct(null);
              }}
              className="h-10 w-24 rounded-lg border border-petflow-line bg-card px-3 text-right text-sm"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {depositPctOptions.map((pct) => {
              const amt = Math.round((total * pct) / 100);
              return (
                <button
                  key={pct}
                  type="button"
                  disabled={total <= 0}
                  onClick={() => {
                    setBillDeposit(String(amt));
                    setBillDepPct(pct);
                  }}
                  className={`min-h-[36px] flex-1 rounded-full px-2.5 py-1.5 text-xs font-bold disabled:opacity-40 ${
                    billDepPct === pct
                      ? "bg-honey text-petflow-chocolate"
                      : "bg-card text-brown-soft"
                  }`}
                >
                  {pct}%{pct === shopDepositPct ? " ★" : ""}
                </button>
              );
            })}
            {billDeposit && (
              <button
                type="button"
                onClick={() => {
                  setBillDeposit("");
                  setBillDepPct(null);
                }}
                className="min-h-[36px] rounded-full px-2.5 py-1.5 text-xs font-bold text-wait"
              >
                ล้าง
              </button>
            )}
          </div>
          {depositAmount > 0 && (
            <div className="flex justify-between font-extrabold text-wait">
              <span>คงเหลือ (เก็บทีหลัง)</span>
              <span>{remaining.toLocaleString()} ฿</span>
            </div>
          )}
        </div>

        {summaryPreview && (
          <PreviewSendModal
            messages={summaryPreview.messages}
            sending={sending}
            onConfirm={confirmSummarySend}
            onCancel={() => setSummaryPreview(null)}
          />
        )}
        {/* ── สรุป (ก๊อป / ส่ง LINE ให้ลูกค้า) — เลือกแบบ แล้วกดส่งปุ่มเดียว ── */}
        <section className="rounded-petflow-sm border border-petflow-line bg-card p-3">
          <SectionLabel>Summary · สรุปให้ลูกค้า</SectionLabel>
          <Segmented
            value={summaryMode}
            onChange={setSummaryMode}
            options={[
              { id: "booking", label: "การจอง" },
              { id: "deposit", label: "มัดจำ" },
              { id: "full", label: "ยอดเต็ม" },
            ]}
          />
          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              onClick={() => sendSummaryLine(summaryMode)}
              disabled={!selected || sending}
              className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-full bg-[#06C755]/15 px-4 text-sm font-extrabold text-[#06883c] disabled:opacity-40"
            >
              <Icon name="send" size={16} />
              {sending ? "กำลังส่ง…" : "ส่ง LINE"}
            </button>
            <button
              type="button"
              onClick={() => copySummary(summaryMode)}
              disabled={!selected}
              aria-label="ก๊อปข้อความสรุป"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-paper text-brown disabled:opacity-40"
            >
              <Icon name={copied ? "check" : "copy"} size={18} />
            </button>
          </div>
          {copied && (
            <p className="mt-2 text-center text-[11px] font-bold text-ok">ก๊อปข้อความแล้ว — เอาไปแปะแชทลูกค้าได้เลย</p>
          )}
        </section>

        <label className="flex items-center justify-between gap-3 rounded-petflow-sm border border-petflow-line bg-card px-3 py-2">
          <span className="flex items-center gap-1.5 text-xs font-extrabold text-petflow-chocolate">
            <Icon name="calendar" size={15} />
            วันที่ออกบิล
          </span>
          <span className="flex items-center gap-2">
            {issueDate && issueDate !== bangkokToday() && (
              <button
                type="button"
                onClick={() => setIssueDate("")}
                className="text-[11px] font-bold text-latte-deep underline"
              >
                วันนี้
              </button>
            )}
            <input
              type="date"
              value={issueDate || bangkokToday()}
              onChange={(e) => setIssueDate(e.target.value)}
              className="rounded-full border border-petflow-line bg-paper px-3 py-1.5 text-sm font-bold text-petflow-chocolate"
            />
          </span>
        </label>

        <button
          type="button"
          disabled={creating}
          onClick={createBill}
          className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-petflow-sm bg-gradient-to-r from-honey to-honey-deep py-3 text-sm font-extrabold text-petflow-chocolate shadow-petflow-sm disabled:opacity-60"
        >
          {!creating && <Icon name={editingId ? "check" : "receipt"} size={18} />}
          {creating
            ? "กำลังบันทึก…"
            : editingId
              ? "บันทึกการแก้ไขบิล"
              : `ออกบิล · ${total.toLocaleString()} ฿`}
        </button>
        {editingId && (
          <button
            type="button"
            onClick={resetForm}
            className="-mt-2 min-h-[40px] w-full rounded-petflow-sm py-2 text-xs font-bold text-brown-soft"
          >
            ยกเลิกการแก้ไข
          </button>
        )}
      </div>

      <div id="bills" className="scroll-mt-20" />
      <SectionLabel
        action={(() => {
          const pending = invoices.filter(isOpenBill);
          // มัดจำที่ยังไม่ได้รับ ยังนับเป็นยอดค้าง
          const due = pending.reduce((s, i) => s + (i.total - receivedOf(i)), 0);
          return due > 0 ? (
            <span className="rounded-full bg-wait/15 px-2.5 py-1 text-[11px] font-extrabold text-wait">
              ค้างรวม {due.toLocaleString()} ฿ · {pending.length} บิล
            </span>
          ) : null;
        })()}
      >
        Invoices · บิล
      </SectionLabel>
      <Segmented
        value={billFilter}
        onChange={setBillFilter}
        className="mb-3"
        options={(
          [
            ["pending", "รอชำระ"],
            ["paid", "ปิดบิลแล้ว"],
            ["all", "ทั้งหมด"],
          ] as const
        ).map(([f, label]) => ({
          id: f,
          label,
          badge:
            (f === "all" ? invoices.length : invoices.filter((i) => billTab(i) === f).length) ||
            undefined,
        }))}
      />
      {billFilter === "pending" && (
        <div className="-mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
          {(["all", "deposit", "partial", "full"] as const).map((st) => {
            const n = invoices.filter(
              (i) => isOpenBill(i) && (st === "all" || pendingStageOf(i) === st)
            ).length;
            const on = pendingStage === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setPendingStage(st)}
                className={`flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-bold ${
                  on ? "bg-petflow-chocolate text-card" : "bg-paper text-brown"
                }`}
              >
                {st === "all" ? "ทั้งหมด" : STAGE_META[st].label}
                <span className={`text-[10px] ${on ? "text-card/70" : "text-brown-faint"}`}>{n}</span>
              </button>
            );
          })}
        </div>
      )}
      <SearchField
        value={billSearch}
        onChange={setBillSearch}
        placeholder="ค้นหาชื่อน้อง / ลูกค้า / เลขบิล"
        className="mb-2"
      />
      {(() => {
        const linkedFor = (inv: Invoice) => {
          const direct = bookings.find((b) => b.id === inv.bookingId);
          if (direct) return direct;
          // ไม่ได้ผูกนัด → เดาเฉพาะนัดของลูกค้า/น้องเดียวกันที่วันนัดห่างจากวันออกบิลไม่เกิน 7 วัน
          // (เมื่อก่อนเดาจากชื่ออย่างเดียวไม่ดูวันที่ ออกบิลจากหน้าลูกค้าเลยไปผูกนัดเก่า บิลโผล่วันย้อนหลัง)
          return guessBookingForBill(inv, bookings);
        };
        const serviceDate = (inv: Invoice) => {
          const bk = linkedFor(inv);
          return bk?.checkin || bk?.date || (inv.createdAt || "").slice(0, 10) || "";
        };
        // มัดจำที่ยังไม่ได้รับ ยังนับเป็นยอดค้าง
        const dueOf = (inv: Invoice) => inv.total - receivedOf(inv);
        const q = billSearch.trim().toLowerCase();
        // เดือนอ้างอิง: เรียงตามวันออกบิล → เดือนที่ออกบิล, นอกนั้น → เดือนของวันนัด
        const monthOf = (inv: Invoice) =>
          (billSort === "issued-desc" || billSort === "issued-asc"
            ? (inv.createdAt || "").slice(0, 10)
            : serviceDate(inv)
          ).slice(0, 7);
        const monthSet = new Set(invoices.map(monthOf).filter(Boolean));
        monthSet.add(new Date().toISOString().slice(0, 7));
        const monthOptions = [...monthSet].sort().reverse();
        let list = invoices
          .filter((inv) => !billMonth || monthOf(inv) === billMonth)
          .filter((inv) => billFilter === "all" || billTab(inv) === billFilter)
          .filter(
            (inv) =>
              billFilter !== "pending" || pendingStage === "all" || pendingStageOf(inv) === pendingStage
          )
          .filter(
            (inv) =>
              !q ||
              [inv.catName, inv.customerName, inv.id].some((s) =>
                (s || "").toLowerCase().includes(q)
              )
          );
        list = [...list].sort((a, b) => {
          if (billSort === "amount-desc") return b.total - a.total;
          if (billSort === "due-desc") return dueOf(b) - dueOf(a);
          if (billSort === "name-asc")
            return (a.customerName || "").localeCompare(b.customerName || "", "th");
          if (billSort === "issued-asc" || billSort === "issued-desc") {
            const ia = a.createdAt || "";
            const ib = b.createdAt || "";
            return billSort === "issued-asc"
              ? ia < ib ? -1 : ia > ib ? 1 : 0
              : ia > ib ? -1 : ia < ib ? 1 : 0;
          }
          const da = serviceDate(a);
          const db = serviceDate(b);
          if (billSort === "date-asc") return da < db ? -1 : da > db ? 1 : 0;
          return da > db ? -1 : da < db ? 1 : 0;
        });

        const renderBill = (inv: Invoice) => {
          // ผูกนัดโดยตรง หรือถ้าไม่ได้ผูก → เดาจากนัดของลูกค้า/น้องตัวเดียวกัน
          const linkedBk = linkedFor(inv);
          const sched = scheduleLabelFor(linkedBk);
          const paid = inv.status === "paid";
          const hasDep = (inv.deposit ?? 0) > 0;
          const busyHere = invoiceBusy.startsWith(`${inv.id}:`);
          const openSend = () => setSendFor(inv.id);
          const del = () =>
            invoiceAction(
              inv.id,
              "delete",
              "ลบบิลแล้ว 🗑️",
              `ลบบิลนี้? (${inv.total.toLocaleString()} บาท) — ลบรายการบัญชีที่ผูกด้วย กู้คืนไม่ได้`
            );
          // เอกสารทางการ (ใบเสร็จ/ใบกำกับภาษี · ใบเสนอราคา · ใบแจ้งหนี้) ออกในนามบริษัทได้
          const openDocs = () => window.open(`/admin/billing/doc/${inv.id}`, "_self");
          const changeDate = () =>
            setDateFor({ inv, date: inv.createdAt ? bangkokDateOf(inv.createdAt) : bangkokToday() });
          const menu = inv.creditClosed
            ? // 🔁 ยกเลิกนัดแล้ว ยอดที่รับมาอยู่ในเครดิตลูกค้า — ไม่รับเงิน/แก้/ลบบิลนี้แล้ว
              // (ถ้าจะเปิดบิลนี้อีก ให้ยกเลิกรายการเครดิตในหน้าลูกค้าก่อน บิลจะกลับมารอชำระเอง)
              [{ label: "ใบเสนอราคา / ใบแจ้งหนี้", icon: "doc" as const, onClick: openDocs }]
            : paid
            ? [
                { label: "ใบเสร็จ / ใบกำกับภาษี", icon: "receipt", onClick: openDocs },
                { label: "เปลี่ยนวันที่บิล", icon: "calendar", onClick: changeDate },
                {
                  label: "ยกเลิกการชำระ (กดผิด)",
                  icon: "back",
                  disabled: invoiceBusy === `${inv.id}:unmark_paid`,
                  onClick: () =>
                    invoiceAction(
                      inv.id,
                      "unmark_paid",
                      "ยกเลิกการชำระแล้ว ↩️ — บิลกลับเป็น 'รอชำระ' แก้ไขต่อได้",
                      "ยกเลิกการชำระบิลนี้? (กดผิดใช่ไหม)\nจะกลับเป็น 'รอชำระ' + ย้อนรายรับ/แต้ม/เครดิตที่ลงไป"
                    ),
                },
                // โยกเป็นเครดิต (ลูกค้าไม่มา) → ใช้ปุ่ม 🔁 "ยกเลิกนัด เก็บยอดเป็นเครดิต" ใต้บิลแทน (ยกเลิกนัดให้ด้วย)
                { label: "ลบบิล", icon: "trash", danger: true, disabled: invoiceBusy === `${inv.id}:delete`, onClick: del },
              ]
            : [
                { label: "ส่ง LINE หาลูกค้า", icon: "send", onClick: openSend },
                { label: "ใบเสนอราคา / ใบแจ้งหนี้", icon: "doc", onClick: openDocs },
                { label: "แก้ไขบิล", icon: "edit", onClick: () => editInvoice(inv) },
                { label: "เปลี่ยนวันที่บิล", icon: "calendar", onClick: changeDate },
                // ลูกค้ามาใช้คอร์สก่อนจ่ายครบ — ให้คอร์สเลยเฉพาะบิลนี้ (ปกติได้ตอนจ่ายครบ)
                ...((inv.items || []).some(
                  (it) => it.kind === "package" && (it.offerId || it.customCredit) && !it.packageIds?.length
                )
                  ? [
                      {
                        label: "เปิดคอร์สให้ใช้ก่อน (ยังจ่ายไม่ครบ)",
                        icon: "ticket" as const,
                        disabled: invoiceBusy === `${inv.id}:grant_courses_early`,
                        onClick: () =>
                          invoiceAction(
                            inv.id,
                            "grant_courses_early",
                            "เปิดคอร์สให้ลูกค้าแล้ว 🎫 — รับเงินที่เหลือได้ตามปกติ คอร์สจะไม่เพิ่มซ้ำ",
                            "เปิดคอร์สในบิลนี้ให้ลูกค้าใช้เลย ทั้งที่ยังจ่ายไม่ครบ?\n" +
                              "• ถ้าบิลผูกนัดเข้าพักไว้ ระบบหักคืนของนัดนั้นจากคอร์สให้เลย\n" +
                              "• ยอดค้างยังอยู่ รับเงินที่เหลือตามปกติ (คอร์สไม่เพิ่มซ้ำ)"
                          ),
                      },
                    ]
                  : []),
                // ลูกค้าขอใช้แต้ม — แอดมินแลกแทน แล้วหักเป็นส่วนลดบิลนี้ทันที
                ...(inv.customerId && pointRewards.length > 0
                  ? [
                      {
                        label: "แลกแต้มเป็นส่วนลด",
                        icon: "gift" as const,
                        onClick: () => setRedeemFor(inv),
                      },
                    ]
                  : []),
                { label: "ลบบิล", icon: "trash", danger: true, disabled: invoiceBusy === `${inv.id}:delete`, onClick: del },
              ];
          return (
          <div key={inv.id} className="p-4">
            <div className="flex items-start gap-3">
              <Avatar name={inv.customerName} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-extrabold text-petflow-chocolate">{inv.customerName}</p>
                <p className="truncate text-[11px] text-brown-soft">{inv.catName}</p>
                {inv.createdAt && (
                  <p className="truncate text-[11px] text-brown-soft">
                    วันที่บิล {formatThaiDateShort(bangkokDateOf(inv.createdAt))}
                  </p>
                )}
                {sched ? (
                  // ข้อความ sched ใช้ส่งให้ลูกค้าด้วย (มีอีโมจินำหน้า) — บนจอตัดอีโมจิออกแล้วใช้ไอคอนเส้นแทน
                  <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] font-bold text-latte-deep">
                    <Icon name={linkedBk?.service === "room" || linkedBk?.checkin ? "bed" : "bath"} size={13} />
                    <span className="truncate">{sched.replace(/^\S+\s/, "")}</span>
                  </p>
                ) : null}
              </div>
              <div className="shrink-0 text-right">
                <p className="text-base font-extrabold text-petflow-chocolate">{inv.total.toLocaleString()} ฿</p>
                {(() => {
                  if (inv.creditClosed) {
                    return (
                      <span className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-latte/20 px-2 py-0.5 text-[10px] font-extrabold text-latte-deep">
                        <Icon name="wallet" size={11} strokeWidth={2.4} />
                        เก็บเป็นเครดิตแล้ว
                      </span>
                    );
                  }
                  const meta = paid ? null : STAGE_META[pendingStageOf(inv)];
                  return (
                    <span
                      className={`mt-0.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                        meta ? meta.tone : "bg-ok/15 text-ok"
                      }`}
                    >
                      <Icon name={meta?.icon || "check"} size={11} strokeWidth={2.4} />
                      {meta ? meta.short : "ปิดบิลแล้ว"}
                    </span>
                  );
                })()}
              </div>
            </div>

            {inv.items && inv.items.length > 0 && (
              <div className="mt-3 space-y-1 rounded-petflow-sm bg-paper/60 px-3 py-2 text-xs text-brown-soft">
                {inv.items.map((it, k) => {
                  // ส่วนลดเฉพาะรายการ — โชว์ราคาเต็มขีดฆ่า + บรรทัด "ส่วนลด" แยกให้เห็นชัด
                  const gross =
                    it.unitAmount !== undefined ? it.unitAmount * Math.max(1, it.qty || 1) : it.amount;
                  const off = it.kind === "freebie" ? 0 : gross - it.amount;
                  return (
                    <div key={k}>
                      <div className="flex justify-between gap-2">
                        <span className="min-w-0 truncate">
                          {off > 0 ? stripDiscountTag(it.label) : it.label}
                          {it.creditedAt && (
                            <span className="ml-1 font-bold text-latte-deep">
                              · 🔁 เก็บเป็นเครดิต {Math.round(it.creditedAmount || 0).toLocaleString()} ฿
                            </span>
                          )}
                        </span>
                        <span className="shrink-0">
                          {off > 0 && (
                            <s className="mr-1 text-brown-faint">{gross.toLocaleString()}</s>
                          )}
                          {it.amount.toLocaleString()} ฿
                        </span>
                      </div>
                      {off > 0 && (
                        <div className="flex justify-between gap-2 pl-2 text-[11px] font-bold text-ok">
                          <span>
                            {it.discountName ? `ส่วนลด ${it.discountName}` : "ส่วนลดรายการนี้"}
                            {it.discountPercent ? ` ${it.discountPercent}%` : ""}
                          </span>
                          <span>-{off.toLocaleString()} ฿</span>
                        </div>
                      )}
                    </div>
                  );
                })}
                {inv.discount ? (
                  <div className="flex justify-between border-t border-petflow-line pt-1 text-wait">
                    <span>
                      {inv.packageId && !inv.promoLabel
                        ? `หักคอร์ส ${inv.packageUnits || 1} ${billServiceKind(inv.items) === "room" ? "คืน" : "ครั้ง"} (จ่ายค่าคอร์สแล้ว)`
                        : `ส่วนลด${inv.promoLabel ? ` (${inv.promoLabel})` : ""}`}
                    </span>
                    <span>-{inv.discount.toLocaleString()} ฿</span>
                  </div>
                ) : null}
                {hasDep && (
                  <div className="flex justify-between border-t border-petflow-line pt-1 font-bold">
                    <span className={inv.depositReceivedAt || paid ? "text-ok" : "text-brown"}>
                      มัดจำ {inv.depositReceivedAt || paid ? "(รับแล้ว)" : "(รอรับ)"}
                      {inv.depositFromCredit ? (
                        <span className="font-normal text-latte-deep">
                          {" "}· หักจากเครดิตมัดจำ {inv.depositFromCredit.toLocaleString()} ฿
                        </span>
                      ) : null}
                    </span>
                    <span className={inv.depositReceivedAt || paid ? "text-ok" : "text-brown"}>
                      {inv.deposit!.toLocaleString()} ฿
                    </span>
                  </div>
                )}
                {hasDep && isOpenBill(inv) && (
                  <div className="flex justify-between font-extrabold text-wait">
                    <span>คงเหลือ</span>
                    <span>{(inv.total - inv.deposit!).toLocaleString()} ฿</span>
                  </div>
                )}
                {/* ปิดบิลแล้ว — โชว์ยอดที่เหลือที่รับตอนปิดบิลด้วย ไม่งั้นดูเหมือนรับแค่มัดจำ */}
                {hasDep && paid && (
                  <>
                    <div className="flex justify-between font-bold text-ok">
                      <span>ยอดคงเหลือ (รับแล้ว)</span>
                      <span>{Math.max(0, inv.total - inv.deposit!).toLocaleString()} ฿</span>
                    </div>
                    <div className="flex justify-between border-t border-petflow-line pt-1 font-extrabold text-ok">
                      <span>รับครบแล้ว</span>
                      <span>{inv.total.toLocaleString()} ฿</span>
                    </div>
                  </>
                )}
              </div>
            )}
            {paid && <PaidHow inv={inv} />}
            {(!inv.items || inv.items.length === 0) && hasDep && (
              <p className="mt-2 text-[11px] font-bold text-ok">
                มัดจำ{inv.depositReceivedAt || paid ? " (รับแล้ว) " : " (รอรับ) "}
                {inv.deposit!.toLocaleString()}
                {inv.creditClosed ? (
                  <span> · เก็บเป็นเครดิตแล้ว</span>
                ) : inv.status === "pending" ? (
                  <span className="text-wait"> · คงเหลือ {(inv.total - inv.deposit!).toLocaleString()} บาท</span>
                ) : (
                  <span> · รับครบ {inv.total.toLocaleString()} บาท</span>
                )}
              </p>
            )}

            {/* บิลนี้ไม่มีนัดผูกอยู่ — การ์ดที่อิงนัด (แจ้งเตือนนัด/ส่งชุดการ์ด) เลยไม่ขึ้น
                ให้เลือกผูกนัดของลูกค้าคนนี้เองได้ ไม่ต้องแก้ที่ไหนเพิ่ม */}
            {!inv.bookingId && !linkedBk && (
              <label className="mt-2 flex min-h-[40px] items-center gap-2 rounded-full border border-dashed border-latte/60 bg-latte/10 px-3">
                <Icon name="link" size={15} className="shrink-0 text-latte-deep" />
                <select
                  disabled={invoiceBusy === `${inv.id}:link_booking`}
                  value=""
                  onChange={(e) => {
                    if (e.target.value) linkInvoiceToBooking(inv.id, e.target.value);
                  }}
                  aria-label="ผูกบิลกับนัด"
                  className="min-w-0 flex-1 !border-0 !bg-transparent p-0 text-[11px] font-bold text-latte-deep"
                >
                  <option value="">ยังไม่ผูกนัด — เลือกนัดของ {inv.customerName}…</option>
                  {bookings
                    .filter((b) => b.customerId === inv.customerId)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.service === "room" ? "ห้องพัก" : "อาบน้ำ"} · {b.catName} ·{" "}
                        {b.service === "room"
                          ? `${b.checkin || "?"} → ${b.checkout || "?"}`
                          : b.date || ""}
                      </option>
                    ))}
                </select>
              </label>
            )}

            {/* ปุ่มหลักปุ่มเดียว: รอชำระ = รับชำระ · จ่ายแล้ว = ส่ง LINE (ใบเสร็จ/รีวิว) — ที่เหลืออยู่ในเมนู ⋯ */}
            <div className="mt-3 flex items-center gap-2">
              {inv.creditClosed ? (
                <p className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-full bg-latte/15 px-4 text-center text-xs font-bold text-latte-deep">
                  <Icon name="wallet" size={16} />
                  ยกเลิกนัดแล้ว · ยอดที่รับมา {receivedOf(inv).toLocaleString()} ฿ อยู่ในเครดิตลูกค้า
                </p>
              ) : paid ? (
                <button
                  type="button"
                  onClick={openSend}
                  className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-full bg-[#06C755]/15 px-4 text-sm font-extrabold text-[#06883c]"
                >
                  <Icon name="send" size={16} />
                  ส่ง LINE
                  {!inv.lineUserId && <span className="text-[11px] font-bold text-brown-soft">· ยังไม่ผูก</span>}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!!invoiceBusy}
                  onClick={() => setPayFor(inv)}
                  className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-honey to-honey-deep px-4 text-sm font-extrabold text-petflow-chocolate disabled:opacity-50"
                >
                  <Icon name="money" size={16} />
                  {busyHere ? "กำลังบันทึก…" : "รับชำระ"}
                </button>
              )}
              <MoreMenu items={menu} />
            </div>
            {creditOn && (paid || receivedOf(inv) > 0) && inv.customerId && !inv.creditClosed && (
              <div className="mt-2">
                <CancelToCreditButton
                  invoiceId={inv.id}
                  total={paid ? inv.total : receivedOf(inv)}
                  paid={paid}
                  items={inv.items}
                  size="md"
                  onDone={load}
                />
              </div>
            )}

            {/* แผ่นส่งการ์ด LINE ของบิลนี้ — เปิดจากปุ่ม/เมนูด้านบน (ชุดปุ่มรวม เหมือนในปฏิทิน) */}
            <CustomerSendButtons
              invoiceId={inv.id}
              bookingId={inv.bookingId || linkedBk?.id}
              customerId={inv.customerId}
              lineUserId={inv.lineUserId}
              service={billServiceKind(inv.items)}
              invoiceDeposit={inv.deposit ?? 0}
              invoiceStatus={inv.status}
              initialAutoOff={linkedBk?.autoOff}
              onDone={load}
              hideTrigger
              open={sendFor === inv.id}
              onOpenChange={(v) => setSendFor(v ? inv.id : null)}
            />
          </div>
          );
        };

        const monthBar = (
          <div className="mb-3">
          <div className="grid grid-cols-2 gap-2">
            <label className="flex min-h-[40px] items-center gap-1.5 rounded-full border border-petflow-line bg-paper px-3">
              <Icon name="filter" size={15} className="shrink-0 text-brown-soft" />
              <select
                value={billSort}
                onChange={(e) => setBillSort(e.target.value as typeof billSort)}
                aria-label="เรียงบิล"
                className="min-w-0 flex-1 !border-0 !bg-transparent p-0 text-xs font-bold text-brown"
              >
                <option value="issued-desc">ออกบิลล่าสุดก่อน</option>
                <option value="issued-asc">ออกบิลเก่าก่อน</option>
                <option value="date-desc">วันนัดล่าสุดก่อน</option>
                <option value="date-asc">วันนัดเก่าก่อน</option>
                <option value="amount-desc">ยอดมากสุด</option>
                <option value="due-desc">ค้างชำระมากสุด</option>
                <option value="name-asc">ชื่อลูกค้า ก–ฮ</option>
              </select>
            </label>
            <label className="flex min-h-[40px] items-center gap-1.5 rounded-full border border-petflow-line bg-paper px-3">
              <Icon name="calendar" size={15} className="shrink-0 text-brown-soft" />
            <select
              value={billMonth}
              onChange={(e) => setBillMonth(e.target.value)}
              aria-label="เดือน"
              className="min-w-0 flex-1 !border-0 !bg-transparent p-0 text-xs font-bold text-brown"
            >
              <option value="">ทุกเดือน</option>
              {monthOptions.map((m) => (
                <option key={m} value={m}>
                  {formatThaiDateShort(`${m}-01`).replace(/^1 /, "")}
                </option>
              ))}
            </select>
            </label>
          </div>
            <p className="mt-2 px-1 text-[11px] font-bold text-brown-soft">
              {list.length} บิล · รวม {list.reduce((n, i) => n + i.total, 0).toLocaleString()} ฿
              {list.some(isOpenBill)
                ? ` · ค้าง ${list
                    .filter(isOpenBill)
                    .reduce((n, i) => n + dueOf(i), 0)
                    .toLocaleString()} ฿`
                : ""}
            </p>
          </div>
        );

        if (
          billSort === "date-desc" ||
          billSort === "date-asc" ||
          billSort === "issued-desc" ||
          billSort === "issued-asc"
        ) {
          const isIssuedSort = billSort === "issued-desc" || billSort === "issued-asc";
          const groups: { date: string; bills: Invoice[] }[] = [];
          for (const inv of list) {
            const d = isIssuedSort
              ? (inv.createdAt || "").slice(0, 10)
              : serviceDate(inv);
            let g = groups.find((x) => x.date === d);
            if (!g) {
              g = { date: d, bills: [] };
              groups.push(g);
            }
            g.bills.push(inv);
          }
          if (groups.length === 0) {
            return (
              <>
                {monthBar}
                <div className="rounded-petflow bg-card shadow-petflow-sm">
                  <EmptyState icon="receipt" title="ไม่พบบิล" sub="ลองเปลี่ยนตัวกรอง หรือเดือน" />
                </div>
              </>
            );
          }
          return (
            <>
            {monthBar}
            <div className="space-y-4">
              {groups.map((g) => {
                const dayTotal = g.bills.reduce((s, i) => s + i.total, 0);
                const dayDue = g.bills
                  .filter(isOpenBill)
                  .reduce((s, i) => s + dueOf(i), 0);
                return (
                  <div key={g.date || "no-date"}>
                    <div className="mb-2 flex items-center justify-between gap-2 px-1">
                      <span className="flex items-center gap-1.5 text-xs font-extrabold text-petflow-chocolate">
                        <Icon name={isIssuedSort ? "receipt" : "calendar"} size={14} />
                        {g.date ? formatThaiDateShort(g.date) : "ไม่ระบุวัน"} ·{" "}
                        {g.bills.length} บิล
                      </span>
                      <span className="text-[11px] font-bold text-brown-soft">
                        {dayTotal.toLocaleString()} ฿
                        {dayDue > 0 ? ` · ค้าง ${dayDue.toLocaleString()}` : ""}
                      </span>
                    </div>
                    <div className="divide-y divide-petflow-line rounded-petflow bg-card shadow-petflow-sm">
                      {g.bills.map(renderBill)}
                    </div>
                  </div>
                );
              })}
            </div>
            </>
          );
        }

        if (list.length === 0) {
          return (
            <>
              {monthBar}
              <div className="rounded-petflow bg-card shadow-petflow-sm">
                <EmptyState icon="receipt" title="ไม่พบบิล" sub="ลองเปลี่ยนตัวกรอง หรือเดือน" />
              </div>
            </>
          );
        }
        return (
          <>
            {monthBar}
            <div className="divide-y divide-petflow-line rounded-petflow bg-card shadow-petflow-sm">
              {list.map(renderBill)}
            </div>
          </>
        );
      })()}
    </div>
  );
}

/** คิดเงิน — บิลบริการกับขายหน้าร้านอยู่หน้าเดียวกัน สลับด้วยแท็บ (?view=pos) */
function BillingTabs() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { config } = useConfig();
  // ร้านที่ปิด "ขายสินค้าหน้าร้าน" — เหลือแค่บิลบริการ ไม่มีแท็บให้สลับ
  const posOn = isFeatureOn(config, "pos");
  const tab = posOn && params.get("view") === "pos" ? "pos" : "bills";
  if (!posOn) return <BillsView tabs={null} />;
  const tabs = (
    <Segmented
      value={tab}
      onChange={(v) => router.replace(v === "pos" ? `${pathname}?view=pos` : pathname, { scroll: false })}
      className="mb-4"
      options={[
        { id: "bills", label: "บิลบริการ", icon: "receipt" },
        { id: "pos", label: "ขายหน้าร้าน", icon: "cart" },
      ]}
    />
  );
  if (tab === "pos") {
    return (
      <PosPanel
        initialView={params.get("pos") === "products" ? "products" : "sell"}
        header={
          <>
            <div className="mb-4">
              <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">Billing</p>
              <h1 className="text-lg font-extrabold text-petflow-chocolate">คิดเงิน · ขายหน้าร้าน</h1>
            </div>
            {tabs}
          </>
        }
      />
    );
  }
  return <BillsView tabs={tabs} />;
}

export default function BillingPage() {
  return (
    <Suspense fallback={null}>
      <BillingTabs />
    </Suspense>
  );
}

/**
 * บิลที่ปิดแล้ว: บอกให้ชัดว่าจ่ายด้วยอะไร และยอดไหนขึ้นเป็นรายรับในหน้าการเงิน
 * ตัดเครดิต Member / หักคอร์ส ไม่นับเป็นรายรับ (เงินเข้าไปแล้วตอนเติมเครดิต/ซื้อคอร์ส) —
 * ถ้าไม่บอก ร้านจะงงว่าบิลรับครบแล้วทำไมหน้าการเงินไม่มียอด
 */
function PaidHow({ inv }: { inv: Invoice }) {
  if (inv.moneyIn === undefined) return null;
  const moneyIn = Math.max(0, inv.moneyIn);
  const rest = Math.max(0, inv.total - moneyIn);
  const method =
    inv.paymentMethod === "member_credit"
      ? "ตัดเครดิต Member"
      : inv.paymentMethod === "package"
        ? "หักคอร์ส"
        : inv.paymentMethod === "cash"
          ? "เงินสด"
          : "โอน";
  const viaCredit = inv.paymentMethod === "member_credit" || inv.paymentMethod === "package";
  return (
    <div className="mt-2 space-y-0.5 rounded-petflow-sm bg-paper/60 px-3 py-2 text-[11px]">
      <div className="flex justify-between font-bold text-brown">
        <span>ปิดบิลด้วย</span>
        <span>{method}</span>
      </div>
      <div className="flex justify-between text-brown-soft">
        <span>ขึ้นเป็นรายรับในหน้าการเงิน</span>
        <span className="font-bold">{moneyIn.toLocaleString()} ฿</span>
      </div>
      {rest > 0 && viaCredit && (
        <p className="font-bold text-latte-deep">
          {method} {rest.toLocaleString()} ฿ — ไม่นับเป็นรายรับ เพราะเงินเข้าไปแล้วตอน
          {inv.paymentMethod === "package" ? "ซื้อคอร์ส" : "เติมเครดิต"}
        </p>
      )}
      {rest > 0 && !viaCredit && (
        <p className="font-bold text-wait">ยังไม่มีรายรับอีก {rest.toLocaleString()} ฿ ในหน้าการเงิน</p>
      )}
    </div>
  );
}
