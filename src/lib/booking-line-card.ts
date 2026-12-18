import { getSiteConfig } from "./config-store";
import { bookingBranchId, branchById, isMultiBranch } from "./branches";
import { bookingConfirmUrl as buildConfirmUrl, bookingTransportUrl, shopAppBase } from "./line-config";
import { hasTransport, isAtHome, type BookingTransport } from "./transport";
import { getLineCredentials } from "./line-config";
import { buildAppointmentConfirmFlex, buildLocationFlex } from "./line";
import { groomProgramName, isMassageBooking, lookupGroomPrograms } from "./grooming-prices";
import { BOOKED_CARD_DEFAULTS } from "./line-card-defaults";
import { roomText } from "./booking-reminders";
import type { RoomSegment } from "./room-segments";
import type { CardStyleConfig } from "./config-types";

export async function bookingConfirmUrl(bookingId: string) {
  const creds = await getLineCredentials();
  return buildConfirmUrl(bookingId, creds?.liffId, await shopAppBase());
}

/**
 * การ์ดยืนยันคิวยืมสี/ป้าย/ส่วนที่ซ่อนจากการ์ดกำหนดการนัด (ร้านไม่ต้องตั้งซ้ำ)
 * ยกเว้นหัวการ์ด บรรทัดเปิด และข้อความแจ้งเตือน ที่เป็นของการ์ดยืนยันคิวเอง · ตั้งในการ์ดยืนยันคิว = ทับ
 */
function bookedStyle(
  confirm: CardStyleConfig | undefined,
  booked: CardStyleConfig | undefined
): CardStyleConfig {
  const { header: _h, subtitle: _i, altText: _a, ...sharedTexts } = confirm?.texts || {};
  void _h;
  void _i;
  void _a;
  return {
    ...(confirm || {}),
    ...(booked || {}),
    show: { ...(confirm?.show || {}), ...(booked?.show || {}) },
    texts: { ...sharedTexts, ...(booked?.texts || {}) },
  };
}

export async function buildBookingConfirmFlex(
  booking: {
    id: string;
    catName: string;
    customerName: string;
    service: string;
    date?: string;
    time?: string;
    checkin?: string;
    checkout?: string;
    room?: string;
    roomSegments?: RoomSegment[];
    notes?: string;
    /** id ใน GROOM_PROGRAMS (เช่น "bath-dry") — โชว์ชื่อโปรแกรมในการ์ดยืนยันนัด */
    groomProgram?: string;
    transport?: BookingTransport;
    /** ปุ่มเลือกเวลาส่งน้องในการ์ดนี้ (แทนการ์ดเลือกเวลาเช็คอินแยกอีกใบ) */
    timeUrl?: string;
    branchId?: string;
    /** อาบน้ำก่อนกลับบ้านของการเข้าพักนี้ */
    bathText?: string;
  },
  /** น้องทุกตัวในบ้านที่จองมาด้วยกัน (นัดละตัว) — อาบคนละโปรแกรม/คนละเวลา จะแยกบอกรายตัวในการ์ด */
  pets?: { catName: string; groomProgram?: string; time?: string }[],
  /** "booked" = การ์ดยืนยันคิว (หลังร้านลงนัด) ใช้ข้อความของ cards.bookingBooked */
  kind: "reminder" | "booked" = "reminder"
) {
  const config = await getSiteConfig();
  // ร้านหลายสาขา: การ์ดบอกชื่อ ที่อยู่ และแผนที่ของสาขาที่นัดไว้ (สาขาไม่ได้กรอก = ใช้ของร้าน)
  const branch = isMultiBranch(config) ? branchById(config, bookingBranchId(config, booking)) : undefined;
  const location = [branch?.name, branch?.address || config.business.location.th].filter(Boolean).join(" · ");
  const mapsUrl = branch?.mapsUrl || config.business.maps;

  const { groomProgram: groomProgramId, branchId: _branchId, ...rest } = booking;
  void _branchId;
  const programs = lookupGroomPrograms(config);
  const nameOf = (id?: string) => groomProgramName(id, programs) || undefined;

  // หลายตัวแต่โปรแกรม/เวลาไม่เหมือนกัน → บรรทัดรายตัว แทนชื่อโปรแกรมเดียวท้ายหัวการ์ด
  const group = booking.service === "groom" && pets && pets.length > 1 ? pets : [];
  const mixedProgram = new Set(group.map((x) => x.groomProgram || "")).size > 1;
  const mixedTime = new Set(group.map((x) => x.time || "")).size > 1;
  const petLines =
    mixedProgram || mixedTime
      ? group.map((x) => ({
          catName: x.catName,
          time: mixedTime ? x.time : undefined,
          program: nameOf(x.groomProgram) || (mixedProgram ? "ยังไม่ระบุโปรแกรม" : undefined),
        }))
      : undefined;
  const program = mixedProgram ? undefined : nameOf(group[0]?.groomProgram ?? groomProgramId);

  // ทั้งบ้านอาบคนละรอบ → หัวการ์ดบอกช่วงเวลารวม (เวลารายตัวอยู่บรรทัด "แต่ละตัว") ไม่ใช่เวลาของตัวแรกตัวเดียว
  const times = group.map((x) => x.time || "").filter(Boolean).sort();
  const time = mixedTime && times.length > 1 ? `${times[0]} – ${times[times.length - 1]}` : rest.time;

  const creds = await getLineCredentials();
  return buildAppointmentConfirmFlex({
    ...rest,
    time,
    room: roomText(rest, config) || undefined,
    program,
    petLines,
    massage: isMassageBooking({ service: booking.service, groomProgram: group[0]?.groomProgram ?? groomProgramId }, programs),
    confirmUrl: await bookingConfirmUrl(booking.id),
    transportUrl: hasTransport(booking.transport)
      ? bookingTransportUrl(booking.id, creds?.liffId, await shopAppBase(), isAtHome(booking.transport))
      : undefined,
    // บริการที่บ้าน: สถานที่ = บ้านลูกค้า (ช่างไปหา) ไม่ใช่ที่ร้าน
    mapsUrl: isAtHome(booking.transport) ? undefined : mapsUrl,
    location: isAtHome(booking.transport)
      ? "ที่บ้านของคุณ (ช่างเดินทางไปให้บริการ)"
      : [config.business.name, location].filter(Boolean).join(" · "),
    businessName: config.business.name,
  },
    kind === "booked"
      ? bookedStyle(config.cards?.bookingConfirm, config.cards?.bookingBooked)
      : config.cards?.bookingConfirm,
    kind === "booked" ? BOOKED_CARD_DEFAULTS : undefined
  );
}

/**
 * การ์ดแผนที่ร้าน (หรือสาขาของนัดนี้) — null = ร้านยังไม่ได้ใส่ลิงก์ Google Maps (ตั้งค่า › ร้าน)
 */
export async function buildShopLocationFlex(booking?: { branchId?: string; room?: string; service?: string }) {
  const config = await getSiteConfig();
  const branch =
    booking && isMultiBranch(config) ? branchById(config, bookingBranchId(config, booking)) : undefined;
  const mapsUrl = branch?.mapsUrl || config.business.maps;
  if (!mapsUrl) return null;
  return buildLocationFlex(
    {
      businessName: [config.business.name, branch?.name].filter(Boolean).join(" · "),
      address: branch?.address || config.business.location?.th || undefined,
      mapsUrl,
      phone: config.business.phones?.[0] || undefined,
    },
    config.cards?.bookingConfirm
  );
}
