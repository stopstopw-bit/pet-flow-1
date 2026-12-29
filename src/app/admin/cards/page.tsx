"use client";

import { featureDefaultOff } from "@/lib/features";
import Link from "next/link";

import { useEffect, useMemo, useState } from "react";
import type { CardStyleConfig } from "@/lib/config-types";
import {
  groomFormDefaults,
  resolveGroomForm,
  type GroomFormConfig,
} from "@/lib/groom-form";
import { FOLLOW_UP_MESSAGES, followUpActions, followUpKey } from "@/lib/sales-insights";
import { DEFAULT_MESSAGES } from "@/lib/messages";
import { MISS_YOU_DEFAULT_TITLE, missYouActions } from "@/lib/miss-you-card";
import { broadcastActionLabel } from "@/lib/broadcast-constants";
import { BroadcastButtonPicker } from "@/components/BroadcastButtonPicker";
import { toast } from "@/components/Toast";
import { copyTextOptions, messagesToPlainText } from "@/lib/flex-to-text";
import { useConfig } from "@/components/ConfigProvider";
import { Icon } from "@/components/Icon";
import { IntakeImageEditor } from "@/components/IntakeImageEditor";
import { resolveFormPosters, type FormPosterBaseKey, type FormPostersConfig } from "@/lib/form-posters";
import { MAX_INTAKE_CARD_IMAGES, type IntakeImageKey } from "@/lib/intake-card-images";
import { FormFieldsEditor, FormFieldsPreview, resetFormConfig } from "@/components/FormFieldsEditor";
import { CustomerFieldsEditor, RegisterFormEditor, RegisterFormPreview, resetRegisterForm } from "@/components/RegisterFormEditor";
import type { CustomerField } from "@/lib/customer-fields";
import { BATH_SHARED_WITH_STAY, resolveStayForm, stayFormDefaults } from "@/lib/stay-form";
import { SameCareEditor } from "@/components/SameCareEditor";
import type { SameCareConfig } from "@/lib/same-care";
import { usesLitter, type PetKind } from "@/lib/pet-kind";
import type { RegisterFieldConfig, RegisterFormConfig } from "@/lib/register-form";
import { brandColorsFor } from "@/lib/card-brand";
import { FLEA_CARD_DEFAULTS } from "@/lib/flea-update";
import {
  BIRTHDAY_CARD_DEFAULTS,
  BOOKED_CARD_DEFAULTS,
  DEPOSIT_REMINDER_DEFAULTS,
  DOC_REQUEST_DEFAULTS,
  INTAKE_CARD_DEFAULTS,
  REFERRAL_REWARD_DEFAULTS,
  fillCardText,
} from "@/lib/line-card-defaults";

/**
 * ปรับแต่งการ์ด LINE — สี ขนาดตัวอักษร ข้อความ เงื่อนไข และส่วนประกอบของการ์ดแต่ละใบ
 * พร้อมพรีวิวสดข้างๆ — ค่าเก็บใน site config (cards + messages + billing)
 */

type FieldMeta = {
  key: string;
  label: string;
  /** ของใหม่ที่ปิดไว้เป็นค่าเริ่มต้น — เปิดเมื่อร้านติ๊กเอง (show[key] === true) */
  defaultOff?: boolean;
};
type ColorRole = {
  key: "headerColor" | "headerTextColor" | "buttonColor" | "accentColor";
  label: string;
  fallback: string;
};
/** ช่องแก้ข้อความของการ์ดนั้นๆ — ชี้ไปที่ messages.* หรือ billing.* */
type TextMeta = {
  stateKey: string;
  label: string;
  multiline?: boolean;
  hint?: string;
};

/** ข้อความที่เก็บไว้ในตัวการ์ดเอง (cards.<key>.texts.<key>) — ไม่ต้องพึ่ง messages.* */
type StyleTextMeta = {
  key: string;
  label: string;
  placeholder: string;
  multiline?: boolean;
};

type CardMeta = {
  key: string;
  name: string;
  desc: string;
  colors: ColorRole[];
  fields: FieldMeta[];
  texts: TextMeta[];
  /** ช่องแก้ข้อความที่เก็บใน cards.<key>.texts */
  styleTexts?: StyleTextMeta[];
  closingLabel?: string;
  hasTitleSize?: boolean;
};

const CARDS: CardMeta[] = [
  {
    key: "bookingConfirm",
    name: "ยืนยันนัด",
    desc: "ส่งให้ลูกค้ากดยืนยันนัดหมาย",
    colors: [
      { key: "headerColor", label: "สีแถบหัว", fallback: "#6e2f48" },
      { key: "headerTextColor", label: "สีตัวหนังสือหัว", fallback: "#FFFFFF" },
      { key: "accentColor", label: "สีชื่อบริการ", fallback: "#5C4033" },
      { key: "buttonColor", label: "สีปุ่มยืนยัน", fallback: "#bd3a6a" },
    ],
    fields: [
      { key: "location", label: "สถานที่ร้าน" },
      { key: "notes", label: "หมายเหตุ" },
      { key: "map", label: "ปุ่มดูแผนที่" },
      { key: "groomPrep", label: "เตือนพกขนม + ให้อยู่ในตะกร้า (เฉพาะนัดอาบน้ำ)" },
      { key: "roomPrep", label: "เตือนให้อยู่ในตะกร้า (เฉพาะเข้าพักโรงแรม)" },
    ],
    texts: [],
    styleTexts: [
      { key: "header", label: "ข้อความบนแถบหัว", placeholder: "📅 กำหนดการนัด" },
      { key: "subtitle", label: "ข้อความรอง (ต่อด้วยชื่อลูกค้าอัตโนมัติ)", placeholder: "แจ้งกำหนดการนัด 🗓️" },
      { key: "dateLabel", label: "หัวข้อแถววันที่", placeholder: "วันที่" },
      { key: "timeLabel", label: "หัวข้อแถวเวลา", placeholder: "เวลา / รายละเอียด" },
      { key: "locationLabel", label: "หัวข้อแถวสถานที่", placeholder: "สถานที่" },
      { key: "notesLabel", label: "หัวข้อแถวหมายเหตุ", placeholder: "หมายเหตุ" },
      {
        key: "notesFallback",
        label: "ข้อความหมายเหตุเริ่มต้น (ถ้านัดนั้นไม่ได้ใส่หมายเหตุเอง)",
        placeholder: "มีอะไรเพิ่มเติม ทักแชท LINE ได้เลยค่ะ",
        multiline: true,
      },
      { key: "mapButton", label: "คำในปุ่มดูแผนที่", placeholder: "🗺️ ดูแผนที่ / เส้นทาง" },
      {
        key: "groomPrepNote",
        label: "ข้อความเตือนพกขนม/ตะกร้า (เฉพาะนัดอาบน้ำ)",
        placeholder:
          "🍬 พกขนมที่น้องชอบมาด้วยนะคะ\n🧺 ใส่ตะกร้า/กระเป๋า หรือสายจูงทุกครั้งค่ะ",
        multiline: true,
      },
      {
        key: "roomPrepNote",
        label: "ข้อความเตือนตะกร้า/กระเป๋า (เฉพาะเข้าพักโรงแรม)",
        placeholder: "🧺 รบกวนพาน้องใส่ตะกร้า/กระเป๋าทุกครั้งที่มาใช้บริการด้วยนะคะ",
        multiline: true,
      },
    ],
    hasTitleSize: true,
  },
  {
    key: "bookingBooked",
    name: "ยืนยันคิว",
    desc: "ส่งหลังร้านบันทึกจองให้ลูกค้า (ติ๊กตอนบันทึก หรือกด ส่ง LINE › ยืนยันคิว) · สี/ป้ายที่ไม่ได้ตั้งตรงนี้ ใช้ตามการ์ดยืนยันนัด",
    colors: [
      { key: "headerColor", label: "สีแถบหัว", fallback: "#6e2f48" },
      { key: "headerTextColor", label: "สีตัวหนังสือหัว", fallback: "#FFFFFF" },
      { key: "accentColor", label: "สีชื่อบริการ", fallback: "#5C4033" },
    ],
    fields: [
      { key: "location", label: "สถานที่ร้าน" },
      { key: "notes", label: "หมายเหตุ" },
      { key: "map", label: "ปุ่มดูแผนที่" },
      { key: "groomPrep", label: "เตือนพกขนม + ให้อยู่ในตะกร้า (เฉพาะนัดอาบน้ำ)" },
      { key: "roomPrep", label: "เตือนให้อยู่ในตะกร้า (เฉพาะเข้าพักโรงแรม)" },
    ],
    texts: [],
    styleTexts: [
      { key: "header", label: "หัวแถบการ์ด", placeholder: BOOKED_CARD_DEFAULTS.headerTitle },
      { key: "subtitle", label: "บรรทัดเปิด (ต่อด้วยชื่อลูกค้า)", placeholder: BOOKED_CARD_DEFAULTS.introLine, multiline: true },
      {
        key: "altText",
        label: "ข้อความแจ้งเตือนบนมือถือ (ใช้ได้: {cat} {date})",
        placeholder: BOOKED_CARD_DEFAULTS.altText,
      },
      { key: "bathLabel", label: "ป้าย: อาบน้ำก่อนกลับบ้าน (เข้าพัก + อาบน้ำ)", placeholder: "อาบน้ำก่อนกลับบ้าน" },
      {
        key: "groomPrepNote",
        label: "ข้อความเตือนพกขนม/ตะกร้า (เฉพาะนัดอาบน้ำ)",
        placeholder:
          "🍬 พกขนมที่น้องชอบมาด้วยนะคะ\n🧺 ใส่ตะกร้า/กระเป๋า หรือสายจูงทุกครั้งค่ะ",
        multiline: true,
      },
      {
        key: "roomPrepNote",
        label: "ข้อความเตือนตะกร้า/กระเป๋า (เฉพาะเข้าพักโรงแรม)",
        placeholder: "🧺 รบกวนพาน้องใส่ตะกร้า/กระเป๋าทุกครั้งที่มาใช้บริการด้วยนะคะ",
        multiline: true,
      },
    ],
    hasTitleSize: true,
  },
  {
    key: "billSummary",
    name: "สรุปยอด / แจ้งชำระ",
    desc: "การ์ดสรุปรายการ + ยอดเงิน + บัญชีโอน",
    colors: [
      { key: "headerColor", label: "สีหัวข้อ", fallback: "#5C4033" },
      { key: "accentColor", label: "สียอดสุทธิ", fallback: "#C4956A" },
      { key: "buttonColor", label: "สีปุ่มคัดลอกบัญชี", fallback: "#bd3a6a" },
    ],
    fields: [
      { key: "schedule", label: "วัน-เวลานัด" },
      { key: "payItems", label: "รายการบริการในการ์ดแจ้งยอด/มัดจำ (เหมือนสรุปการจอง)" },
      { key: "mergeSummary", label: "ติ๊กทั้งสรุปการจอง + แจ้งเก็บเงิน = ส่งการ์ดแจ้งยอดใบเดียว", defaultOff: true },
      { key: "freebies", label: "กล่องของแถมฟรี" },
      { key: "bank", label: "กล่องเลขบัญชี + ปุ่มคัดลอก" },
      { key: "closing", label: "ข้อความปิดท้าย" },
    ],
    texts: [
      { stateKey: "summaryBookingTitle", label: "หัวข้อการ์ดสรุปการจอง" },
      { stateKey: "summaryDepositTitle", label: "หัวข้อการ์ดแจ้งมัดจำ" },
      { stateKey: "summaryFullTitle", label: "หัวข้อการ์ดแจ้งยอดชำระ" },
      { stateKey: "summaryClosing", label: "ข้อความปิดท้าย (ค่าเริ่มต้น)", multiline: true },
    ],
    styleTexts: [
      { key: "remainingTitle", label: "หัวข้อการ์ด (แบบแจ้งยอดคงเหลือ)", placeholder: "แจ้งยอดคงเหลือที่ต้องโอน" },
      { key: "discountLabel", label: "หัวข้อแถวส่วนลด", placeholder: "ส่วนลด" },
      { key: "totalLabel", label: "หัวข้อแถวยอดสุทธิ", placeholder: "ยอดสุทธิ" },
      { key: "freebiesLabel", label: "หัวข้อกล่องของแถมฟรี", placeholder: "🎁 ของแถมฟรี" },
      { key: "depositPaidLabelBooking", label: "หัวข้อ \"มัดจำ\" (แบบสรุปการจอง)", placeholder: "มัดจำ" },
      { key: "depositPaidLabelFull", label: "หัวข้อ \"มัดจำที่ต้องโอน\" (แบบแจ้งยอดชำระ)", placeholder: "มัดจำที่ต้องโอน" },
      { key: "depositPaidLabelRemaining", label: "หัวข้อ \"มัดจำที่ชำระแล้ว\" (แบบแจ้งยอดคงเหลือ)", placeholder: "มัดจำที่ชำระแล้ว" },
      { key: "depositDueLabelBooking", label: "หัวข้อ \"ยอดคงเหลือ\" (แบบสรุปการจอง)", placeholder: "ยอดคงเหลือ" },
      { key: "depositDueLabelFull", label: "หัวข้อ \"ยอดคงเหลือ (ก่อนเข้าพัก)\" (แบบแจ้งยอดชำระ)", placeholder: "ยอดคงเหลือ (ก่อนเข้าพัก)" },
      { key: "depositDueLabelRemaining", label: "หัวข้อ \"ยอดที่ต้องโอนตอนนี้\" (แบบแจ้งยอดคงเหลือ)", placeholder: "ยอดที่ต้องโอนตอนนี้" },
      { key: "accountNameLabel", label: "คำนำหน้าชื่อบัญชี", placeholder: "ชื่อบัญชี:" },
      { key: "copyButton", label: "คำในปุ่มคัดลอกเลขบัญชี", placeholder: "📋 คัดลอกเลขบัญชี" },
    ],
    hasTitleSize: true,
  },
  {
    key: "depositRequest",
    name: "เรียกเก็บมัดจำ",
    desc: "การ์ดแจ้งยอดมัดจำ + บัญชีโอน",
    colors: [
      { key: "headerColor", label: "สีหัวข้อ", fallback: "#5C4033" },
      { key: "accentColor", label: "สียอดมัดจำ", fallback: "#C4956A" },
      { key: "buttonColor", label: "สีปุ่มคัดลอกบัญชี", fallback: "#bd3a6a" },
    ],
    fields: [
      { key: "note", label: "โน้ตเพิ่มเติม" },
      { key: "bank", label: "กล่องเลขบัญชี" },
    ],
    texts: [
      { stateKey: "depositRequestTitle", label: "หัวข้อการ์ด" },
      {
        stateKey: "depositRequestBody",
        label: "เนื้อความ",
        multiline: true,
        hint: "ใช้ได้: {name} {pet} {amount} {pct}",
      },
    ],
    styleTexts: [
      { key: "amountLabel", label: "คำนำหน้ายอดมัดจำ", placeholder: "มัดจำที่ต้องโอน" },
      { key: "accountNameLabel", label: "คำนำหน้าชื่อบัญชี", placeholder: "ชื่อบัญชี:" },
      { key: "copyButton", label: "คำในปุ่มคัดลอกเลขบัญชี", placeholder: "📋 คัดลอกเลขบัญชี" },
    ],
    closingLabel: "ข้อความปิดท้าย (ไม่บังคับ)",
    hasTitleSize: true,
  },
  {
    key: "receipt",
    name: "ใบเสร็จรับเงิน",
    desc: "ส่งอัตโนมัติหลังรับชำระ (แนบขอรีวิวใน push เดียว)",
    colors: [
      { key: "headerColor", label: "สีแถบหัว", fallback: "#C4956A" },
      { key: "headerTextColor", label: "สีตัวหนังสือหัว", fallback: "#FFFFFF" },
      { key: "accentColor", label: "สียอดที่ชำระ", fallback: "#bd3a6a" },
    ],
    fields: [
      { key: "invoiceNo", label: "เลขที่บิล" },
      { key: "points", label: "แต้มสะสมที่ได้รับ" },
      { key: "courses", label: "สรุปคอร์สคงเหลือ (เฉพาะลูกค้าที่มีคอร์ส)" },
      { key: "closing", label: "ข้อความขอบคุณ" },
      { key: "reviewBundle", label: "แนบการ์ดขอรีวิวไปด้วย (นับ 1 ข้อความ)" },
    ],
    texts: [],
    styleTexts: [
      { key: "header", label: "ข้อความบนแถบหัว", placeholder: "🧾 ใบเสร็จรับเงิน" },
      { key: "customerLabel", label: "หัวข้อแถวลูกค้า", placeholder: "ลูกค้า" },
      { key: "invoiceNoLabel", label: "หัวข้อแถวเลขที่บิล", placeholder: "เลขที่" },
      { key: "paidLabel", label: "หัวข้อกล่องยอดชำระ", placeholder: "ชำระแล้ว" },
      { key: "pointsLabel", label: "หัวข้อแถวแต้มสะสม", placeholder: "🎁 แต้มสะสมที่ได้รับ" },
      { key: "coursesLabel", label: "หัวข้อกล่องสรุปคอร์ส", placeholder: "🎫 คอร์สคงเหลือ" },
    ],
    closingLabel: "ข้อความขอบคุณท้ายใบเสร็จ",
    hasTitleSize: true,
  },
  {
    key: "review",
    name: "ขอรีวิว",
    desc: "ส่งหลังใช้บริการ ชวนกดรีวิว",
    colors: [
      { key: "headerColor", label: "สีพื้นหัวการ์ด", fallback: "#FBF4E9" },
      { key: "headerTextColor", label: "สีหัวข้อ", fallback: "#5C4033" },
      { key: "accentColor", label: "สีดาว", fallback: "#C4956A" },
      { key: "buttonColor", label: "สีปุ่มรีวิว", fallback: "#C4956A" },
    ],
    fields: [
      { key: "stars", label: "แถวดาว 5 ดวงบนหัวการ์ด" },
      { key: "returningButton", label: "ปุ่มรีวิวในการ์ดลูกค้าเก่าด้วย", defaultOff: true },
    ],
    texts: [
      {
        stateKey: "reviewRequest",
        label: "เนื้อความขอรีวิว (แบบอัตโนมัติหลังเช็คเอาท์)",
        multiline: true,
        hint: "ใช้ได้: {shop} {pet}",
      },
    ],
    styleTexts: [
      { key: "stars", label: "แถวดาว (ข้อความ)", placeholder: "⭐ ⭐ ⭐ ⭐ ⭐" },
      {
        key: "titleBoth",
        label: "หัวข้อ — ใช้ทั้งอาบน้ำและเข้าพัก (แนบท้ายใบเสร็จ)",
        placeholder: "🧡 ขอบคุณที่เลือกร้านดูแลน้องนะคะ",
      },
      {
        key: "bodyBoth",
        label: "เนื้อความ — ใช้ทั้งอาบน้ำและเข้าพัก (แนบท้ายใบเสร็จ)",
        placeholder:
          "หวังว่าน้องจะกลับบ้านไปอย่างมีความสุขนะคะ 🐾\nถ้าประทับใจ ฝากรีวิวให้ทีมงานสักนิด เป็นกำลังใจให้เรามากค่ะ 🤍",
        multiline: true,
      },
      {
        key: "titleRoom",
        label: "หัวข้อ — เข้าพักโรงแรมอย่างเดียว (แนบท้ายใบเสร็จ)",
        placeholder: "ขอบคุณที่ไว้วางใจร้านนะคะ 🧡",
      },
      {
        key: "bodyRoom",
        label: "เนื้อความ — เข้าพักโรงแรมอย่างเดียว (แนบท้ายใบเสร็จ)",
        placeholder:
          "ขอบคุณที่ให้เราดูแลน้องเหมือนคนในครอบครัวนะคะ 🐾✨\nถ้าประทับใจ ฝากรีวิวให้ร้าน สัก 1 รีวิว เป็นกำลังใจให้เรามากค่ะ",
        multiline: true,
      },
      {
        key: "titleGroom",
        label: "หัวข้อ — อาบน้ำอย่างเดียว (แนบท้ายใบเสร็จ)",
        placeholder: "ขอบคุณที่ไว้วางใจร้านนะคะ 🧡",
      },
      {
        key: "bodyGroom",
        label: "เนื้อความ — อาบน้ำอย่างเดียว (แนบท้ายใบเสร็จ)",
        placeholder: "หวังว่าน้องจะกลับบ้านไปตัวหอม นุ่มฟูนะคะ 🐾✨\nถ้าประทับใจ ฝากรีวิวสั้น ๆ ให้ทีมงาน เป็นกำลังใจให้เรามากค่ะ 💕",
        multiline: true,
      },
      {
        key: "titleReturning",
        label: "หัวข้อ — ลูกค้าเก่า (เคยมาใช้บริการแล้ว)",
        placeholder: "🧡 ขอบคุณที่กลับมาใช้บริการนะคะ",
      },
      {
        key: "bodyReturning",
        label: "เนื้อความ — ลูกค้าเก่า (เว้นว่าง = ลูกค้าเก่าได้ข้อความขอรีวิวเหมือนลูกค้าใหม่) ใช้ได้: {shop} {pet}",
        placeholder: "ขอบพระคุณมากๆ เลยนะคะที่ไว้วางใจให้น้องมาพักกับเราอีกครั้ง เดินทางปลอดภัย โอกาสหน้ายินดีต้อนรับเสมอค่ะ 🙏",
        multiline: true,
      },
    ],
    closingLabel: "ประโยคเสริมท้ายการ์ด (ไม่บังคับ)",
    hasTitleSize: true,
  },
  {
    key: "groomInfo",
    name: "สอบถามประวัติก่อนอาบน้ำ",
    desc: "การ์ดลิงก์ให้ลูกค้ากรอกประวัติน้อง",
    colors: [
      { key: "headerColor", label: "สีแถบหัว", fallback: "#6e2f48" },
      { key: "headerTextColor", label: "สีตัวหนังสือหัว", fallback: "#FFFFFF" },
      { key: "accentColor", label: "สีชื่อน้อง", fallback: "#5C4033" },
      { key: "buttonColor", label: "สีปุ่มแจ้งประวัติ", fallback: "#bd3a6a" },
    ],
    fields: [{ key: "date", label: "วันเวลานัด" }],
    texts: [
      {
        stateKey: "groomInfoIntro",
        label: "เนื้อความชวนกรอกประวัติ",
        multiline: true,
        hint: "ใช้ได้: {shop} {pet}",
      },
    ],
    styleTexts: [
      { key: "header", label: "ข้อความบนแถบหัว", placeholder: "🩺 ประวัติน้องก่อนอาบน้ำ" },
      { key: "datePrefix", label: "คำนำหน้าวันนัด", placeholder: "📅 นัดอาบน้ำ:" },
      { key: "button", label: "คำในปุ่ม", placeholder: "🩺 แจ้งประวัติน้อง" },
    ],
    closingLabel: "ประโยคเสริมท้ายการ์ด (ไม่บังคับ)",
    hasTitleSize: true,
  },
  {
    key: "intake",
    name: "การ์ดรวมขอข้อมูล (ปุ่มเดียว ไล่ทีละหน้า)",
    desc: "ขอหลายเรื่องในใบเดียว ปุ่มเดียวพาลูกค้าไล่ทีละหน้า — ประวัติน้อง → สมุดวัคซีน → บัตรประชาชน → เลือกเวลาส่งน้อง → กฎ + กดยินยอม (ขั้นสุดท้าย · กฎขอใหม่ทุกรอบเข้าพัก) · เรื่องที่ส่งแล้วข้ามให้เอง",
    colors: [
      { key: "headerColor", label: "สีแถบหัว", fallback: "#6e2f48" },
      { key: "headerTextColor", label: "สีตัวหนังสือหัว", fallback: "#FFFFFF" },
      { key: "accentColor", label: "สีชื่อน้อง / ยอดมัดจำ", fallback: "#5C4033" },
      { key: "buttonColor", label: "สีปุ่ม", fallback: "#bd3a6a" },
    ],
    fields: [],
    texts: [],
    styleTexts: [
      { key: "headerStay", label: "หัวการ์ด (นัดเข้าพัก)", placeholder: INTAKE_CARD_DEFAULTS.headerStay },
      { key: "headerGroom", label: "หัวการ์ด (นัดอาบน้ำ)", placeholder: INTAKE_CARD_DEFAULTS.headerGroom },
      { key: "body", label: "เนื้อความ (ใช้ได้: {pet} {shop})", placeholder: INTAKE_CARD_DEFAULTS.body, multiline: true },
      { key: "startButton", label: "ปุ่ม: เริ่มกรอกข้อมูล (ปุ่มเดียว ไล่ทีละหน้า)", placeholder: INTAKE_CARD_DEFAULTS.startButton },
      { key: "stayInfoButton", label: "ขั้น: ข้อมูลก่อนเข้าพัก", placeholder: INTAKE_CARD_DEFAULTS.stayInfoButton },
      { key: "infoButton", label: "ขั้น: ประวัติก่อนอาบน้ำ", placeholder: INTAKE_CARD_DEFAULTS.infoButton },
      { key: "fleaButton", label: "ขั้น: อัปเดตยากำจัดเห็บหมัด", placeholder: INTAKE_CARD_DEFAULTS.fleaButton },
      { key: "vaccineButton", label: "ขั้น: แนบสมุดวัคซีน", placeholder: INTAKE_CARD_DEFAULTS.vaccineButton },
      { key: "idcardButton", label: "ขั้น: แนบบัตรประชาชน", placeholder: INTAKE_CARD_DEFAULTS.idcardButton },
      { key: "timeButton", label: "ขั้น: เลือกเวลาส่งน้อง", placeholder: INTAKE_CARD_DEFAULTS.timeButton },
      { key: "consentButton", label: "ขั้น: กฎ + กดยินยอม", placeholder: INTAKE_CARD_DEFAULTS.consentButton },
      { key: "depositLabel", label: "ป้าย: ยอดมัดจำ", placeholder: INTAKE_CARD_DEFAULTS.depositLabel },
      { key: "copyButton", label: "ปุ่ม: คัดลอกเลขบัญชี", placeholder: INTAKE_CARD_DEFAULTS.copyButton },
    ],
    closingLabel: "ประโยคเสริมท้ายการ์ด (ไม่บังคับ)",
    hasTitleSize: true,
  },
  {
    key: "docRequest",
    name: "ขอสมุดวัคซีน / บัตรประชาชน",
    desc: "การ์ดเดี่ยวขอรูปสมุดวัคซีนน้อง หรือบัตรประชาชนผู้ปกครอง",
    colors: [
      { key: "headerColor", label: "สีแถบหัว", fallback: "#6e2f48" },
      { key: "headerTextColor", label: "สีตัวหนังสือหัว", fallback: "#FFFFFF" },
      { key: "accentColor", label: "สีชื่อน้อง", fallback: "#5C4033" },
      { key: "buttonColor", label: "สีปุ่ม", fallback: "#bd3a6a" },
    ],
    fields: [],
    texts: [],
    styleTexts: [
      { key: "vaccineHeader", label: "สมุดวัคซีน: หัวการ์ด", placeholder: DOC_REQUEST_DEFAULTS.vaccineHeader },
      { key: "vaccineBody", label: "สมุดวัคซีน: เนื้อความ (ใช้ได้: {pet})", placeholder: DOC_REQUEST_DEFAULTS.vaccineBody, multiline: true },
      { key: "vaccineButton", label: "สมุดวัคซีน: ปุ่ม", placeholder: DOC_REQUEST_DEFAULTS.vaccineButton },
      { key: "idcardHeader", label: "บัตรประชาชน: หัวการ์ด", placeholder: DOC_REQUEST_DEFAULTS.idcardHeader },
      { key: "idcardBody", label: "บัตรประชาชน: เนื้อความ", placeholder: DOC_REQUEST_DEFAULTS.idcardBody, multiline: true },
      { key: "idcardButton", label: "บัตรประชาชน: ปุ่ม", placeholder: DOC_REQUEST_DEFAULTS.idcardButton },
    ],
    closingLabel: "ประโยคเสริมท้ายการ์ด (ไม่บังคับ)",
    hasTitleSize: true,
  },
  {
    key: "fleaUpdate",
    name: "อัปเดตการให้ยากำจัดเห็บหมัด",
    desc: "การ์ดเดี่ยวให้ลูกค้าเลือก หยด/ทาน/ฉีด + วันที่ให้ยา + แนบรูปหลักฐาน (ตัวเลือกแก้ที่ฟอร์มก่อนเข้าพัก · ขอรูปไหมตั้งที่ ตั้งค่า › เปิด/ปิดฟีเจอร์)",
    colors: [
      { key: "headerColor", label: "สีแถบหัว", fallback: "#6e2f48" },
      { key: "headerTextColor", label: "สีตัวหนังสือหัว", fallback: "#FFFFFF" },
      { key: "accentColor", label: "สีชื่อน้อง", fallback: "#5C4033" },
      { key: "buttonColor", label: "สีปุ่ม", fallback: "#bd3a6a" },
    ],
    fields: [],
    texts: [],
    styleTexts: [
      { key: "header", label: "ข้อความบนแถบหัว", placeholder: FLEA_CARD_DEFAULTS.header },
      { key: "body", label: "เนื้อความ (ใช้ได้: {pet})", placeholder: FLEA_CARD_DEFAULTS.body, multiline: true },
      { key: "button", label: "คำในปุ่ม", placeholder: FLEA_CARD_DEFAULTS.button },
    ],
    closingLabel: "ประโยคเสริมท้ายการ์ด (ไม่บังคับ)",
    hasTitleSize: true,
  },
  {
    key: "prestay",
    name: "เตรียมตัวก่อนเข้าพัก",
    desc: "การ์ดใหญ่ก่อนวันเข้าพัก — วันที่ ห้อง ของที่ต้องเตรียม + ปุ่มเซ็นข้อตกลง",
    colors: [
      { key: "headerColor", label: "สีแถบหัว", fallback: "#6e2f48" },
      { key: "headerTextColor", label: "สีตัวหนังสือหัว", fallback: "#FFFFFF" },
      { key: "accentColor", label: "สีชื่อน้อง", fallback: "#5C4033" },
      { key: "buttonColor", label: "สีปุ่มยืนยันเข้าพัก", fallback: "#bd3a6a" },
    ],
    fields: [
      { key: "dates", label: "กล่องวันเข้าพัก" },
      { key: "room", label: "ห้องพัก" },
      { key: "prep", label: "รายการของที่ต้องเตรียม" },
      { key: "provided", label: "ทางร้านเตรียมให้" },
      { key: "carrier", label: "เตือนให้อยู่ในตะกร้า/กระเป๋า" },
      { key: "litter", label: "แจ้งเตรียมทราย (กรณีไม่แถมฟรี)" },
      { key: "care", label: "ชวนแจ้งการดูแลพิเศษ" },
      { key: "map", label: "ปุ่มดูแผนที่ร้าน" },
    ],
    texts: [
      {
        stateKey: "prestayIntro",
        label: "ข้อความเปิดหัวการ์ด",
        multiline: true,
        hint: "ใช้ได้: {pet}",
      },
      {
        stateKey: "prestayPrepIntro",
        label: "ข้อความนำก่อนรายการของที่ต้องเตรียม",
        multiline: true,
      },
      {
        stateKey: "prestayPrepItems",
        label: "รายการของที่ต้องเตรียม (บรรทัดละ 1 ข้อ)",
        multiline: true,
      },
      {
        stateKey: "prestayProvidedNote",
        label: "กล่อง \"ทางร้านเตรียมให้\" (ว่าง = ไม่โชว์)",
        multiline: true,
      },
      {
        stateKey: "prestayCareNote",
        label: "ข้อความชวนแจ้งการดูแลพิเศษ",
        multiline: true,
      },
      {
        stateKey: "prestayLitterNote",
        label: "ข้อความเตือนเตรียมทราย",
        multiline: true,
        hint: "ใช้ได้: {min}",
      },
    ],
    styleTexts: [
      { key: "header", label: "ข้อความบนแถบหัว", placeholder: "🏠 เตรียมตัวก่อนเข้าพัก" },
      { key: "dateLabel", label: "หัวข้อ \"วันเข้าพัก\"", placeholder: "วันเข้าพัก" },
      { key: "roomLabel", label: "หัวข้อ \"ห้องพัก\"", placeholder: "ห้องพัก" },
      { key: "prepTitle", label: "หัวข้อรายการของที่ต้องเตรียม", placeholder: "🧳 ของที่ต้องเตรียมมา" },
      {
        key: "carrierNote",
        label: "ข้อความเตือนตะกร้า/กระเป๋า",
        placeholder: "🧺 พาน้องมาในตะกร้า/กระเป๋านะคะ",
        multiline: true,
      },
      { key: "confirmButton", label: "คำในปุ่มยืนยันเข้าพัก", placeholder: "🧡 อ่านรายละเอียด & ยืนยันการเข้าพัก" },
      { key: "bathLabel", label: "ป้าย: อาบน้ำก่อนกลับบ้าน (เฉพาะนัดที่อาบน้ำด้วย)", placeholder: "อาบน้ำก่อนกลับบ้าน" },
      { key: "timeButton", label: "ปุ่ม: เลือกเวลาส่งน้อง (ส่งอัตโนมัติ)", placeholder: "🕒 เลือกเวลาส่งน้อง" },
      { key: "intakeTitle", label: "หัวข้อ: ข้อมูลที่ยังต้องส่ง", placeholder: "📋 ข้อมูลที่ยังต้องส่งให้ร้าน" },
      { key: "balanceLabel", label: "ป้าย: ยอดคงเหลือ", placeholder: "💳 ยอดคงเหลือที่ต้องโอน" },
      { key: "copyButton", label: "ปุ่ม: คัดลอกเลขบัญชี", placeholder: "📋 คัดลอกเลขบัญชี" },
    ],
    closingLabel: "ข้อความปิดท้ายการ์ด (ไม่บังคับ)",
    hasTitleSize: true,
  },
  {
    key: "depositReminder",
    name: "แจ้งยอดก่อนเข้าพัก",
    desc: "ส่งอัตโนมัติก่อนวันเข้าพัก (ตามวันที่ตั้งในตั้งค่า) — ยอดคงเหลือ + บัญชีโอน · ส่งรอบเดียว ไม่แนบซ้ำในการ์ดเตรียมตัว",
    colors: [
      { key: "headerColor", label: "สีแถบหัว", fallback: "#6e2f48" },
      { key: "headerTextColor", label: "สีตัวหนังสือหัว", fallback: "#FFFFFF" },
      { key: "accentColor", label: "สียอดคงเหลือ", fallback: "#C4956A" },
      { key: "buttonColor", label: "สีปุ่มคัดลอกบัญชี", fallback: "#bd3a6a" },
    ],
    fields: [
      { key: "schedule", label: "วันเข้าพัก" },
      { key: "deposit", label: "บรรทัดมัดจำที่ชำระแล้ว" },
      { key: "bank", label: "กล่องเลขบัญชี + ปุ่มคัดลอก" },
    ],
    texts: [],
    styleTexts: [
      { key: "header", label: "ข้อความบนแถบหัว", placeholder: DEPOSIT_REMINDER_DEFAULTS.header },
      {
        key: "body",
        label: "เนื้อความ (ใช้ได้: {shop} {pet} {days} {checkin} {deposit} {remaining})",
        placeholder: DEPOSIT_REMINDER_DEFAULTS.body,
        multiline: true,
      },
      { key: "amountLabel", label: "ป้าย: ยอดคงเหลือ", placeholder: DEPOSIT_REMINDER_DEFAULTS.amountLabel },
      { key: "depositPaidLabel", label: "ป้าย: มัดจำที่ชำระแล้ว", placeholder: DEPOSIT_REMINDER_DEFAULTS.depositPaidLabel },
      { key: "accountNameLabel", label: "ป้าย: ชื่อบัญชี", placeholder: DEPOSIT_REMINDER_DEFAULTS.accountNameLabel },
      { key: "copyButton", label: "ปุ่ม: คัดลอกเลขบัญชี", placeholder: DEPOSIT_REMINDER_DEFAULTS.copyButton },
    ],
    closingLabel: "ข้อความปิดท้าย (ไม่บังคับ)",
    hasTitleSize: true,
  },
  {
    key: "timePicker",
    name: "เลือกเวลาเช็คอิน / เช็คเอาท์",
    desc: "การ์ดให้ลูกค้ากดเลือกเวลามาส่ง-รับน้อง",
    colors: [
      { key: "headerColor", label: "สีแถบหัว", fallback: "#6e2f48" },
      { key: "headerTextColor", label: "สีตัวหนังสือหัว", fallback: "#FFFFFF" },
      { key: "buttonColor", label: "สีปุ่มเลือกเวลา", fallback: "#bd3a6a" },
    ],
    fields: [],
    texts: [
      {
        stateKey: "checkinReminder",
        label: "เนื้อความการ์ด — เลือกเวลาเข้าพัก (ก่อนวันเข้าพัก)",
        multiline: true,
        hint: "ใช้ได้: {shop} {pet} {checkin} {room} {litterNote}",
      },
      {
        stateKey: "checkoutReminder",
        label: "เนื้อความการ์ด — เลือกเวลารับน้อง (ก่อนวันออก)",
        multiline: true,
        hint: "ใช้ได้: {shop} {pet} {checkout}",
      },
    ],
    styleTexts: [
      { key: "title", label: "หัวข้อการ์ด (ใช้ทั้งเข้าพัก/รับน้อง)", placeholder: "🕒 เลือกเวลาเข้าพัก / รับน้อง" },
      { key: "button", label: "คำในปุ่ม (ว่าง = ใช้คำเดิมของแต่ละแบบ)", placeholder: "🕒 เลือกเวลาส่งน้อง" },
    ],
    closingLabel: "ข้อความปิดท้ายการ์ด (ไม่บังคับ)",
    hasTitleSize: true,
  },
  {
    key: "depositThanks",
    name: "ขอบคุณ (รับมัดจำแล้ว)",
    desc: "ส่งหลังรับเงินมัดจำ — ยืนยันยอด + เงื่อนไขมัดจำ",
    colors: [
      { key: "headerColor", label: "สีหัวข้อ", fallback: "#5C4033" },
      { key: "accentColor", label: "สียอดมัดจำ", fallback: "#bd3a6a" },
    ],
    fields: [
      { key: "percent", label: "บรรทัดบอกเปอร์เซ็นต์" },
      { key: "note", label: "โน้ตเพิ่มเติม" },
      { key: "terms", label: "เงื่อนไขมัดจำ" },
    ],
    texts: [
      { stateKey: "depositThanksTitle", label: "หัวข้อการ์ด" },
      {
        stateKey: "depositThanksBody",
        label: "เนื้อความ",
        multiline: true,
        hint: "ใช้ได้: {shop} {pet} {amount}",
      },
      {
        stateKey: "depositTerms",
        label: "เงื่อนไขมัดจำ (บรรทัดละ 1 ข้อ)",
        multiline: true,
      },
    ],
    styleTexts: [
      { key: "amountLabel", label: "คำนำหน้ายอด", placeholder: "มัดจำที่รับ" },
      { key: "termsTitle", label: "หัวข้อเงื่อนไข", placeholder: "🐾 เงื่อนไขมัดจำ" },
    ],
    closingLabel: "ข้อความปิดท้ายการ์ด (ไม่บังคับ)",
    hasTitleSize: true,
  },
  {
    key: "memberBalance",
    name: "ยอด Member คงเหลือ",
    desc: "แนบท้ายใบเสร็จให้ลูกค้า Member — แจ้งเครดิตคงเหลือ",
    colors: [
      { key: "headerColor", label: "สีหัวข้อ", fallback: "#5C4033" },
      { key: "accentColor", label: "สียอดคงเหลือ", fallback: "#C4956A" },
    ],
    fields: [
      { key: "customerName", label: "ชื่อลูกค้า" },
      { key: "usedToday", label: "บรรทัด “ใช้วันนี้ … บาท”" },
    ],
    texts: [],
    styleTexts: [
      { key: "title", label: "หัวข้อการ์ด", placeholder: "💎 สรุปยอด Member" },
      { key: "balanceLabel", label: "คำนำหน้ายอดคงเหลือ", placeholder: "คงเหลือ" },
      { key: "usedTodayPrefix", label: "คำนำหน้าบรรทัด \"ใช้วันนี้\"", placeholder: "ใช้วันนี้" },
    ],
    closingLabel: "ข้อความปิดท้ายการ์ด (ไม่บังคับ)",
    hasTitleSize: true,
  },
  {
    key: "payment",
    name: "แจ้งชำระเงิน (จากบิล)",
    desc: "ส่งจากหน้าบิล — รายการ + ยอดรวม + บัญชีโอน",
    colors: [
      { key: "headerColor", label: "สีหัวข้อ", fallback: "#5C4033" },
      { key: "accentColor", label: "สียอดรวม", fallback: "#C4956A" },
      { key: "buttonColor", label: "สีปุ่มคัดลอกบัญชี", fallback: "#bd3a6a" },
    ],
    fields: [
      { key: "items", label: "รายการสินค้า/บริการ" },
      { key: "bank", label: "กล่องเลขบัญชี + ปุ่มคัดลอก" },
    ],
    texts: [],
    styleTexts: [
      { key: "title", label: "หัวข้อการ์ด", placeholder: "💳 แจ้งชำระเงิน" },
      { key: "totalLabel", label: "คำนำหน้ายอดรวม", placeholder: "รวม" },
      { key: "accountNameLabel", label: "คำนำหน้าชื่อบัญชี", placeholder: "ชื่อบัญชี:" },
      { key: "copyButton", label: "คำในปุ่มคัดลอกเลขบัญชี", placeholder: "📋 คัดลอกเลขบัญชี" },
      { key: "detailButton", label: "คำในปุ่มดูรายละเอียด", placeholder: "ดูรายละเอียด" },
    ],
    closingLabel: "ข้อความปิดท้ายการ์ด (ไม่บังคับ)",
    hasTitleSize: true,
  },
  {
    key: "coupon",
    name: "คูปองส่วนลด",
    desc: "ยิงแคมเปญคูปองให้ลูกค้ากดรับ",
    colors: [
      { key: "headerColor", label: "สีแถบหัว", fallback: "#6e2f48" },
      { key: "headerTextColor", label: "สีตัวหนังสือหัว", fallback: "#FFFFFF" },
      { key: "accentColor", label: "สีตัวเลขส่วนลด", fallback: "#C4956A" },
      { key: "buttonColor", label: "สีปุ่มกดรับคูปอง", fallback: "#bd3a6a" },
    ],
    fields: [],
    texts: [],
    styleTexts: [
      { key: "header", label: "ข้อความบนแถบหัว", placeholder: "🎟️ คูปองส่วนลดพิเศษ" },
      { key: "amountLabel", label: "คำนำหน้ายอดส่วนลด", placeholder: "ส่วนลด" },
      { key: "button", label: "คำในปุ่ม", placeholder: "🎟️ กดรับคูปอง" },
    ],
    closingLabel: "ข้อความอธิบายวิธีใช้ (ไม่บังคับ)",
    hasTitleSize: true,
  },
  {
    key: "promo",
    name: "โปรโมชั่น (บรอดแคสต์)",
    desc: "การ์ดโปรที่ยิงหาลูกค้าหลายคนพร้อมกัน",
    colors: [
      { key: "headerColor", label: "สีแถบหัว (เมื่อไม่ใส่รูป)", fallback: "#6e2f48" },
      { key: "headerTextColor", label: "สีตัวหนังสือหัว", fallback: "#FFFFFF" },
      { key: "accentColor", label: "สีหัวข้อโปร", fallback: "#5C4033" },
      { key: "buttonColor", label: "สีปุ่มหลัก", fallback: "#bd3a6a" },
    ],
    fields: [],
    texts: [],
    styleTexts: [
      { key: "header", label: "ข้อความบนแถบหัว", placeholder: "✨ โปรโมชั่นของร้าน" },
      { key: "detailButton", label: "คำในปุ่ม (เมื่อไม่ได้กำหนดปุ่มเอง)", placeholder: "ดูรายละเอียด" },
    ],
    closingLabel: "ข้อความปิดท้ายการ์ด (ไม่บังคับ)",
    hasTitleSize: true,
  },
  {
    key: "readyForPickup",
    name: "น้องพร้อมกลับบ้าน",
    desc: "ส่งตอนอาบน้ำเสร็จ / เช็คเอาท์พร้อม ให้ลูกค้ามารับ",
    colors: [
      { key: "headerColor", label: "สีหัวข้อ", fallback: "#5C4033" },
      { key: "accentColor", label: "สีชื่อน้อง", fallback: "#C4956A" },
    ],
    fields: [
      { key: "customerName", label: "ชื่อลูกค้า" },
      { key: "pickupTime", label: "เวลาที่แจ้งว่าจะมารับ" },
    ],
    texts: [],
    styleTexts: [
      { key: "title", label: "หัวข้อการ์ด", placeholder: "🎉 น้องพร้อมกลับบ้านแล้วค่ะ" },
      {
        key: "groomBody",
        label: "ข้อความ (อาบน้ำเสร็จ)",
        placeholder: "อาบน้ำเสร็จเรียบร้อย สวยหล่อพร้อมกลับบ้านแล้วค่ะ",
        multiline: true,
      },
      {
        key: "roomBody",
        label: "ข้อความ (เช็คเอาท์ห้องพัก)",
        placeholder: "เช็คเอาท์เรียบร้อย รอคุณแม่มารับได้เลยค่ะ",
        multiline: true,
      },
      { key: "pickupTimeLabel", label: "ป้าย: เวลามารับ", placeholder: "🚗 เวลาที่แจ้งไว้ว่าจะมารับ" },
    ],
    closingLabel: "ข้อความปิดท้าย (ว่าง = ขอบคุณที่ไว้ใจ…)",
    hasTitleSize: true,
  },
  {
    key: "referralReward",
    name: "ได้คูปองชวนเพื่อน",
    desc: "ส่งหาคนชวน ตอนเพื่อนสมัครด้วยโค้ด และตอนเพื่อนมาใช้บริการครั้งแรก",
    colors: [
      { key: "headerColor", label: "สีแถบหัว", fallback: "#6e2f48" },
      { key: "headerTextColor", label: "สีตัวหนังสือหัว", fallback: "#FFFFFF" },
      { key: "buttonColor", label: "สีปุ่ม", fallback: "#bd3a6a" },
    ],
    fields: [{ key: "header", label: "แถบหัวการ์ด" }],
    texts: [],
    styleTexts: [
      { key: "header", label: "ข้อความบนแถบหัว", placeholder: REFERRAL_REWARD_DEFAULTS.header },
      {
        key: "signupBody",
        label: "ข้อความ: เพื่อนสมัครด้วยโค้ด ({amount} = มูลค่าคูปอง)",
        placeholder: REFERRAL_REWARD_DEFAULTS.signupBody,
        multiline: true,
      },
      {
        key: "visitBody",
        label: "ข้อความ: เพื่อนมาใช้บริการครั้งแรก ({amount} = มูลค่าคูปอง)",
        placeholder: REFERRAL_REWARD_DEFAULTS.visitBody,
        multiline: true,
      },
      { key: "expiry", label: "บรรทัดวันหมดอายุ ({days} = จำนวนวัน)", placeholder: REFERRAL_REWARD_DEFAULTS.expiry },
      { key: "button", label: "คำในปุ่ม", placeholder: REFERRAL_REWARD_DEFAULTS.button },
    ],
    closingLabel: "ข้อความท้ายการ์ด (ว่าง = ไม่มี)",
    hasTitleSize: true,
  },
  {
    key: "birthday",
    name: "อวยพรวันเกิด",
    desc: "ส่งตอนกดส่งที่หน้าวันเกิด — เนื้อความอวยพรแก้ได้ที่ตั้งค่า › ข้อความ",
    colors: [
      { key: "headerColor", label: "สีแถบหัว", fallback: "#6e2f48" },
      { key: "headerTextColor", label: "สีตัวหนังสือหัว", fallback: "#FFFFFF" },
      { key: "buttonColor", label: "สีปุ่ม", fallback: "#bd3a6a" },
    ],
    fields: [{ key: "header", label: "แถบหัวการ์ด" }],
    texts: [],
    styleTexts: [
      { key: "header", label: "ข้อความบนแถบหัว", placeholder: BIRTHDAY_CARD_DEFAULTS.header },
      { key: "button", label: "คำในปุ่ม (แสดงเฉพาะตอนแจกคูปอง)", placeholder: BIRTHDAY_CARD_DEFAULTS.button },
    ],
    closingLabel: "ข้อความท้ายการ์ด (ว่าง = ไม่มี)",
    hasTitleSize: true,
  },
  {
    key: "packageCard",
    name: "คอร์สของคุณ",
    desc: "ส่งตอนลูกค้าซื้อ/ได้รับคอร์ส — บอกจำนวนครั้งคงเหลือ",
    colors: [
      { key: "headerColor", label: "สีหัวข้อ", fallback: "#5C4033" },
      { key: "accentColor", label: "สีจำนวนครั้ง", fallback: "#C4956A" },
    ],
    fields: [],
    texts: [],
    styleTexts: [
      { key: "title", label: "หัวข้อการ์ด", placeholder: "🎫 คอร์สของคุณ" },
      { key: "usesLeftLabel", label: "ป้าย: ใช้ได้อีก", placeholder: "ใช้ได้อีก" },
    ],
    closingLabel: "ข้อความปิดท้าย (ว่าง = แจ้งร้านได้เลยตอนมาใช้บริการ…)",
    hasTitleSize: true,
  },
  {
    key: "roomPlan",
    name: "แพ็กห้อง / คอร์สแบ่งจ่าย",
    desc: "ส่งตอนรับชำระแต่ละงวด หรือแจ้งคืน/ครั้งคงเหลือ",
    colors: [
      { key: "headerColor", label: "สีหัวข้อ", fallback: "#5C4033" },
      { key: "accentColor", label: "สีจำนวนคงเหลือ", fallback: "#C4956A" },
    ],
    fields: [],
    texts: [],
    styleTexts: [
      { key: "paidTitleRoom", label: "หัวข้อ: รับชำระแพ็กห้อง", placeholder: "🧾 รับชำระแพ็กห้องแล้ว" },
      { key: "paidTitlePackage", label: "หัวข้อ: รับชำระคอร์ส", placeholder: "🧾 รับชำระคอร์สแล้ว" },
      { key: "titleRoom", label: "หัวข้อ: แจ้งคืนคงเหลือ", placeholder: "🏠 คืนคงเหลือของคุณ" },
      { key: "titlePackage", label: "หัวข้อ: แจ้งคอร์สคงเหลือ", placeholder: "🎫 คอร์สคงเหลือของคุณ" },
      { key: "leftLabel", label: "ป้าย: ที่ใช้ได้อีก (ว่าง = คืน/ครั้งที่ใช้ได้อีก)", placeholder: "คืนที่ใช้ได้อีก" },
      { key: "priceLabel", label: "ป้าย: ยอดแพ็ก", placeholder: "ยอดแพ็ก" },
      { key: "paidLabel", label: "ป้าย: จ่ายแล้ว", placeholder: "จ่ายแล้ว" },
      { key: "remainingLabel", label: "ป้าย: คงเหลือ", placeholder: "คงเหลือ" },
      { key: "installmentsLabel", label: "ป้าย: เหลืออีก (งวด)", placeholder: "เหลืออีก" },
      {
        key: "unpaidNote",
        label: "ข้อความตอนยังจ่ายไม่ครบ",
        placeholder: "เริ่มใช้คืนได้เมื่อชำระครบทุกงวดนะคะ",
        multiline: true,
      },
      { key: "statusLabel", label: "ป้าย: สถานะ", placeholder: "สถานะ" },
      { key: "statusPaid", label: "สถานะ: จ่ายครบแล้ว", placeholder: "ชำระครบ ใช้ได้เลย ✅" },
    ],
    closingLabel: "ข้อความท้ายการ์ดแพ็กห้อง (ว่าง = พักห้องไหน ระบบหักคืน…)",
    hasTitleSize: true,
  },
  {
    key: "pointsAward",
    name: "ได้รับแต้มสะสม",
    desc: "ส่งตอนร้านเติมแต้ม หรือกดใช้โปรแทนลูกค้า",
    colors: [
      { key: "headerColor", label: "สีหัวข้อ", fallback: "#5C4033" },
      { key: "accentColor", label: "สีจำนวนแต้ม", fallback: "#C4956A" },
    ],
    fields: [
      { key: "customerName", label: "ชื่อลูกค้า" },
      { key: "reason", label: "เหตุผลที่ได้แต้ม" },
      { key: "totalPoints", label: "แต้มสะสมรวม" },
    ],
    texts: [],
    styleTexts: [
      { key: "title", label: "หัวข้อการ์ด", placeholder: "🎁 ได้รับแต้มสะสมแล้ว" },
      { key: "pointsLabel", label: "ป้าย: แต้มที่ได้รับ", placeholder: "แต้มที่ได้รับ" },
      { key: "reasonLabel", label: "ป้าย: เหตุผล", placeholder: "เหตุผล" },
      { key: "totalLabel", label: "ป้าย: แต้มสะสมรวม", placeholder: "แต้มสะสมรวมตอนนี้" },
    ],
    closingLabel: "ข้อความปิดท้าย (ว่าง = ขอบคุณที่ไว้ใจ…)",
    hasTitleSize: true,
  },
  {
    key: "followUp",
    name: "ข้อความตามลูกค้า (กลุ่มที่ควรทัก)",
    desc: "ข้อความตั้งต้นของปุ่มส่ง LINE ในหน้าสรุปข้อมูล แยกตามกลุ่มลูกค้า — ส่งเป็นการ์ดโปรโมชั่น",
    colors: [],
    fields: [],
    texts: [],
  },
  {
    key: "missYou",
    name: "คิดถึงน้อง (ทักลูกค้าที่หายไป)",
    desc: "การ์ดที่ส่งตอนกด \"ทักลูกค้าทาง LINE\" ในหน้าลูกค้า และตอนระบบทักลูกค้าที่ไม่มานานให้อัตโนมัติ",
    colors: [
      { key: "headerColor", label: "สีแถบหัว", fallback: "#6e2f48" },
      { key: "headerTextColor", label: "สีตัวหนังสือหัว", fallback: "#FFFFFF" },
      { key: "buttonColor", label: "สีปุ่มแรก", fallback: "#bd3a6a" },
    ],
    fields: [{ key: "header", label: "แถบหัวการ์ด (ชื่อร้าน)" }],
    texts: [
      {
        stateKey: "followUpMessage",
        label: "ข้อความ",
        multiline: true,
        hint: "ใช้ได้: {name} = ชื่อลูกค้า · {pets} = ชื่อน้อง · {days} = จำนวนวันที่ไม่ได้มา · {shop} = ชื่อร้าน",
      },
    ],
    styleTexts: [
      { key: "header", label: "ข้อความบนแถบหัว (ว่าง = ชื่อร้าน)", placeholder: "🐾 ชื่อร้าน" },
      { key: "title", label: "หัวข้อ", placeholder: MISS_YOU_DEFAULT_TITLE },
    ],
    closingLabel: "ข้อความท้ายการ์ด (ว่าง = ไม่มี)",
    hasTitleSize: true,
  },
  {
    key: "groomFormFields",
    name: "ฟอร์มก่อนอาบน้ำ",
    desc: "คำถามที่ลูกค้าเห็นในฟอร์มก่อนอาบน้ำ — เปิด/ปิด แก้คำถาม เพิ่ม-ลบตัวเลือกเองได้",
    colors: [],
    fields: [],
    texts: [],
  },
  {
    key: "stayFormFields",
    name: "ฟอร์มก่อนเข้าพัก",
    desc: "คำถามที่ลูกค้าเห็นในฟอร์มข้อมูลน้องก่อนเข้าพัก / ฟอร์มประวัติ — เปิด/ปิด แก้คำถาม เพิ่ม-ลบตัวเลือกเองได้",
    colors: [],
    fields: [],
    texts: [],
  },
  {
    key: "registerFormFields",
    name: "ฟอร์มสมัครสมาชิก",
    desc: "ช่องในหน้าสมัครสมาชิก — เปิด/ปิด บังคับกรอก แก้ชื่อช่อง และเพิ่มช่องของร้านเองได้ (ชื่อ เบอร์โทร ชื่อน้อง ปิดไม่ได้)",
    colors: [],
    fields: [],
    texts: [],
  },
  {
    key: "consent",
    name: "เงื่อนไขเข้าพัก + ลายเซ็น",
    desc: "การ์ดชวนเซ็นข้อตกลง + หัวข้อและข้อตกลงที่ลูกค้าต้องอ่าน — เขียนเองได้ทุกข้อ",
    colors: [
      { key: "headerColor", label: "สีแถบหัว", fallback: "#6e2f48" },
      { key: "headerTextColor", label: "สีตัวหนังสือหัว", fallback: "#FFFFFF" },
      { key: "accentColor", label: "สีหัวข้อ", fallback: "#5C4033" },
      { key: "buttonColor", label: "สีปุ่มเซ็น", fallback: "#bd3a6a" },
    ],
    fields: [],
    styleTexts: [
      { key: "header", label: "ข้อความบนแถบหัว", placeholder: "📋 เงื่อนไขก่อนเข้าพัก" },
      { key: "stayLabel", label: "ป้าย: เข้าพัก", placeholder: "เข้าพัก" },
      { key: "stepsTitle", label: "หัวข้อขั้นตอน", placeholder: "⚠️ ก่อนฝากน้อง รบกวนทำ 2 ขั้นตอนนี้ก่อนนะคะ" },
      {
        key: "steps",
        label: "ขั้นตอน (ว่าง = ข้อความเดิม พร้อมจำนวนข้อ)",
        placeholder: "1. กดปุ่มด้านล่าง เพื่ออ่านข้อตกลง\n2. กดยอมรับ และเซ็นรับทราบในหน้านั้น",
        multiline: true,
      },
      { key: "button", label: "คำในปุ่ม", placeholder: "อ่านเงื่อนไข + เซ็นยินยอม" },
    ],
    closingLabel: "ข้อความท้ายการ์ด (ว่าง = แจ้งการดูแลเพิ่มเติม…)",
    hasTitleSize: true,
    texts: [
      { stateKey: "consentTitle", label: "หัวข้อข้อตกลง" },
      {
        stateKey: "consentTerms",
        label: "ข้อตกลงทั้งหมด (1 บรรทัด = 1 ข้อ — เพิ่ม/ลบ/แก้ได้อิสระ)",
        multiline: true,
      },
      // นัดอาบน้ำใช้ข้อตกลงชุดนี้แทน (การ์ด + หน้าเซ็น) — แยกจากกฎเข้าพัก
      { stateKey: "groomConsentTitle", label: "นัดอาบน้ำ: หัวข้อข้อตกลงอาบน้ำ" },
      {
        stateKey: "groomConsentTerms",
        label: "นัดอาบน้ำ: ข้อตกลงอาบน้ำ (1 บรรทัด = 1 ข้อ · \"หัวข้อ — เนื้อหา\" หัวข้อจะเป็นตัวหนา)",
        multiline: true,
      },
      { stateKey: "massageConsentTitle", label: "นัดนวด: หัวข้อข้อตกลงนวด" },
      {
        stateKey: "massageConsentTerms",
        label: "นัดนวด: ข้อตกลงนวด (คนจองนวดเห็นชุดนี้ · จองทั้งอาบน้ำและนวด = ต่อท้ายข้อตกลงอาบน้ำ · 1 บรรทัด = 1 ข้อ)",
        multiline: true,
      },
      // ลูกค้าที่เลือกภาษาอังกฤษในแอป — เว้นว่าง: ร้านใช้ข้อตกลงของระบบ = ฉบับอังกฤษของระบบ · ร้านแก้เอง = โชว์ภาษาไทยของร้าน
      {
        stateKey: "consentTitleEn",
        label: "English: หัวข้อข้อตกลงเข้าพัก (ไม่บังคับ)",
        hint: "ลูกค้าที่เลือกภาษาอังกฤษเห็นข้อความนี้ — เว้นว่างได้ ถ้าใช้ข้อตกลงเดิมของระบบ จะขึ้นภาษาอังกฤษให้อัตโนมัติ",
      },
      { stateKey: "consentTermsEn", label: "English: ข้อตกลงเข้าพัก (1 บรรทัด = 1 ข้อ · ไม่บังคับ)", multiline: true },
      { stateKey: "groomConsentTitleEn", label: "English: หัวข้อข้อตกลงอาบน้ำ (ไม่บังคับ)" },
      { stateKey: "groomConsentTermsEn", label: "English: ข้อตกลงอาบน้ำ (1 บรรทัด = 1 ข้อ · ไม่บังคับ)", multiline: true },
    ],
  },  {
    key: "copyText",
    name: "ข้อความก๊อปส่งเอง (ปุ่ม 📋 ก๊อปข้อความเต็ม)",
    desc: "เปิดแล้ว ทุกหน้าพรีวิวก่อนส่งการ์ดจะมีปุ่มก๊อปข้อความเต็มของการ์ด (รายการ ยอด ลิงก์) ไว้วางส่งลูกค้าในแชทเอง เช่นตอนโควตาข้อความ LINE เต็ม",
    colors: [],
    fields: [
      { key: "enabled", label: "เปิดปุ่ม 📋 ก๊อปข้อความเต็ม ในหน้าพรีวิวก่อนส่ง", defaultOff: true },
      { key: "links", label: "ใส่ลิงก์ของปุ่มในการ์ด (เช่น ลิงก์แนบสลิป / กรอกข้อมูล)" },
      {
        key: "keepMissed",
        label: "การ์ดอัตโนมัติส่งไม่ถึง (เช่นโควตาเต็ม) → เก็บไว้ที่หน้าแรกหลังบ้าน ให้ก๊อปส่งเอง/ส่งอีกครั้ง",
        defaultOff: true,
      },
      {
        key: "customerPage",
        label: "ปุ่ม 📋 ก๊อป ในหน้าข้อมูลลูกค้า (ก๊อปข้อความ + ลิงก์กรอกข้อมูลได้ในกดเดียว ไม่ต้องเปิดพรีวิว)",
        defaultOff: true,
      },
    ],
    texts: [],
    styleTexts: [
      { key: "header", label: "ข้อความขึ้นต้น (ว่าง = ไม่มี)", placeholder: "สวัสดีค่ะ 🐾", multiline: true },
      { key: "footer", label: "ข้อความปิดท้าย (ว่าง = ไม่มี)", placeholder: "สอบถามเพิ่มเติมทักแชทนี้ได้เลยนะคะ 🙏", multiline: true },
      { key: "headerEn", label: "English: ข้อความขึ้นต้น (ว่าง = ไม่มี)", placeholder: "Hello 🐾", multiline: true },
      { key: "footerEn", label: "English: ข้อความปิดท้าย (ว่าง = ไม่มี)", placeholder: "Feel free to message us here 🙏", multiline: true },
    ],
  },
];

const SWATCHES = [
  "#6e2f48", "#bd3a6a", "#C4956A", "#5C4033", "#B4553B", "#3E6990",
];

const BRAND_FALLBACK = { primary: "#a9855f", accent: "#ebc583", heading: "#5c4033" };

const TITLE_SIZES: { value: "" | "sm" | "md" | "lg" | "xl"; label: string }[] = [
  { value: "", label: "ค่าเริ่มต้น" },
  { value: "sm", label: "เล็ก" },
  { value: "md", label: "กลาง" },
  { value: "lg", label: "ใหญ่" },
  { value: "xl", label: "ใหญ่มาก" },
];

const SIZE_PREVIEW: Record<string, string> = {
  sm: "text-xs",
  md: "text-sm",
  lg: "text-base",
  xl: "text-lg",
};

function styleValue(st: CardStyleConfig, role: ColorRole) {
  return st[role.key] || role.fallback;
}

/* ── พรีวิวสด ── */
function Preview({
  meta,
  st,
  texts,
}: {
  meta: CardMeta;
  st: CardStyleConfig;
  texts: Record<string, string>;
}) {
  const show = (k: string) => st.show?.[k] !== false;
  // พรีวิวใช้ชื่อ/ที่อยู่/บัญชีของร้านนี้จริง ๆ — ไม่ใช่ชื่อระบบ
  const { config } = useConfig();
  const shop = config.business?.name || "ร้านของคุณ";
  const shopPlace = [shop, config.business?.location?.th].filter(Boolean).join(" · ");
  const accountName = config.payment?.accountName || shop;
  const c = (role: ColorRole["key"], fb: string) => st[role] || fb;
  /** ข้อความที่เก็บในตัวการ์ดเอง (cards.<key>.texts) — ว่าง = ใช้ค่าเริ่มต้น */
  const t = (k: string, fb: string) => st.texts?.[k] || fb;
  const titleCls = SIZE_PREVIEW[st.titleSize || ""] || "text-sm";
  // การ์ด "ยืนยันนัด" หน้าตาต่างกันระหว่างนัดอาบน้ำกับเข้าพัก — ให้เลือกดูได้ทั้งสองแบบ
  const [confirmVariant, setConfirmVariant] = useState<"groom" | "room">("groom");

  const bubble = "overflow-hidden rounded-2xl border border-[#e8e0d0] bg-white shadow-lg";
  const btn = (color: string, label: string) => (
    <div className="px-3 pb-3">
      <div className="rounded-lg py-2 text-center text-xs font-bold text-white" style={{ background: color }}>
        {label}
      </div>
    </div>
  );

  if (meta.key === "bookingConfirm" || meta.key === "bookingBooked") {
    const isRoomPreview = confirmVariant === "room";
    const booked = meta.key === "bookingBooked";
    return (
      <div>
        {/* หน้าตาการ์ดต่างกันระหว่างนัดอาบน้ำกับเข้าพัก — สลับดูได้ทั้งสองแบบ */}
        <div className="mb-2 flex overflow-hidden rounded-full border border-[#e8e0d0] text-[11px] font-bold">
          <button
            type="button"
            onClick={() => setConfirmVariant("groom")}
            className={`flex-1 py-1.5 transition ${
              !isRoomPreview ? "bg-latte-deep text-white" : "bg-white text-brown-soft"
            }`}
          >
            🛁 นัดอาบน้ำ
          </button>
          <button
            type="button"
            onClick={() => setConfirmVariant("room")}
            className={`flex-1 py-1.5 transition ${
              isRoomPreview ? "bg-latte-deep text-white" : "bg-white text-brown-soft"
            }`}
          >
            🏠 เข้าพักโรงแรม
          </button>
        </div>
        <div className={bubble}>
          <div className="px-4 py-3" style={{ background: c("headerColor", "#6e2f48") }}>
            <p className="text-xs font-extrabold" style={{ color: c("headerTextColor", "#FFFFFF") }}>
              {booked ? t("header", BOOKED_CARD_DEFAULTS.headerTitle) : t("header", "📅 กำหนดการนัด")}
            </p>
          </div>
          <div className="space-y-2 px-4 py-3 text-[11px] text-[#4E3E32]">
            <p className={`${titleCls} font-extrabold`} style={{ color: c("accentColor", "#5C4033") }}>
              {isRoomPreview ? "ห้องพัก · Soju" : "อาบน้ำ & กรูมมิ่ง · Soju"}
            </p>
            <p className="whitespace-pre-line text-[10px] text-[#A2907E]">
              {booked ? t("subtitle", BOOKED_CARD_DEFAULTS.introLine) : t("subtitle", "แจ้งกำหนดการนัด 🗓️")}
              {"\n"}คุณตาล
            </p>
            {isRoomPreview ? (
              <>
                <p>🗓️ <b>วันที่</b> — 24 ก.ค. 2569 → 26 ก.ค. 2569</p>
                <p>⏰ <b>เวลา / รายละเอียด</b> — ห้อง Mid Cozy</p>
              </>
            ) : (
              <>
                <p>🗓️ <b>วันที่</b> — 24 ก.ค. 2569</p>
                <p>⏰ <b>เวลา</b> — 12:30 น.</p>
              </>
            )}
            {booked && isRoomPreview && (
              <p>🛁 <b>{t("bathLabel", "อาบน้ำก่อนกลับบ้าน")}</b> — 26 ก.ค. 2569 · 09:30 (ถ้าจองอาบน้ำด้วย)</p>
            )}
            {show("location") && <p>📍 <b>สถานที่</b> — {shopPlace}</p>}
            {show("notes") && <p>📝 <b>หมายเหตุ</b> — แจ้งในแชทได้เลยนะคะ</p>}
            {!isRoomPreview && show("groomPrep") && (
              <p className="whitespace-pre-line rounded-lg bg-[#FBEEE0] px-2.5 py-2 text-[10px] font-bold text-[#B4553B]">
                {t(
                  "groomPrepNote",
                  "🍬 พกขนมที่น้องชอบมาด้วยนะคะ\n🧺 ใส่ตะกร้า/กระเป๋า หรือสายจูงทุกครั้งค่ะ"
                )}
              </p>
            )}
            {isRoomPreview && show("roomPrep") && (
              <p className="whitespace-pre-line rounded-lg bg-[#FBEEE0] px-2.5 py-2 text-[10px] font-bold text-[#B4553B]">
                {t(
                  "roomPrepNote",
                  "🧺 รบกวนพาน้องใส่ตะกร้า/กระเป๋าทุกครั้งที่มาใช้บริการด้วยนะคะ"
                )}
              </p>
            )}
          </div>
          {!booked && btn(c("buttonColor", "#bd3a6a"), "🐾 ยืนยันนัด")}
          {show("map") && <p className="pb-3 text-center text-[10px] font-bold text-[#3E6990]">🗺️ ดูแผนที่ / เส้นทาง</p>}
        </div>
      </div>
    );
  }

  if (meta.key === "billSummary") {
    return (
      <div className={bubble}>
        <div className="space-y-2 px-4 py-3 text-[11px] text-[#4E3E32]">
          <p className={`${titleCls} font-extrabold`} style={{ color: c("headerColor", "#5C4033") }}>
            💳 {texts.summaryFullTitle || "แจ้งยอดชำระ"}
          </p>
          <p className="text-[10px] text-[#A2907E]">Soju · ตาล</p>
          {show("schedule") && <p className="text-[10px] font-bold">🛁 นัดอาบน้ำ: 24 ก.ค. 12:30 น.</p>}
          {show("payItems") && (
            <>
              <hr className="border-[#eee3d2]" />
              <div className="flex justify-between"><span>อาบน้ำ Premium · ไซซ์ M</span><span>900 บาท</span></div>
              <div className="flex justify-between text-[#C08A2E]"><span>ส่วนลด</span><span>-45 บาท</span></div>
            </>
          )}
          <hr className="border-[#eee3d2]" />
          <div className="flex items-baseline justify-between">
            <span className="font-extrabold">ยอดสุทธิ</span>
            <span className="text-base font-extrabold" style={{ color: c("accentColor", "#C4956A") }}>855 บาท</span>
          </div>
          {show("freebies") && show("payItems") && (
            <div className="rounded-lg bg-[#FBF7F0] px-2.5 py-1.5 text-[10px]"><b>🎁 ของแถมฟรี</b> · กล้องวงจรปิด (CCTV)</div>
          )}
          {show("bank") && (
            <div className="rounded-lg bg-[#F4ECE0] px-2.5 py-2">
              <p className="font-extrabold">กรุงไทย</p>
              <p className="text-sm font-extrabold text-[#bd3a6a]">664-4-43446-0</p>
              <p className="text-[10px] text-[#A2907E]">ชื่อบัญชี: {accountName}</p>
            </div>
          )}
          {show("closing") && (
            <p className="whitespace-pre-line text-[10px] text-[#A2907E]">{st.closing || texts.summaryClosing || "โอนแล้วแจ้งสลิปได้เลยนะคะ 🧡"}</p>
          )}
        </div>
        {show("bank") && btn(c("buttonColor", "#bd3a6a"), "📋 คัดลอกเลขบัญชี")}
      </div>
    );
  }

  if (meta.key === "depositRequest") {
    return (
      <div className={bubble}>
        <div className="space-y-2 px-4 py-3 text-[11px] text-[#4E3E32]">
          <p className={`${titleCls} font-extrabold`} style={{ color: c("headerColor", "#5C4033") }}>
            {texts.depositRequestTitle || "🧡 ล็อกคิวให้น้องกันค่ะ"}
          </p>
          <p className="whitespace-pre-line">
            {(texts.depositRequestBody || "รบกวนชำระมัดจำเพื่อจองคิวนะคะ")
              .replace("{name}", "ตาล").replace(/\{(?:pet|cat)\}/g, "Soju")
              .replace("{amount}", "200").replace("{pct}", "")}
          </p>
          {show("note") && <p className="text-[10px] text-[#A2907E]">📝 โน้ต: จองคิววันเสาร์</p>}
          <div className="rounded-xl bg-[#FBF4E9] px-3 py-3 text-center">
            <p className="text-[10px] text-[#A2907E]">มัดจำที่ต้องโอน</p>
            <p className="text-2xl font-extrabold" style={{ color: c("accentColor", "#C4956A") }}>200 บาท</p>
          </div>
          {show("bank") && (
            <div className="rounded-lg bg-[#F4ECE0] px-2.5 py-2">
              <p className="font-extrabold">กรุงไทย</p>
              <p className="text-sm font-extrabold text-[#bd3a6a]">664-4-43446-0</p>
            </div>
          )}
          {st.closing && <p className="whitespace-pre-line text-[10px] text-[#A2907E]">{st.closing}</p>}
        </div>
        {btn(c("buttonColor", "#bd3a6a"), "📋 คัดลอกเลขบัญชี")}
      </div>
    );
  }

  if (meta.key === "receipt") {
    return (
      <div className={bubble}>
        <div className="px-4 py-3" style={{ background: c("headerColor", "#C4956A") }}>
          <p className={`${titleCls} font-extrabold`} style={{ color: c("headerTextColor", "#FFFFFF") }}>🧾 ใบเสร็จรับเงิน</p>
          <p className="text-[10px]" style={{ color: c("headerTextColor", "#FFFFFF") }}>{shop}</p>
        </div>
        <div className="space-y-2 px-4 py-3 text-[11px] text-[#4E3E32]">
          <p>🐾 <b>ลูกค้า</b> — Soju · ตาล</p>
          {show("invoiceNo") && <p>🔖 <b>เลขที่</b> — INV1784047676893</p>}
          <div className="rounded-xl bg-[#FBF4E9] px-3 py-3 text-center">
            <p className="text-[10px] text-[#A2907E]">ชำระแล้ว</p>
            <p className="text-2xl font-extrabold" style={{ color: c("accentColor", "#bd3a6a") }}>855 บาท</p>
          </div>
          {show("points") && (
            <div className="flex justify-between rounded-lg bg-[#F4ECE0] px-2.5 py-2">
              <span>🎁 แต้มสะสมที่ได้รับ</span><b className="text-[#C4956A]">+8</b>
            </div>
          )}
          {show("courses") && (
            <div className="space-y-1 rounded-lg bg-[#EEF5EC] px-2.5 py-2">
              <p className="font-extrabold text-[#3F5E3D]">{t("coursesLabel", "🎫 คอร์สคงเหลือ")}</p>
              <div className="flex justify-between gap-2">
                <span>คอร์สอาบน้ำ 10 ครั้ง (ใช้ไปบิลนี้ 1 ครั้ง)</span>
                <b className="shrink-0 text-[#2E7D4F]">เหลือ 6/10 ครั้ง</b>
              </div>
              <div className="flex justify-between gap-2">
                <span>คอร์สฝากเลี้ยง 5 คืน</span>
                <b className="shrink-0 text-[#2E7D4F]">เหลือ 5/5 คืน</b>
              </div>
            </div>
          )}
          {show("closing") && (
            <p className="whitespace-pre-line text-center text-[10px] text-[#A2907E]">{st.closing || `ขอบคุณที่ไว้วางใจ ${shop} นะคะ 🧡`}</p>
          )}
          {show("reviewBundle") && (
            <p className="rounded-lg border border-dashed border-[#d9c9a8] px-2 py-1.5 text-center text-[9px] text-[#A2907E]">
              ⭐ การ์ดขอรีวิวจะแนบไปใน push เดียวกัน (นับ 1 ข้อความ)
            </p>
          )}
        </div>
      </div>
    );
  }

  if (meta.key === "review") {
    return (
      <div className={bubble}>
        <div className="px-4 py-4 text-center" style={{ background: c("headerColor", "#FBF4E9") }}>
          {show("stars") && <p className="text-sm" style={{ color: c("accentColor", "#C4956A") }}>{t("stars", "⭐ ⭐ ⭐ ⭐ ⭐")}</p>}
          <p className={`mt-1 ${titleCls} font-extrabold`} style={{ color: c("headerTextColor", "#5C4033") }}>
            ขอบคุณที่ไว้วางใจ {shop} นะคะ 🧡
          </p>
        </div>
        <div className="space-y-1.5 px-4 py-3 text-[11px] text-[#4E3E32]">
          <p className="whitespace-pre-line">
            {(texts.reviewRequest || "ถ้าประทับใจ ฝากรีวิวให้ทีมงานหน่อยนะคะ")
              .replace("{shop}", shop).replace(/\{(?:pet|cat)\}/g, "น้อง Soju")}
          </p>
          {st.closing && <p className="whitespace-pre-line text-[10px] text-[#A2907E]">{st.closing}</p>}
        </div>
        {btn(c("buttonColor", "#C4956A"), t("button", "⭐ รีวิวให้เราหน่อยนะคะ"))}
      </div>
    );
  }

  if (meta.key === "consent") {
    const terms = (texts.consentTerms || "").split("\n").map((t) => t.trim()).filter(Boolean);
    return (
      <div className="space-y-3">
      <div className={bubble}>
        <div className="px-4 py-3" style={{ background: c("headerColor", "#6e2f48") }}>
          <p className="text-xs font-extrabold" style={{ color: c("headerTextColor", "#FFFFFF") }}>
            {t("header", "📋 เงื่อนไขก่อนเข้าพัก")}
          </p>
        </div>
        <div className="space-y-2 px-4 py-3 text-[11px] text-[#4E3E32]">
          <p className={`${titleCls} font-extrabold`} style={{ color: c("accentColor", "#5C4033") }}>
            {texts.consentTitle || "ข้อตกลงและเงื่อนไขการเข้าพัก"}
          </p>
          <p className="text-[10px] text-[#A2907E]">{shop} · 🐾 น้องเรเนล</p>
          <p className="text-[10px]">🗓️ {t("stayLabel", "เข้าพัก")} 20 ก.ค. → 26 ก.ค.</p>
          <div className="rounded-xl bg-[#FBF4E9] px-3 py-2.5">
            <p className="font-extrabold text-[#5C4033]">{t("stepsTitle", "⚠️ ก่อนฝากน้อง รบกวนทำ 2 ขั้นตอนนี้ก่อนนะคะ")}</p>
            <p className="mt-1 whitespace-pre-line">
              {t(
                "steps",
                `1. กดปุ่มด้านล่าง เพื่ออ่านข้อตกลง ${terms.length} ข้อ\n2. กดยอมรับ และเซ็นรับทราบในหน้านั้น`
              )}
            </p>
          </div>
          <p className="text-[10px] text-[#A2907E]">
            {st.closing || "แจ้งการดูแลเพิ่มเติมของน้องในหน้าเดียวกันได้เลยค่ะ 🧡"}
          </p>
        </div>
        {btn(c("buttonColor", "#bd3a6a"), t("button", "อ่านเงื่อนไข + เซ็นยินยอม"))}
      </div>
      <p className="text-center text-[10px] font-bold text-brown-soft">หน้าที่ลูกค้าเปิดอ่าน + เซ็น</p>
      <div className={bubble}>
        <div className="space-y-2 px-4 py-3 text-[11px] text-[#4E3E32]">
          <p className="text-sm font-extrabold text-[#5C4033]">📋 {texts.consentTitle || "ข้อตกลงและเงื่อนไขการเข้าพัก"}</p>
          <div className="space-y-1">
            {(terms.length ? terms : ["(ยังไม่มีข้อตกลง — พิมพ์ด้านซ้ายได้เลย)"]).slice(0, 5).map((t, i) => (
              <p key={i} className="rounded bg-[#F8F2E4] px-2 py-1 text-[10px]">{i + 1}. {t}</p>
            ))}
            {terms.length > 5 && (
              <p className="text-center text-[9px] text-[#A2907E]">…และอีก {terms.length - 5} ข้อ (เห็นครบในหน้าเซ็น)</p>
            )}
          </div>
        </div>
      </div>
      </div>
    );
  }

  if (meta.key === "prestay") {
    return (
      <div className={bubble}>
        <div className="px-4 py-3" style={{ background: c("headerColor", "#6e2f48") }}>
          <p className="text-xs font-extrabold" style={{ color: c("headerTextColor", "#FFFFFF") }}>
            {t("header", "🏠 เตรียมตัวก่อนเข้าพัก")}
          </p>
        </div>
        <div className="space-y-2 px-4 py-3 text-[11px] text-[#4E3E32]">
          <p className={`${titleCls} font-extrabold`} style={{ color: c("accentColor", "#5C4033") }}>🐾 เรเนล</p>
          <p className="text-[10px] text-[#A2907E]">{shop}</p>
          <p className="whitespace-pre-line">
            {(texts.prestayIntro?.trim() || DEFAULT_MESSAGES.prestayIntro).replace(/\{(?:pet|cat)\}/g, "น้องเรเนล")}
          </p>
          {(show("dates") || show("room")) && (
            <div className="space-y-1.5 rounded-xl bg-[#F4ECE0] px-3 py-2.5">
              {show("dates") && (
                <p>📅 <span className="text-[9px] text-[#9B8B7E]">วันเข้าพัก</span> <b className="text-[#bd3a6a]">20 → 26 ก.ค. 2569</b></p>
              )}
              {show("room") && (
                <p>🏠 <span className="text-[9px] text-[#9B8B7E]">ห้องพัก</span> <b>Mid Cozy</b></p>
              )}
            </div>
          )}
          {show("prep") && (
            <>
              <p className="pt-1 text-xs font-extrabold" style={{ color: c("headerColor", "#5C4033") }}>
                {t("prepTitle", "🧳 ของที่ต้องเตรียมมา")}
              </p>
              {texts.prestayPrepIntro?.trim() && (
                <p className="whitespace-pre-line text-[10px] text-[#A2907E]">{texts.prestayPrepIntro}</p>
              )}
              <div className="space-y-1 rounded-lg bg-[#FBF7F0] px-2.5 py-2 text-[10px]">
                {(texts.prestayPrepItems?.trim() ? texts.prestayPrepItems.split("\n") : DEFAULT_MESSAGES.prestayPrepItems)
                  .map((x) => x.trim())
                  .filter(Boolean)
                  .map((x, i) => (
                    <p key={i}>{x}</p>
                  ))}
              </div>
            </>
          )}
          {show("provided") && texts.prestayProvidedNote?.trim() && (
            <p className="whitespace-pre-line rounded-lg bg-[#EEF6F1] px-2.5 py-1.5 text-[10px] text-[#3F5A4C]">
              {texts.prestayProvidedNote}
            </p>
          )}
          {show("carrier") && (
            <p className="whitespace-pre-line rounded-lg bg-[#FBEEE0] px-2.5 py-1.5 text-[10px] font-bold text-[#B4553B]">
              {t(
                "carrierNote",
                "🧺 พาน้องมาในตะกร้า/กระเป๋านะคะ"
              )}
            </p>
          )}
          {show("litter") && usesLitter(config) && (
            <p className="rounded-lg bg-[#FBEEE0] px-2.5 py-1.5 text-[10px] text-[#B4553B]">⚠️ ห้องนี้พักไม่ถึง 3 วัน รบกวนเตรียมทรายมาด้วยนะคะ</p>
          )}
          {show("care") && (
            <p className="whitespace-pre-line rounded-lg bg-[#FBF0F1] px-2.5 py-1.5 text-[10px] text-[#7A6A5A]">
              {(texts.prestayCareNote?.trim() || DEFAULT_MESSAGES.prestayCareNote).replace(/\{(?:pet|cat)\}/g, "น้องเรเนล")}
            </p>
          )}
          <p className="pt-1 text-xs font-extrabold" style={{ color: c("headerColor", "#5C4033") }}>
            {t("intakeTitle", "📋 ข้อมูลที่ยังต้องส่งให้ร้าน")}
          </p>
          <div className="space-y-1 rounded-lg bg-[#FBF7F0] px-2.5 py-2 text-[10px]">
            <p>1. 📸 แนบสมุดวัคซีน</p>
            <p>2. {t("timeButton", "🕒 เลือกเวลาส่งน้อง")}</p>
            <p>3. 📋 อ่านกฎ + กดยินยอม</p>
          </div>
          <div className="rounded-xl bg-[#FBF4E9] px-3 py-2.5 text-center">
            <p className="text-[10px] text-[#A2907E]">{t("balanceLabel", "💳 ยอดคงเหลือที่ต้องโอน")}</p>
            <p className="text-lg font-extrabold text-[#C4956A]">1,496 บาท</p>
            <p className="text-[9px] text-[#A2907E]">มัดจำที่ชำระแล้ว 641 บาท</p>
            <p className="pt-1 font-extrabold">กรุงไทย · <span className="text-[#4A7348]">664-4-43446-0</span></p>
          </div>
          <p className="text-[9px] text-[#A2907E]">ข้อมูลที่ยังขาด / ยอดคงเหลือ จะขึ้นเฉพาะลูกค้าที่ยังไม่ได้ส่ง/ยังค้างยอด</p>
          {st.closing && <p className="whitespace-pre-line text-[10px] text-[#A2907E]">{st.closing}</p>}
        </div>
        {btn(c("buttonColor", "#bd3a6a"), "📋 เริ่มกรอกข้อมูล")}
        {btn("#8C7B6B", t("copyButton", "📋 คัดลอกเลขบัญชี"))}
        {show("map") && <p className="pb-3 text-center text-[10px] font-bold text-[#3E6990]">{t("mapButton", "🗺️ ดูแผนที่ / เส้นทาง")}</p>}
      </div>
    );
  }

  if (meta.key === "depositReminder") {
    const D = DEPOSIT_REMINDER_DEFAULTS;
    return (
      <div className={bubble}>
        <div className="px-4 py-3" style={{ background: c("headerColor", "#6e2f48") }}>
          <p className={`${titleCls} font-extrabold`} style={{ color: c("headerTextColor", "#FFFFFF") }}>
            {t("header", D.header)}
          </p>
        </div>
        <div className="space-y-2 px-4 py-3 text-[11px] text-[#4E3E32]">
          <p className="whitespace-pre-line">
            {(st.texts?.body?.trim() || D.body)
              .replace(/\{days\}/g, "7").replace(/\{(?:pet|cat)\}/g, "น้องโมจิ").replace(/\{shop\}/g, shop)
              .replace(/\{checkin\}/g, "20 ก.ค. 69").replace(/\{deposit\}/g, "641").replace(/\{remaining\}/g, "1,496")}
          </p>
          {show("schedule") && <p className="font-bold text-[#4A7348]">🏠 เข้าพัก: 20 ก.ค. 69 → 26 ก.ค. 69</p>}
          <div className="rounded-xl bg-[#FBF4E9] px-3 py-3 text-center">
            <p className="text-[10px] text-[#A2907E]">{t("amountLabel", D.amountLabel)}</p>
            <p className="text-2xl font-extrabold" style={{ color: c("accentColor", "#C4956A") }}>1,496 บาท</p>
            {show("deposit") && <p className="text-[10px] text-[#A2907E]">{t("depositPaidLabel", D.depositPaidLabel)} 641 บาท</p>}
          </div>
          {show("bank") && (
            <div className="rounded-lg bg-[#F4ECE0] px-2.5 py-2">
              <p className="font-extrabold">กรุงไทย</p>
              <p className="text-sm font-extrabold text-[#4A7348]">664-4-43446-0</p>
              <p className="text-[10px] text-[#A2907E]">{t("accountNameLabel", D.accountNameLabel)} {shop}</p>
            </div>
          )}
          {st.closing && <p className="whitespace-pre-line text-[10px] text-[#A2907E]">{st.closing}</p>}
        </div>
        {show("bank") && btn(c("buttonColor", "#bd3a6a"), t("copyButton", D.copyButton))}
      </div>
    );
  }

  if (meta.key === "timePicker") {
    return (
      <div className={bubble}>
        <div className="px-4 py-3" style={{ background: c("headerColor", "#6e2f48") }}>
          <p className={`${titleCls} font-extrabold`} style={{ color: c("headerTextColor", "#FFFFFF") }}>🕒 เลือกเวลาเข้าพัก</p>
        </div>
        <div className="space-y-2 px-4 py-3 text-[11px] text-[#4E3E32]">
          <p>น้องเรเนลเข้าพัก 20 ก.ค. นะคะ 🐾{"\n"}รบกวนเลือกเวลาที่สะดวกมาส่งน้องด้วยค่ะ</p>
          {st.closing && <p className="whitespace-pre-line text-[10px] text-[#A2907E]">{st.closing}</p>}
        </div>
        {btn(c("buttonColor", "#bd3a6a"), t("button", "🕒 เลือกเวลาส่งน้อง"))}
      </div>
    );
  }

  if (meta.key === "depositThanks") {
    return (
      <div className={bubble}>
        <div className="space-y-2 px-4 py-3 text-[11px] text-[#4E3E32]">
          <p className={`${titleCls} font-extrabold`} style={{ color: c("headerColor", "#5C4033") }}>
            💚 รับมัดจำเรียบร้อยแล้วค่ะ
          </p>
          <p>ขอบคุณคุณตาลที่ล็อกคิวให้น้อง Soju นะคะ คิวยืนยันเรียบร้อยแล้วค่ะ 🧡</p>
          <div className="space-y-1 rounded-lg bg-[#F4ECE0] px-2.5 py-2">
            <div className="flex justify-between">
              <span>{t("amountLabel", "มัดจำที่รับ")}</span>
              <b className="text-sm" style={{ color: c("accentColor", "#bd3a6a") }}>200 บาท</b>
            </div>
            {show("percent") && <p className="text-right text-[9px] text-[#A2907E]">(30% ของยอดรวม)</p>}
            {show("note") && <p className="text-[10px] text-[#A2907E]">จองคิววันเสาร์</p>}
          </div>
          {show("terms") && (
            <>
              <hr className="border-[#eee3d2]" />
              <p className="text-[10px] font-extrabold" style={{ color: c("headerColor", "#5C4033") }}>
                {t("termsTitle", "🐾 เงื่อนไขมัดจำ")}
              </p>
              <p className="text-[10px] text-[#7A6A5A]">• มัดจำใช้หักจากยอดรวมในวันรับบริการ</p>
              <p className="text-[10px] text-[#7A6A5A]">• เลื่อนนัดล่วงหน้า 24 ชม. ได้โดยไม่เสียมัดจำ</p>
            </>
          )}
          {st.closing && <p className="whitespace-pre-line text-[10px] text-[#A2907E]">{st.closing}</p>}
        </div>
      </div>
    );
  }

  if (meta.key === "memberBalance") {
    return (
      <div className={bubble}>
        <div className="space-y-1 px-4 py-4 text-[11px] text-[#4E3E32]">
          <p className={`${titleCls} font-extrabold`} style={{ color: c("headerColor", "#5C4033") }}>
            {t("title", "💎 สรุปยอด Member")}
          </p>
          {show("customerName") && <p className="pt-1 text-[10px] text-[#A2907E]">คุณตาล</p>}
          <p className="pt-1.5 text-lg font-extrabold" style={{ color: c("accentColor", "#C4956A") }}>
            {t("balanceLabel", "คงเหลือ")} 1,500 บาท
          </p>
          {show("usedToday") && <p className="pt-1 text-[10px]">ใช้วันนี้ 550 บาท · Soju</p>}
          {st.closing && <p className="whitespace-pre-line pt-2 text-[10px] text-[#A2907E]">{st.closing}</p>}
        </div>
      </div>
    );
  }

  if (meta.key === "payment") {
    return (
      <div className={bubble}>
        <div className="space-y-2 px-4 py-3 text-[11px] text-[#4E3E32]">
          <p className={`${titleCls} font-extrabold`} style={{ color: c("headerColor", "#5C4033") }}>
            {t("title", "💳 แจ้งชำระเงิน")}
          </p>
          <p className="text-[10px] text-[#A2907E]">Soju · ตาล</p>
          {show("items") && (
            <p className="whitespace-pre-line text-[10px]">อาบน้ำ Premium · ไซซ์ M 900 บาท{"\n"}ส่วนลด -45 บาท</p>
          )}
          <hr className="border-[#eee3d2]" />
          <p className="text-base font-extrabold" style={{ color: c("accentColor", "#C4956A") }}>รวม 855 บาท</p>
          {show("bank") && (
            <div className="rounded-lg bg-[#F4ECE0] px-2.5 py-2">
              <p className="font-extrabold">กรุงไทย</p>
              <p className="text-sm font-extrabold text-[#bd3a6a]">664-4-43446-0</p>
              <p className="text-[10px] text-[#A2907E]">ชื่อบัญชี: {accountName}</p>
            </div>
          )}
          {st.closing && <p className="whitespace-pre-line text-[10px] text-[#A2907E]">{st.closing}</p>}
        </div>
        {show("bank") && btn(c("buttonColor", "#bd3a6a"), "📋 คัดลอกเลขบัญชี")}
      </div>
    );
  }

  if (meta.key === "coupon") {
    return (
      <div className={bubble}>
        <div className="px-4 py-3" style={{ background: c("headerColor", "#6e2f48") }}>
          <p className="text-xs font-extrabold" style={{ color: c("headerTextColor", "#FFFFFF") }}>
            {t("header", "🎟️ คูปองส่วนลดพิเศษ")}
          </p>
        </div>
        <div className="space-y-2 px-4 py-3 text-[11px] text-[#4E3E32]">
          <p className={`${titleCls} font-extrabold`} style={{ color: c("accentColor", "#5C4033") }}>คิดถึงน้องจัง กลับมาหาเราหน่อยนะ 🧡</p>
          <div className="rounded-xl bg-[#FBF4E9] px-3 py-3 text-center">
            <p className="text-[10px] text-[#A2907E]">ส่วนลด</p>
            <p className="text-2xl font-extrabold" style={{ color: c("accentColor", "#C4956A") }}>100 บาท</p>
          </div>
          <p className="text-[10px] text-[#A2907E]">
            {st.closing || "กดรับแล้วเก็บไว้ในกระเป๋าคูปอง ใช้เป็นส่วนลดได้เลย"} (ใช้ได้ 30 วัน) 🧡
          </p>
        </div>
        {btn(c("buttonColor", "#bd3a6a"), t("button", "🎟️ กดรับคูปอง"))}
      </div>
    );
  }

  if (meta.key === "promo") {
    return (
      <div className={bubble}>
        <div className="px-4 py-5" style={{ background: c("headerColor", "#6e2f48") }}>
          <p className="text-sm font-extrabold" style={{ color: c("headerTextColor", "#FFFFFF") }}>
            {t("header", `✨ โปรโมชั่น ${shop}`)}
          </p>
          <p className="text-[9px]" style={{ color: c("headerTextColor", "#FFFFFF") }}>(ถ้าใส่รูปโปร รูปจะแทนแถบนี้)</p>
        </div>
        <div className="space-y-2 px-4 py-3 text-[11px] text-[#4E3E32]">
          <p className={`${titleCls} font-extrabold`} style={{ color: c("accentColor", "#5C4033") }}>โปรเดือนกรกฎา อาบน้ำลด 15%</p>
          <p className="text-[10px] font-extrabold" style={{ color: c("buttonColor", "#bd3a6a") }}>ลด 15%</p>
          <p>จองคิวภายในสิ้นเดือนนี้ รับส่วนลดทันทีนะคะ 🐾</p>
          {st.closing && <p className="whitespace-pre-line text-[10px] text-[#A2907E]">{st.closing}</p>}
        </div>
        {btn(c("buttonColor", "#bd3a6a"), "ดูรายละเอียด")}
      </div>
    );
  }

  if (meta.key === "followUp") {
    return (
      <div className="space-y-3">
        {FOLLOW_UP_MESSAGES.map((m) => (
          <div key={m.id}>
            <p className="mb-1 text-center text-[10px] font-bold text-white">{m.label}</p>
            <div className={bubble}>
              <div className="px-4 py-2.5" style={{ background: "#6e2f48" }}>
                <p className="text-[11px] font-extrabold text-white">✨ โปรโมชั่น {shop}</p>
              </div>
              <div className="space-y-1 px-4 py-3 text-[11px] text-[#4E3E32]">
                <p className="text-sm font-extrabold text-[#5C4033]">{t(followUpKey(m.id, "Title"), m.title)}</p>
                <p className="whitespace-pre-line">{t(followUpKey(m.id, "Body"), m.body)}</p>
              </div>
              {followUpActions(m.id, st.texts).map((id, i) => (
                <div key={id} className="px-3 pb-2 last:pb-3">
                  <div
                    className="rounded-lg py-1.5 text-center text-[11px] font-bold"
                    style={i === 0 ? { background: "#bd3a6a", color: "#fff" } : { border: "1px solid #bd3a6a", color: "#bd3a6a" }}
                  >
                    {broadcastActionLabel(id)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (meta.key === "missYou") {
    // ตัวอย่างใช้ชื่อสมมติ — ตอนส่งจริงระบบเติมชื่อลูกค้า/น้อง/จำนวนวันของคนนั้นให้
    const body = (texts.followUpMessage || "")
      .replace(/\{name\}/g, "คุณตาล")
      .replace(/\{(pets|cats)\}/g, "มะลิ")
      .replace(/\{days\}/g, "75")
      .replace(/\{shop\}/g, shop);
    const actions = missYouActions(st.texts);
    return (
      <div className={bubble}>
        {show("header") && (
          <div className="px-4 py-3" style={{ background: c("headerColor", "#6e2f48") }}>
            <p className="text-xs font-extrabold" style={{ color: c("headerTextColor", "#FFFFFF") }}>
              {t("header", `🐾 ${shop}`)}
            </p>
          </div>
        )}
        <div className="space-y-1 px-4 py-4 text-[11px] text-[#4E3E32]">
          <p className={`${titleCls} font-extrabold text-[#5C4033]`}>{t("title", MISS_YOU_DEFAULT_TITLE)}</p>
          <p className="whitespace-pre-line pt-1">{body}</p>
          {st.closing && <p className="whitespace-pre-line pt-2 text-[10px] text-[#A2907E]">{st.closing}</p>}
        </div>
        {actions.map((id, i) => (
          <div key={id} className="px-3 pb-2 last:pb-3">
            <div
              className="rounded-lg py-1.5 text-center text-[11px] font-bold"
              style={i === 0 ? { background: c("buttonColor", "#bd3a6a"), color: "#fff" } : { background: "#EFEFEF", color: "#4E3E32" }}
            >
              {broadcastActionLabel(id)}
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (meta.key === "referralReward" || meta.key === "birthday") {
    // ตัวอย่างใช้ชื่อสมมติ — ตอนส่งจริงระบบเติมชื่อน้อง/วันนัด/มูลค่าคูปองให้
    const d =
      meta.key === "referralReward"
          ? {
              header: t("header", REFERRAL_REWARD_DEFAULTS.header),
              body: fillCardText(t("signupBody", REFERRAL_REWARD_DEFAULTS.signupBody), { amount: 50 }),
              note: fillCardText(t("expiry", REFERRAL_REWARD_DEFAULTS.expiry), { days: 30 }),
              button: t("button", REFERRAL_REWARD_DEFAULTS.button),
            }
          : {
              header: t("header", BIRTHDAY_CARD_DEFAULTS.header),
              body: "🎂 สุขสันต์วันเกิดน้องมะลินะคะ ขอให้แข็งแรง ซนสุดๆ ไปอีกปีค่ะ 🧡\n\n🎁 ร้านมีของขวัญวันเกิดให้ — คูปองส่วนลด 100 บาท เก็บไว้ในกระเป๋าคูปองแล้วนะคะ (ใช้ได้ 30 วัน) 🎟️",
              note: "",
              button: t("button", BIRTHDAY_CARD_DEFAULTS.button),
            };
    return (
      <div className={bubble}>
        {show("header") && (
          <div className="px-4 py-3" style={{ background: c("headerColor", "#6e2f48") }}>
            <p className={`${titleCls} font-extrabold`} style={{ color: c("headerTextColor", "#FFFFFF") }}>
              {d.header}
            </p>
          </div>
        )}
        <div className="space-y-1 px-4 py-4 text-[11px] text-[#4E3E32]">
          <p className="whitespace-pre-line">{d.body}</p>
          {d.note && <p className="pt-1 text-[10px] text-[#A2907E]">{d.note}</p>}
          {st.closing && <p className="whitespace-pre-line pt-2 text-[10px] text-[#A2907E]">{st.closing}</p>}
        </div>
        <div className="px-3 pb-3">
          <div
            className="rounded-lg py-1.5 text-center text-[11px] font-bold"
            style={{ background: c("buttonColor", "#bd3a6a"), color: "#fff" }}
          >
            {d.button}
          </div>
        </div>
      </div>
    );
  }

  if (meta.key === "readyForPickup") {
    return (
      <div className={bubble}>
        <div className="space-y-1 px-4 py-4 text-[11px] text-[#4E3E32]">
          <p className={`${titleCls} font-extrabold`} style={{ color: c("headerColor", "#5C4033") }}>
            {t("title", "🎉 น้องพร้อมกลับบ้านแล้วค่ะ")}
          </p>
          {show("customerName") && <p className="pt-1 text-[10px] text-[#A2907E]">คุณตาล</p>}
          <div className="mt-2 rounded-lg bg-[#F4ECE0] px-3 py-2.5">
            <p className="font-extrabold" style={{ color: c("accentColor", "#C4956A") }}>น้อง Soju</p>
            <p className="mt-0.5 whitespace-pre-line">
              {t("groomBody", "อาบน้ำเสร็จเรียบร้อย สวยหล่อพร้อมกลับบ้านแล้วค่ะ")}
            </p>
          </div>
          {show("pickupTime") && (
            <p className="pt-1 text-[10px] text-[#A2907E]">{t("pickupTimeLabel", "🚗 เวลาที่แจ้งไว้ว่าจะมารับ")}: 17:00 น.</p>
          )}
          <p className="whitespace-pre-line pt-2 text-[10px] text-[#A2907E]">
            {st.closing || `ขอบคุณที่ไว้ใจ ${shop} นะคะ 🧡`}
          </p>
        </div>
      </div>
    );
  }

  if (meta.key === "packageCard") {
    return (
      <div className={bubble}>
        <div className="space-y-1 px-4 py-4 text-[11px] text-[#4E3E32]">
          <p className={`${titleCls} font-extrabold`} style={{ color: c("headerColor", "#5C4033") }}>
            {t("title", "🎫 คอร์สของคุณ")}
          </p>
          <p className="pt-1 text-[10px] text-[#A2907E]">คุณตาล</p>
          <p className="pt-2 text-xs font-extrabold">อาบน้ำ Premium 5 ครั้ง</p>
          <div className="mt-2 rounded-xl bg-[#FBF4E9] px-3 py-3 text-center">
            <p className="text-[10px] text-[#A2907E]">{t("usesLeftLabel", "ใช้ได้อีก")}</p>
            <p className="text-2xl font-extrabold" style={{ color: c("accentColor", "#C4956A") }}>5 / 5 ครั้ง</p>
          </div>
          <p className="whitespace-pre-line pt-2 text-[10px] text-[#A2907E]">
            {st.closing || "แจ้งร้านได้เลยตอนมาใช้บริการว่าจะหักจากคอร์สนะคะ 🧡"}
          </p>
        </div>
      </div>
    );
  }

  if (meta.key === "roomPlan") {
    const row = (label: string, value: string, tone = "") => (
      <p className="flex justify-between gap-2 text-[11px]">
        <span className="text-[#A2907E]">{label}</span>
        <span className={`font-bold ${tone}`}>{value}</span>
      </p>
    );
    return (
      <div className={bubble}>
        <div className="space-y-1.5 px-4 py-4 text-[11px] text-[#4E3E32]">
          <p className={`${titleCls} font-extrabold`} style={{ color: c("headerColor", "#5C4033") }}>
            {t("paidTitleRoom", "🧾 รับชำระแพ็กห้องแล้ว")}
          </p>
          <p className="text-[10px] text-[#A2907E]">คุณตาล</p>
          <p className="text-xs font-extrabold">แพ็กพักรายเดือน 10 คืน</p>
          <p className="text-[11px] font-bold text-[#6E8B5E]">รับงวดที่ 1 3,000 บาท เรียบร้อยค่ะ 🧡</p>
          <div className="rounded-xl bg-[#FBF4E9] px-3 py-3 text-center">
            <p className="text-[10px] text-[#A2907E]">{t("leftLabel", "คืนที่ใช้ได้อีก")}</p>
            <p className="text-2xl font-extrabold" style={{ color: c("accentColor", "#C4956A") }}>10 คืน</p>
          </div>
          <hr className="border-[#eee3d2]" />
          {row(t("priceLabel", "ยอดแพ็ก"), "9,000 บาท")}
          {row(t("paidLabel", "จ่ายแล้ว"), "3,000 บาท", "text-[#6E8B5E]")}
          {row(t("remainingLabel", "คงเหลือ"), "6,000 บาท", "text-[#C0703A]")}
          {row(t("installmentsLabel", "เหลืออีก"), "2 งวด (งวดละ ~3,000)")}
          <p className="whitespace-pre-line text-[10px] text-[#C0703A]">
            {t("unpaidNote", "เริ่มใช้คืนได้เมื่อชำระครบทุกงวดนะคะ")}
          </p>
          <p className="whitespace-pre-line pt-1 text-[10px] text-[#A2907E]">
            {st.closing || "พักห้องไหน ระบบหักคืนของห้องนั้นให้ตามจริงนะคะ 🐾"}
          </p>
        </div>
      </div>
    );
  }

  if (meta.key === "pointsAward") {
    return (
      <div className={bubble}>
        <div className="space-y-1 px-4 py-4 text-[11px] text-[#4E3E32]">
          <p className={`${titleCls} font-extrabold`} style={{ color: c("headerColor", "#5C4033") }}>
            {t("title", "🎁 ได้รับแต้มสะสมแล้ว")}
          </p>
          {show("customerName") && <p className="pt-1 text-[10px] text-[#A2907E]">คุณตาล</p>}
          <div className="mt-2 flex items-center justify-between rounded-lg bg-[#F4ECE0] px-3 py-2.5">
            <span className="text-[#5C4033]">{t("pointsLabel", "แต้มที่ได้รับ")}</span>
            <span className="text-lg font-extrabold" style={{ color: c("accentColor", "#C4956A") }}>+50</span>
          </div>
          {show("reason") && <p className="pt-1">{t("reasonLabel", "เหตุผล")}: รีวิวร้านใน Google</p>}
          {show("totalPoints") && (
            <p className="text-[10px] text-[#A2907E]">{t("totalLabel", "แต้มสะสมรวมตอนนี้")} 320 แต้ม</p>
          )}
          <p className="whitespace-pre-line pt-2 text-[10px] text-[#A2907E]">
            {st.closing || `ขอบคุณที่ไว้ใจ ${shop} นะคะ 🧡`}
          </p>
        </div>
      </div>
    );
  }

  if (meta.key === "intake") {
    return (
      <div className={bubble}>
        <div className="px-4 py-3" style={{ background: c("headerColor", "#6e2f48") }}>
          <p className="text-xs font-extrabold" style={{ color: c("headerTextColor", "#FFFFFF") }}>
            {t("headerStay", INTAKE_CARD_DEFAULTS.headerStay)}
          </p>
        </div>
        <div className="space-y-2 px-4 py-3 text-[11px] text-[#4E3E32]">
          <p className={`${titleCls} font-extrabold`} style={{ color: c("accentColor", "#5C4033") }}>🐾 น้องโรเซ่, Soju</p>
          <p className="text-[10px] text-[#A2907E]">{shop} · 🏠 เข้าพัก: 24 ต.ค. → 27 ต.ค.</p>
          <p className="whitespace-pre-line">
            {t("body", INTAKE_CARD_DEFAULTS.body).replace(/\{(?:pet|cat)\}/g, "น้องโรเซ่, Soju").replaceAll("{shop}", shop)}
          </p>
          <div className="space-y-0.5 text-xs text-[#5C4033]">
            {[
              `${t("stayInfoButton", INTAKE_CARD_DEFAULTS.stayInfoButton)} (2 ตัว)`,
              `${t("vaccineButton", INTAKE_CARD_DEFAULTS.vaccineButton)} (2 ตัว)`,
              t("idcardButton", INTAKE_CARD_DEFAULTS.idcardButton),
              t("consentButton", INTAKE_CARD_DEFAULTS.consentButton),
            ].map((label, i) => (
              <p key={label}>{i + 1}. {label}</p>
            ))}
          </div>
          <div className="flex items-center justify-between rounded-lg bg-[#F4ECE0] px-3 py-2.5">
            <span className="text-[#5C4033]">{t("depositLabel", INTAKE_CARD_DEFAULTS.depositLabel)}</span>
            <span className="text-sm font-extrabold" style={{ color: c("accentColor", "#C4956A") }}>500 บาท</span>
          </div>
          {st.closing && <p className="whitespace-pre-line text-[10px] text-[#A2907E]">{st.closing}</p>}
        </div>
        <div className="space-y-1.5 px-3 pb-3">
          <div
            className="rounded-lg py-2 text-center text-xs font-bold text-white"
            style={{ background: c("buttonColor", "#bd3a6a") }}
          >
            {t("startButton", INTAKE_CARD_DEFAULTS.startButton)}
          </div>
          <div className="rounded-lg bg-[#EFEFEF] py-2 text-center text-xs font-bold text-[#555]">
            {t("copyButton", INTAKE_CARD_DEFAULTS.copyButton)}
          </div>
        </div>
        <p className="px-4 pb-3 text-[10px] text-[#A2907E]">
          ตัวอย่างนี้โชว์ครบทุกขั้น — ส่งจริงจะมีเฉพาะเรื่องที่ลูกค้ายังไม่ได้ส่ง (รอบถัดไปมักเหลือแค่กฎ)
        </p>
      </div>
    );
  }

  if (meta.key === "docRequest") {
    const one = (kind: "vaccine" | "idcard") => (
      <div className={bubble}>
        <div className="px-4 py-3" style={{ background: c("headerColor", "#6e2f48") }}>
          <p className="text-xs font-extrabold" style={{ color: c("headerTextColor", "#FFFFFF") }}>
            {t(`${kind}Header`, DOC_REQUEST_DEFAULTS[`${kind}Header`])}
          </p>
        </div>
        <div className="space-y-2 px-4 py-3 text-[11px] text-[#4E3E32]">
          <p className={`${titleCls} font-extrabold`} style={{ color: c("accentColor", "#5C4033") }}>🐾 น้อง Soju</p>
          <p className="text-[10px] text-[#A2907E]">{shop} · 🏠 เข้าพัก: 24 ต.ค. → 27 ต.ค.</p>
          <p className="whitespace-pre-line">
            {t(`${kind}Body`, DOC_REQUEST_DEFAULTS[`${kind}Body`]).replace(/\{(?:pet|cat)\}/g, "น้อง Soju")}
          </p>
          {st.closing && <p className="whitespace-pre-line text-[10px] text-[#A2907E]">{st.closing}</p>}
        </div>
        {btn(c("buttonColor", "#bd3a6a"), t(`${kind}Button`, DOC_REQUEST_DEFAULTS[`${kind}Button`]))}
      </div>
    );
    return (
      <div className="space-y-3">
        {one("vaccine")}
        {one("idcard")}
      </div>
    );
  }

  if (meta.key === "copyText") {
    const sample = messagesToPlainText(
      [
        {
          type: "flex",
          altText: "แจ้งยอดชำระ",
          contents: {
            type: "bubble",
            body: {
              type: "box",
              layout: "vertical",
              contents: [
                { type: "text", text: "💳 แจ้งยอดชำระ" },
                { type: "text", text: "คุณ Ploy · น้อง Lucky" },
                { type: "separator" },
                { type: "box", layout: "horizontal", contents: [{ type: "text", text: "ห้องพัก 3 คืน" }, { type: "text", text: "1,950 บาท" }] },
                { type: "box", layout: "horizontal", contents: [{ type: "text", text: "อาบน้ำ" }, { type: "text", text: "500 บาท" }] },
                { type: "separator" },
                { type: "box", layout: "horizontal", contents: [{ type: "text", text: "ยอดชำระ" }, { type: "text", text: "2,450 บาท" }] },
              ],
            },
            footer: {
              type: "box",
              layout: "vertical",
              contents: [{ type: "button", action: { type: "uri", label: "📎 โอนแล้ว แนบสลิป", uri: "https://liff.line.me/…/pay" } }],
            },
          },
        },
      ],
      copyTextOptions(st, "th")
    );
    return (
      <div className="rounded-2xl border border-[#e8e0d0] bg-white p-3 shadow-lg">
        <p className="mb-2 text-[10px] font-bold text-[#A2907E]">ตัวอย่างข้อความที่ก๊อปได้ (การ์ดแจ้งยอดชำระ)</p>
        <pre className="whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-[#4E3E32]">{sample}</pre>
      </div>
    );
  }

  if (meta.key === "fleaUpdate") {
    return (
      <div className={bubble}>
        <div className="px-4 py-3" style={{ background: c("headerColor", "#6e2f48") }}>
          <p className="text-xs font-extrabold" style={{ color: c("headerTextColor", "#FFFFFF") }}>{t("header", FLEA_CARD_DEFAULTS.header)}</p>
        </div>
        <div className="space-y-2 px-4 py-3 text-[11px] text-[#4E3E32]">
          <p className={`${titleCls} font-extrabold`} style={{ color: c("accentColor", "#5C4033") }}>🐾 น้อง Soju</p>
          <p className="whitespace-pre-line">{t("body", FLEA_CARD_DEFAULTS.body).replace(/\{(?:pet|cat)\}/g, "น้อง Soju")}</p>
          {st.closing && <p className="whitespace-pre-line text-[10px] text-[#A2907E]">{st.closing}</p>}
        </div>
        {btn(c("buttonColor", "#bd3a6a"), t("button", FLEA_CARD_DEFAULTS.button))}
      </div>
    );
  }

  // groomInfo
  return (
    <div className={bubble}>
      <div className="px-4 py-3" style={{ background: c("headerColor", "#6e2f48") }}>
        <p className="text-xs font-extrabold" style={{ color: c("headerTextColor", "#FFFFFF") }}>{t("header", "🩺 ประวัติน้องก่อนอาบน้ำ")}</p>
      </div>
      <div className="space-y-2 px-4 py-3 text-[11px] text-[#4E3E32]">
        <p className={`${titleCls} font-extrabold`} style={{ color: c("accentColor", "#5C4033") }}>🐾 Soju</p>
        {show("date") && <p className="text-[10px] text-[#A2907E]">📅 นัดอาบน้ำ: 24 ก.ค. 12:30</p>}
        <p className="whitespace-pre-line">
          {(texts.groomInfoIntro || "รบกวนแจ้งประวัติน้องสั้นๆ นะคะ 🐾")
            .replace("{shop}", shop).replace(/\{(?:pet|cat)\}/g, "น้อง Soju")}
        </p>
        {st.closing && <p className="whitespace-pre-line text-[10px] text-[#A2907E]">{st.closing}</p>}
      </div>
      {btn(c("buttonColor", "#bd3a6a"), t("button", "🩺 แจ้งประวัติน้อง"))}
    </div>
  );
}

/** การ์ดที่เป็นตัวแก้ฟอร์มลูกค้า (ไม่ใช่การ์ด LINE) */
const FORM_KEYS = ["groomFormFields", "stayFormFields", "registerFormFields"];

export default function CardsStudioPage() {
  const [cards, setCards] = useState<Record<string, CardStyleConfig>>({});
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [groomForm, setGroomForm] = useState<GroomFormConfig>({});
  const [stayForm, setStayForm] = useState<GroomFormConfig>({});
  // "การดูแลเหมือนน้องอีกตัว" — เปิด/ปิด (ฟีเจอร์ sameCare: ไม่ได้ตั้ง = เปิด ยกเว้นร้าน bootstrap) + ข้อที่คัดลอกได้
  const [sameCare, setSameCare] = useState<SameCareConfig>({});
  const [sameCareOn, setSameCareOn] = useState(false);
  const [sameCareTouched, setSameCareTouched] = useState(false);
  const [registerForm, setRegisterForm] = useState<RegisterFormConfig>({});
  // ช่องข้อมูลลูกค้าเพิ่มเติมของร้าน (เช่น เลขไอดีกล้องวงจรปิด)
  const [customerFields, setCustomerFields] = useState<CustomerField[]>([]);
  const [formPosters, setFormPosters] = useState<FormPostersConfig>({});
  // ร้านหมาเห็นตัวเลือกหน้าคน/คำถามของหมา เหมือนที่ลูกค้าเห็นจริง
  const [petKind, setPetKind] = useState<string | undefined>();
  const [branding, setBranding] = useState(BRAND_FALLBACK);
  const [hasBrand, setHasBrand] = useState(false);
  const [activeKey, setActiveKey] = useState(CARDS[0].key);
  // เปิดตรงการ์ดที่ต้องการจากลิงก์ (เช่น ?card=missYou จากหน้าลูกค้า)
  useEffect(() => {
    const want = new URLSearchParams(window.location.search).get("card");
    if (want && CARDS.some((c) => c.key === want)) setActiveKey(want);
  }, []);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    fetch("/api/config")
      .then((r) => r.json())
      .then((d) => {
        const cfg = d.config || {};
        setCards(cfg.cards || {});
        setGroomForm(cfg.groomForm || {});
        setStayForm(cfg.stayForm || {});
        setSameCare(cfg.sameCare || {});
        setSameCareOn(cfg.features?.sameCare === true || (cfg.features?.sameCare !== false && !featureDefaultOff(cfg, "sameCare")));
        setRegisterForm(cfg.registerForm || {});
        setCustomerFields(Array.isArray(cfg.customerFields) ? cfg.customerFields : []);
        setFormPosters(cfg.formPosters || {});
        setPetKind(cfg.business?.petKind);
        setBranding({ ...BRAND_FALLBACK, ...cfg.branding });
        setHasBrand(Boolean(cfg.branding?.primary));
        setTexts({
          summaryBookingTitle: cfg.billing?.summaryBookingTitle || "",
          summaryDepositTitle: cfg.billing?.summaryDepositTitle || "",
          summaryFullTitle: cfg.billing?.summaryFullTitle || "",
          summaryClosing: cfg.billing?.summaryClosing || "",
          depositRequestTitle: cfg.messages?.depositRequestTitle || "",
          depositRequestBody: cfg.messages?.depositRequestBody || "",
          reviewRequest: cfg.messages?.reviewRequest || "",
          groomInfoIntro: cfg.messages?.groomInfoIntro || "",
          // การ์ดคิดถึงน้อง — เนื้อความเก็บที่เดียวกับหน้าตั้งค่า › ลูกค้า (crm.followUpMessage)
          followUpMessage: cfg.crm?.followUpMessage || "",
          consentTitle: cfg.messages?.consentTitle || "",
          consentTerms: (cfg.messages?.consentTerms || []).join("\n"),
          groomConsentTitle: cfg.messages?.groomConsentTitle || "",
          groomConsentTerms: (cfg.messages?.groomConsentTerms || []).join("\n"),
          massageConsentTerms: (cfg.messages?.massageConsentTerms || []).join("\n"),
          massageConsentTitle: cfg.messages?.massageConsentTitle || "",
          consentTitleEn: cfg.messages?.consentTitleEn || "",
          consentTermsEn: (cfg.messages?.consentTermsEn || []).join("\n"),
          groomConsentTitleEn: cfg.messages?.groomConsentTitleEn || "",
          groomConsentTermsEn: (cfg.messages?.groomConsentTermsEn || []).join("\n"),
          // การ์ดเลือกเวลาเช็คอิน/เช็คเอาท์
          checkinReminder: cfg.messages?.checkinReminder || "",
          checkoutReminder: cfg.messages?.checkoutReminder || "",
          // การ์ดขอบคุณ (รับมัดจำแล้ว)
          depositThanksTitle: cfg.messages?.depositThanksTitle || "",
          depositThanksBody: cfg.messages?.depositThanksBody || "",
          depositTerms: (cfg.messages?.depositTerms || []).join("\n"),
          // การ์ดเตรียมตัวก่อนเข้าพัก
          prestayIntro: cfg.messages?.prestayIntro || "",
          prestayPrepIntro: cfg.messages?.prestayPrepIntro || "",
          prestayPrepItems: (cfg.messages?.prestayPrepItems || []).join("\n"),
          prestayCareNote: cfg.messages?.prestayCareNote || "",
          prestayProvidedNote: cfg.messages?.prestayProvidedNote || "",
          prestayLitterNote: cfg.messages?.prestayLitterNote || "",
        });
      })
      .finally(() => setLoaded(true));
  }, []);

  const meta = useMemo(() => {
    const m = CARDS.find((c) => c.key === activeKey)!;
    if (usesLitter({ business: { petKind } })) return m;
    // ร้านหมาล้วนไม่มีทราย — ไม่โชว์ช่อง/ข้อความเตรียมทราย และไม่บอกว่าใช้ {litterNote} ได้
    return {
      ...m,
      fields: m.fields.filter((f) => f.key !== "litter"),
      texts: m.texts
        .filter((t) => t.stateKey !== "prestayLitterNote")
        .map((t) => (t.hint ? { ...t, hint: t.hint.replace(" {litterNote}", "") } : t)),
    };
  }, [activeKey, petKind]);
  const st = cards[activeKey] || {};
  // สีที่ไม่ได้ตั้งเองรายใบ = สีร้าน (ตรงกับตอนส่งการ์ดจริง) — ไม่ใช่น้ำตาล/ชมพูเริ่มต้น
  const shownSt: CardStyleConfig = hasBrand
    ? { ...brandColorsFor(meta.colors.map((r) => r.key), branding), ...st }
    : st;
  // สีร้านขึ้นก่อนในแถบสีให้เลือก
  const swatches = hasBrand
    ? Array.from(new Set([branding.primary, branding.heading, ...SWATCHES]))
    : SWATCHES;

  const patch = (p: Partial<CardStyleConfig>) => {
    setCards((prev) => ({ ...prev, [activeKey]: { ...prev[activeKey], ...p } }));
    setDirty(true);
  };
  const patchText = (key: string, value: string) => {
    setTexts((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };
  /** แก้คำถามฟอร์มประวัติน้อง (เก็บเฉพาะที่ต่างจากค่าเริ่มต้น) */
  const patchGroomField = (
    key: string,
    p: Partial<NonNullable<GroomFormConfig[string]>>
  ) => {
    setGroomForm((prev) => ({ ...prev, [key]: { ...prev[key], ...p } }));
    setDirty(true);
  };
  const patchStayField = (
    key: string,
    p: Partial<NonNullable<GroomFormConfig[string]>>
  ) => {
    setStayForm((prev) => ({ ...prev, [key]: { ...prev[key], ...p } }));
    setDirty(true);
  };
  const patchRegisterField = (key: string, p: Partial<RegisterFieldConfig>) => {
    setRegisterForm((prev) => ({ ...prev, [key]: { ...prev[key as keyof RegisterFormConfig], ...p } }));
    setDirty(true);
  };
  const fieldOn = (f: FieldMeta) => (f.defaultOff ? st.show?.[f.key] === true : st.show?.[f.key] !== false);
  const toggleField = (key: string) => {
    const f = meta.fields.find((x) => x.key === key);
    const cur = f ? fieldOn(f) : st.show?.[key] !== false;
    patch({ show: { ...st.show, [key]: !cur } });
  };
  const resetCard = () => {
    setCards((prev) => {
      const next = { ...prev };
      delete next[activeKey];
      return next;
    });
    setDirty(true);
  };

  const save = async () => {
    setSaving(true);
    // เงื่อนไข/รายการหลายบรรทัด — เก็บเป็น array (บรรทัดละ 1 ข้อ ตัดบรรทัดว่างทิ้ง)
    const lines = (s?: string) =>
      (s || "")
        .split("\n")
        .map((t) => t.trim())
        .filter(Boolean);
    try {
      const res = await fetch("/api/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patch: {
            cards,
            groomForm,
            stayForm,
            // ร้านไม่ได้แตะ = ไม่ส่ง (ไม่เขียนค่าใหม่ลงร้านที่ไม่ได้ตั้ง)
            ...(sameCareTouched ? { sameCare, features: { sameCare: sameCareOn } } : {}),
            registerForm,
            // ช่องที่ยังไม่ตั้งชื่อไม่บันทึก
            customerFields: customerFields
              .map((f) => ({ ...f, label: f.label.trim(), labelEn: f.labelEn?.trim() || undefined, placeholder: f.placeholder?.trim() || undefined }))
              .filter((f) => f.label),
            formPosters,
            // ว่าง = ไม่แตะ (ส่งข้อความว่างให้ลูกค้าไม่ได้)
            ...(texts.followUpMessage?.trim() ? { crm: { followUpMessage: texts.followUpMessage } } : {}),
            billing: {
              summaryBookingTitle: texts.summaryBookingTitle,
              summaryDepositTitle: texts.summaryDepositTitle,
              summaryFullTitle: texts.summaryFullTitle,
              summaryClosing: texts.summaryClosing,
            },
            messages: {
              depositRequestTitle: texts.depositRequestTitle,
              depositRequestBody: texts.depositRequestBody,
              reviewRequest: texts.reviewRequest,
              groomInfoIntro: texts.groomInfoIntro,
              consentTitle: texts.consentTitle,
              consentTerms: lines(texts.consentTerms),
              groomConsentTitle: texts.groomConsentTitle,
              groomConsentTerms: lines(texts.groomConsentTerms),
              massageConsentTerms: lines(texts.massageConsentTerms),
              massageConsentTitle: texts.massageConsentTitle,
              consentTitleEn: texts.consentTitleEn,
              consentTermsEn: lines(texts.consentTermsEn),
              groomConsentTitleEn: texts.groomConsentTitleEn,
              groomConsentTermsEn: lines(texts.groomConsentTermsEn),
              // การ์ดเลือกเวลาเช็คอิน/เช็คเอาท์
              checkinReminder: texts.checkinReminder,
              checkoutReminder: texts.checkoutReminder,
              // การ์ดขอบคุณ (รับมัดจำแล้ว)
              depositThanksTitle: texts.depositThanksTitle,
              depositThanksBody: texts.depositThanksBody,
              depositTerms: lines(texts.depositTerms),
              // การ์ดเตรียมตัวก่อนเข้าพัก
              prestayIntro: texts.prestayIntro,
              prestayPrepIntro: texts.prestayPrepIntro,
              prestayPrepItems: lines(texts.prestayPrepItems),
              prestayCareNote: texts.prestayCareNote,
              prestayProvidedNote: texts.prestayProvidedNote,
              prestayLitterNote: texts.prestayLitterNote,
            },
          },
        }),
      });
      if (res.ok) {
        toast("✅ บันทึกแล้ว — การ์ดที่ส่งหลังจากนี้ใช้ค่าล่าสุดทันที", "success");
        setDirty(false);
      } else {
        toast("บันทึกไม่สำเร็จ — ลองใหม่อีกครั้ง", "error");
      }
    } finally {
      setSaving(false);
    }
  };

  if (!loaded) {
    return <p className="py-10 text-center text-sm text-brown-soft">กำลังโหลด…</p>;
  }

  return (
    <div>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">LINE cards</p>
          <h1 className="text-xl font-extrabold text-petflow-chocolate">ปรับแต่งการ์ด LINE</h1>
          <p className="mt-0.5 text-xs text-brown-soft">สี ข้อความ และส่วนประกอบของการ์ดแต่ละใบ พร้อมพรีวิวสด</p>
        </div>
        <div className="sticky top-2 z-20 flex shrink-0 flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              if (
                !confirm(
                  "ทับสีการ์ดทุกใบ (แถบหัว/ตัวหนังสือ/ไฮไลท์/ปุ่ม) ด้วยสีร้านที่ตั้งไว้ในแท็บ 🏪 ร้าน — สีที่ปรับแยกไว้เฉพาะการ์ดจะหายไป ทำต่อไหม?"
                )
              ) {
                return;
              }
              setCards((prev) => {
                const next = { ...prev };
                for (const c of CARDS) {
                  if (c.colors.length === 0) continue;
                  next[c.key] = { ...next[c.key], ...brandColorsFor(c.colors.map((r) => r.key), branding) };
                }
                return next;
              });
              setDirty(true);
              toast("ปรับสีการ์ดทุกใบตามสีร้านแล้ว — อย่าลืมกดบันทึก", "success");
            }}
            className="flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-petflow-line bg-card px-4 text-xs font-bold text-latte-deep shadow-petflow-sm"
          >
            ใช้สีร้านกับการ์ดทุกใบ
          </button>
          <button
            type="button"
            disabled={saving || !dirty}
            onClick={save}
            className="flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-petflow-chocolate px-4 text-sm font-bold text-card shadow-petflow-sm disabled:bg-card disabled:text-brown-soft"
          >
            <Icon name="check" size={18} strokeWidth={2.2} />
            {saving ? "กำลังบันทึก…" : dirty ? "บันทึก" : "บันทึกแล้ว"}
          </button>
        </div>
      </div>

      {/* การ์ดใบใหม่ที่ร้านออกแบบเอง — หน้าแยก */}
      <Link
        href="/admin/cards/custom"
        className="mb-3 flex min-h-[56px] items-center gap-3 rounded-petflow bg-card px-4 py-3 shadow-petflow-sm active:opacity-90"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-honey/30 text-petflow-chocolate">
          <Icon name="plus" size={18} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-extrabold text-petflow-chocolate">การ์ดที่สร้างเอง</span>
          <span className="block text-[11px] text-brown-soft">สร้างการ์ดใบใหม่ · ตั้งให้ส่งเอง ส่งหลายคน หรือส่งอัตโนมัติก่อน/หลังนัด</span>
        </span>
        <Icon name="chevron" size={16} className="text-brown-faint" />
      </Link>

      {/* เลือกการ์ดจากรายการเดียว แทนปุ่ม 15 ปุ่มเรียงกัน */}
      <label className="mb-4 block rounded-petflow bg-card px-4 py-3 shadow-petflow-sm">
        <span className="block text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">
          Card · {CARDS.findIndex((c) => c.key === activeKey) + 1}/{CARDS.length}
        </span>
        <select
          value={activeKey}
          onChange={(e) => setActiveKey(e.target.value as typeof activeKey)}
          className="mt-1 w-full border-0 bg-transparent p-0 text-base font-extrabold text-petflow-chocolate focus:shadow-none"
        >
          {CARDS.map((c) => (
            <option key={c.key} value={c.key}>
              {c.name}
            </option>
          ))}
        </select>
      </label>

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        {/* ── ตัวแก้ไข ── */}
        <div className="space-y-5 rounded-petflow bg-card p-4 shadow-petflow-sm">
          <div>
            <p className="text-sm font-extrabold text-petflow-chocolate">{meta.name}</p>
            <p className="text-[11px] text-brown-soft">{meta.desc}</p>
          </div>

          {/* ── รูปที่ส่งไปพร้อมการ์ดขอแบบสอบถาม (LINE) — ร้านไม่ตั้ง = ไม่ส่งรูป ── */}
          {activeKey === "intake" &&
            (
              [
                { key: "stay", title: "รูปที่ส่งไปพร้อมการ์ด — นัดเข้าพัก", hint: "ส่งทาง LINE ไปก่อนการ์ด เมื่อการ์ดขอ \"ข้อมูลก่อนเข้าพัก\" (ลูกค้าที่ตอบแล้วไม่ได้ซ้ำ)" },
                { key: "stayBath", title: "รูปที่ส่งไปพร้อมการ์ด — เข้าพัก + อาบน้ำก่อนกลับ", hint: "ใช้แทนรูปนัดเข้าพัก เมื่อนัดเข้าพักนั้นมีอาบน้ำก่อนกลับบ้าน (ไม่ส่งรูปอาบน้ำซ้ำ)" },
                { key: "groom", title: "รูปที่ส่งไปพร้อมการ์ด — นัดอาบน้ำ", hint: "ส่งทาง LINE ไปก่อนการ์ด เมื่อการ์ดขอ \"ประวัติก่อนอาบน้ำ\" (ลูกค้าที่ตอบแล้วไม่ได้ซ้ำ)" },
              ] as { key: IntakeImageKey; title: string; hint: string }[]
            ).map((p) => (
              <IntakeImageEditor
                key={p.key}
                title={p.title}
                hint={`${p.hint} — สูงสุด ${MAX_INTAKE_CARD_IMAGES} รูป ไม่ใส่รูป = ส่งแค่การ์ด`}
                max={MAX_INTAKE_CARD_IMAGES}
                images={st.images?.[p.key] || []}
                onChange={(next) => patch({ images: { ...st.images, [p.key]: next } })}
              />
            ))}

          {/* ── รูปโปสเตอร์หน้าแรกของฟอร์มลูกค้า (ยกจาก Catcha #212) — ไม่ตั้ง = ไม่มีรูป ── */}
          {(() => {
            const posterKey: FormPosterBaseKey | null =
              activeKey === "groomFormFields" ? "groom" : activeKey === "stayFormFields" ? "stay" : activeKey === "registerFormFields" ? "register" : null;
            if (!posterKey) return null;
            const hint =
              posterKey === "register"
                ? "โชว์ด้านบนฟอร์มสมัครสมาชิก เพิ่มได้หลายรูป เลื่อนลำดับได้ — ไม่ใส่รูป = ฟอร์มเหมือนเดิม"
                : "โชว์เป็นหน้าแรกก่อนเริ่มตอบคำถาม ลูกค้ากด \"อ่านแล้ว เริ่มกรอกข้อมูลน้อง\" ถึงเข้าคำถาม — ไม่ใส่รูป = เข้าคำถามเลยเหมือนเดิม";
            const enKey = `${posterKey}En` as const;
            const setList = (key: string, next: string[]) => {
              setFormPosters((prev) => ({ ...prev, [key]: next }));
              setDirty(true);
            };
            return (
              <>
                <IntakeImageEditor
                  title="รูปในฟอร์ม"
                  hint={hint}
                  emptyText="ยังไม่มีรูป — ลูกค้าเข้าหน้าคำถามเลย"
                  images={resolveFormPosters(formPosters, posterKey)}
                  onChange={(next) => setList(posterKey, next)}
                />
                <IntakeImageEditor
                  title="รูปในฟอร์ม — ลูกค้าภาษาอังกฤษ"
                  hint="สำหรับลูกค้าที่เลือก English — ไม่ใส่รูป = ใช้รูปชุดไทยด้านบน"
                  emptyText="ยังไม่มีรูป — ใช้รูปชุดไทย"
                  images={resolveFormPosters(formPosters, enKey)}
                  onChange={(next) => setList(enKey, next)}
                />
              </>
            );
          })()}

          {/* ── ตัวแก้คำถามฟอร์มประวัติน้อง ── */}
          {activeKey === "groomFormFields" && (
            <FormFieldsEditor
              defaults={groomFormDefaults(petKind)}
              value={groomForm}
              onPatch={patchGroomField}
              onReset={() => {
                setGroomForm(resetFormConfig(groomFormDefaults(petKind), groomForm));
                setDirty(true);
              }}
            />
          )}
          {activeKey === "stayFormFields" && (
            <FormFieldsEditor
              defaults={stayFormDefaults(petKind as PetKind | undefined)}
              value={stayForm}
              onPatch={patchStayField}
              onReset={() => {
                setStayForm(resetFormConfig(stayFormDefaults(petKind as PetKind | undefined), stayForm));
                setDirty(true);
              }}
            />
          )}
          {activeKey === "stayFormFields" && (
            <SameCareEditor
              on={sameCareOn}
              onToggle={(v) => {
                setSameCareOn(v);
                setSameCareTouched(true);
                setDirty(true);
              }}
              value={sameCare}
              onChange={(v) => {
                setSameCare(v);
                setSameCareTouched(true);
                setDirty(true);
              }}
              stayFields={resolveStayForm(stayForm, petKind as PetKind | undefined)}
              bathFields={resolveGroomForm(groomForm, petKind).filter(
                (fd) => !(fd.key in BATH_SHARED_WITH_STAY) && !resolveStayForm(stayForm, petKind as PetKind | undefined).some((o) => o.key === fd.key)
              )}
            />
          )}
          {activeKey === "registerFormFields" && (
            <RegisterFormEditor
              value={registerForm}
              onPatch={patchRegisterField}
              onReset={() => {
                setRegisterForm(resetRegisterForm());
                setDirty(true);
              }}
            />
          )}
          {activeKey === "registerFormFields" && (
            <CustomerFieldsEditor
              value={customerFields}
              onChange={(next) => {
                setCustomerFields(next);
                setDirty(true);
              }}
            />
          )}

          {meta.colors.length > 0 && (
            <div>
              <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">Colors · สีของการ์ด</p>
              <div className="space-y-2.5">
                {meta.colors.map((role) => (
                  <div key={role.key} className="flex flex-wrap items-center gap-2">
                    <label className="w-36 shrink-0 text-[11px] font-bold text-brown-soft">{role.label}</label>
                    <input
                      type="color"
                      value={styleValue(shownSt, role)}
                      onChange={(e) => patch({ [role.key]: e.target.value })}
                      className="h-9 w-12 cursor-pointer rounded-lg border border-petflow-line bg-paper"
                    />
                    <span className="font-mono text-[10px] text-brown-faint">{styleValue(shownSt, role)}</span>
                    <div className="flex gap-1">
                      {swatches.map((sw) => (
                        <button
                          key={sw}
                          type="button"
                          title={sw}
                          onClick={() => patch({ [role.key]: sw })}
                          className="h-7 w-7 rounded-full border-2 border-white shadow"
                          style={{ background: sw }}
                        />
                      ))}
                    </div>
                    {st[role.key] && (
                      <button
                        type="button"
                        onClick={() => patch({ [role.key]: undefined })}
                        className="text-[10px] font-bold text-wait underline"
                      >
                        คืนค่าเดิม
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {meta.hasTitleSize && (
            <div>
              <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">Title size · ขนาดหัวข้อ</p>
              <div className="flex flex-wrap gap-1.5">
                {TITLE_SIZES.map((s) => (
                  <button
                    key={s.value}
                    type="button"
                    onClick={() => patch({ titleSize: s.value || undefined })}
                    className={`h-9 rounded-full px-3.5 text-xs font-bold ${
                      (st.titleSize || "") === s.value
                        ? "bg-petflow-chocolate text-card"
                        : "bg-paper text-brown-soft"
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {meta.fields.length > 0 && (
            <div>
              <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">Parts · ในการ์ดจะมีอะไรบ้าง</p>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {meta.fields.map((f) => (
                  <label
                    key={f.key}
                    className="flex min-h-[44px] items-center gap-2.5 rounded-petflow-sm bg-paper px-3 py-2 text-xs font-bold text-brown"
                  >
                    <input
                      type="checkbox"
                      checked={fieldOn(f)}
                      onChange={() => toggleField(f.key)}
                      className="h-4 w-4 accent-latte-deep"
                    />
                    {f.label}
                  </label>
                ))}
              </div>
            </div>
          )}

          {meta.texts.length > 0 && (
            <div>
              <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">Text · ข้อความในการ์ด</p>
              <div className="space-y-2.5">
                {meta.texts.map((t) => (
                  <label key={t.stateKey} className="block text-[11px] font-bold text-brown-soft">
                    {t.label}
                    {t.multiline ? (
                      <textarea
                        value={texts[t.stateKey] || ""}
                        onChange={(e) => patchText(t.stateKey, e.target.value)}
                        rows={/consentTerms/i.test(t.stateKey) ? 8 : 3}
                        className="mt-1 w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2 text-xs font-normal"
                      />
                    ) : (
                      <input
                        value={texts[t.stateKey] || ""}
                        onChange={(e) => patchText(t.stateKey, e.target.value)}
                        className="mt-1 w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2 text-xs font-normal"
                      />
                    )}
                    {t.hint && <span className="mt-0.5 block text-[9px] font-normal text-brown-faint">{t.hint}</span>}
                  </label>
                ))}
              </div>
            </div>
          )}

          {activeKey === "missYou" && (
            <div>
              <p className="mb-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">
                Buttons · ปุ่มในการ์ด (สูงสุด 3)
                {st.texts?.buttons !== undefined && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = { ...st.texts };
                      delete next.buttons;
                      patch({ texts: Object.keys(next).length ? next : undefined });
                    }}
                    className="font-bold normal-case tracking-normal text-latte-deep underline"
                  >
                    ใช้ปุ่มตั้งต้น
                  </button>
                )}
              </p>
              <BroadcastButtonPicker
                value={missYouActions(st.texts)}
                // เก็บแม้เป็นค่าว่าง — "ไม่มีปุ่ม" ต่างจาก "ยังไม่ได้ตั้ง"
                onChange={(next) => patch({ texts: { ...st.texts, buttons: next.join(",") } })}
              />
            </div>
          )}

          {activeKey === "followUp" && (
            <div className="space-y-3">
              <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">Groups · ข้อความ + ปุ่มของแต่ละกลุ่ม</p>
              {FOLLOW_UP_MESSAGES.map((m) => {
                const setKey = (key: string, v: string | undefined) => {
                  const next = { ...st.texts };
                  if (v === undefined || v === "") delete next[key];
                  else next[key] = v;
                  patch({ texts: Object.keys(next).length ? next : undefined });
                };
                const buttonsKey = followUpKey(m.id, "Buttons");
                const actions = followUpActions(m.id, st.texts);
                return (
                  <details key={m.id} className="group rounded-petflow-sm border border-petflow-line bg-paper/40 [&_summary::-webkit-details-marker]:hidden">
                    <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-2 px-3 py-2">
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-extrabold text-petflow-chocolate">{m.label}</span>
                        <span className="block truncate text-[10px] text-brown-soft">
                          {actions.length ? actions.map(broadcastActionLabel).join(" · ") : "ไม่มีปุ่ม"}
                        </span>
                      </span>
                      <Icon name="chevron" size={14} className="text-brown-faint transition group-open:rotate-90" />
                    </summary>
                    <div className="space-y-2.5 border-t border-petflow-line px-3 py-3">
                      <label className="block text-[11px] font-bold text-brown-soft">
                        หัวข้อ
                        <input
                          value={st.texts?.[followUpKey(m.id, "Title")] || ""}
                          onChange={(e) => setKey(followUpKey(m.id, "Title"), e.target.value)}
                          placeholder={m.title}
                          className="mt-1 w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2 text-xs font-normal"
                        />
                      </label>
                      <label className="block text-[11px] font-bold text-brown-soft">
                        ข้อความ
                        <textarea
                          value={st.texts?.[followUpKey(m.id, "Body")] || ""}
                          onChange={(e) => setKey(followUpKey(m.id, "Body"), e.target.value)}
                          placeholder={m.body}
                          rows={3}
                          className="mt-1 w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2 text-xs font-normal"
                        />
                      </label>
                      <div>
                        <p className="mb-1.5 flex items-center justify-between text-[11px] font-bold text-brown-soft">
                          ปุ่มในการ์ด (สูงสุด 3)
                          {st.texts?.[buttonsKey] !== undefined && (
                            <button
                              type="button"
                              onClick={() => setKey(buttonsKey, undefined)}
                              className="font-bold text-latte-deep underline"
                            >
                              ใช้ปุ่มตั้งต้น
                            </button>
                          )}
                        </p>
                        <BroadcastButtonPicker
                          value={actions}
                          // เก็บแม้เป็นค่าว่าง — "ไม่มีปุ่ม" ต่างจาก "ยังไม่ได้ตั้ง"
                          onChange={(next) => {
                            const t = { ...st.texts, [buttonsKey]: next.join(",") };
                            patch({ texts: t });
                          }}
                        />
                      </div>
                    </div>
                  </details>
                );
              })}
            </div>
          )}

          {!!meta.styleTexts?.length && (
            <div>
              <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">Text · ข้อความในการ์ด</p>
              <div className="space-y-2.5">
                {meta.styleTexts.map((sx) => {
                  const val = st.texts?.[sx.key] || "";
                  const onChange = (v: string) => {
                    const next = { ...st.texts, [sx.key]: v };
                    if (!v) delete next[sx.key];
                    patch({ texts: Object.keys(next).length ? next : undefined });
                  };
                  return (
                    <label key={sx.key} className="block text-[11px] font-bold text-brown-soft">
                      {sx.label}
                      {sx.multiline ? (
                        <textarea
                          value={val}
                          onChange={(e) => onChange(e.target.value)}
                          placeholder={sx.placeholder}
                          rows={3}
                          className="mt-1 w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2 text-xs font-normal"
                        />
                      ) : (
                        <input
                          value={val}
                          onChange={(e) => onChange(e.target.value)}
                          placeholder={sx.placeholder}
                          className="mt-1 w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2 text-xs font-normal"
                        />
                      )}
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {meta.closingLabel && (
            <div>
              <p className="mb-1.5 text-[11px] font-bold text-brown-soft">{meta.closingLabel}</p>
              <textarea
                value={st.closing || ""}
                onChange={(e) => patch({ closing: e.target.value || undefined })}
                placeholder="เว้นว่าง = ใช้ข้อความเดิมของระบบ"
                rows={2}
                className="w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2 text-xs"
              />
            </div>
          )}

          {meta.colors.length > 0 && (
            <button
              type="button"
              onClick={resetCard}
              className="flex h-10 items-center gap-1.5 rounded-full bg-paper px-4 text-[11px] font-bold text-wait"
            >
              <Icon name="back" size={14} />
              รีเซ็ตสี/ส่วนประกอบการ์ดนี้กลับค่าเริ่มต้น
            </button>
          )}
        </div>

        {/* ── พรีวิวสด ── */}
        <div className="lg:sticky lg:top-24 lg:self-start">
          <p className="mb-2 flex items-center justify-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">
            <Icon name="eye" size={14} />
            {FORM_KEYS.includes(activeKey) ? "Preview · ฟอร์มที่ลูกค้าเห็น" : "Preview · ตัวอย่างใน LINE"}
          </p>
          {activeKey === "groomFormFields" ? (
            <FormFieldsPreview title="🩺 ประวัติน้องก่อนอาบน้ำ" fields={resolveGroomForm(groomForm, petKind)} />
          ) : activeKey === "stayFormFields" ? (
            <FormFieldsPreview title="🏠 ข้อมูลน้องก่อนเข้าพัก" fields={resolveStayForm(stayForm, petKind as PetKind | undefined)} />
          ) : activeKey === "registerFormFields" ? (
            <RegisterFormPreview value={registerForm} extra={customerFields} />
          ) : (
            <div className="rounded-2xl bg-[#8cabd8] p-4">
              <Preview meta={meta} st={shownSt} texts={texts} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
