import { NextRequest, NextResponse } from "next/server";
import { branchById, configForBranch, isMultiBranch, knownBranchId, mainBranchId, roomBranchId } from "@/lib/branches";
import { featureOff } from "@/lib/features-server";
import { withResolvedTenant } from "@/lib/tenant-context";
import { withServerTiming } from "@/lib/server-timing";
import { addBooking, listBookings, type StoredBooking } from "@/lib/bookings-store";
import { copyCustomerDocsToBookings, findCustomerByLine, updateCustomer } from "@/lib/customers-store";
import { assignGroomSlots, getGroomAvailability, getRoomAvailability } from "@/lib/availability";
import { sendTelegramLater, formatBookingTelegram } from "@/lib/telegram";
import {
  allServicePrograms,
  groomProgram,
  isMassageBooking,
  isMassageProgram,
  lookupGroomPrograms,
} from "@/lib/grooming-prices";
import { requireCustomerSession, noCustomerSessionResponse } from "@/lib/customer-session";
import { getSiteConfig } from "@/lib/config-store";
import { depositAmountFor, type DepositStatus } from "@/lib/booking-deposit";
import { saveDepositSlip, depositTelegramLine } from "@/lib/booking-deposit-server";
import { homeMassageAllowed, homeServiceLabel, homeServiceOn, resolveHomeZone } from "@/lib/home-service";
import { cleanMapUrl, type BookingTransport } from "@/lib/transport";

export const dynamic = "force-dynamic";

/**
 * ลูกค้าจองคิว/ห้องพักเอง — ไม่ต้องคุยกับพนักงาน
 * สร้างเป็นสถานะ "pending" เสมอ (addBooking ตั้งให้อยู่แล้ว) — พนักงานกดยืนยันอีกทีในหลังบ้าน
 * เช็คความว่างซ้ำที่นี่ก่อนบันทึกจริง กันเคสสองคนจองพร้อมกันแล้วเห็นเลขว่างเก่า
 */
export async function POST(req: NextRequest) {
  const startedAt = performance.now();
  return withServerTiming(await withResolvedTenant(req, () => handlePost(req)), startedAt, "bookings/self");
}

async function handlePost(req: NextRequest) {
  const session = await requireCustomerSession(req);
  if (!session) {
    return noCustomerSessionResponse();
  }
  const lineUserId = session.lineUserId;
  // ร้านปิด "ลูกค้าจองคิวเอง" หรือปิดบริการนั้นไว้ในตั้งค่า
  const blocked = await featureOff("selfBooking");
  if (blocked) return blocked;
  const body = await req.json().catch(() => ({}));
  // จองได้หลายตัวพร้อมกัน (อาบน้ำ) — catNames มาก่อน ถ้าไม่มีใช้ catName เดี่ยวเดิม (เข้ากันได้กับของเก่า)
  const catNames: string[] = Array.isArray(body.catNames)
    ? [
        ...new Set(
          (body.catNames as unknown[]).map((n) => String(n || "").trim()).filter(Boolean)
        ),
      ]
    : [String(body.catName || "").trim()].filter(Boolean);
  // นวด = นัดแบบ groom ที่เลือกโปรแกรมนวด (คิวแยกจากอาบน้ำ) — เก็บในตารางเป็น service "groom"
  const massage = body.service === "massage";
  const service =
    body.service === "room" ? "room" : body.service === "groom" || massage ? "groom" : null;

  if (!catNames.length || !service) {
    return NextResponse.json({ error: "missing fields" }, { status: 400 });
  }
  // อ่านที่ไม่ขึ้นต่อกันพร้อมกันรอบเดียว (เดิมรอทีละอย่าง) — ตั้งค่าร้านอ่านครั้งเดียวต่อ request อยู่แล้ว
  const [serviceOff, customer, siteCfg, allMine] = await Promise.all([
    featureOff(service === "room" ? "hotel" : massage ? "massage" : "grooming"),
    findCustomerByLine(lineUserId),
    getSiteConfig(),
    listBookings(lineUserId),
  ]);
  if (serviceOff) return serviceOff;

  if (!customer) return NextResponse.json({ error: "customer_not_found" }, { status: 404 });
  if (!catNames.every((n) => customer.cats.some((c) => c.name === n))) {
    return NextResponse.json({ error: "cat_not_found" }, { status: 404 });
  }

  // มัดจำ — ยอดคิดจากตั้งค่าร้านฝั่งเซิร์ฟเวอร์เสมอ (ไม่เชื่อยอดที่ client ส่งมา)
  // แนบสลิปมา = รอตรวจ, ไม่แนบ ("โอนทีหลัง") = ยังไม่โอน — การจองไม่ถูกบล็อกทั้งสองแบบ
  const depositAmount = depositAmountFor(siteCfg.bookingDeposit, service);
  const slipRaw = typeof body.depositSlip === "string" ? body.depositSlip : "";
  const depositInfo = async (): Promise<{
    depositAmount?: number;
    depositSlipUrl?: string;
    depositStatus?: DepositStatus;
  }> => {
    if (!depositAmount) return {};
    const url = slipRaw ? await saveDepositSlip(slipRaw) : undefined;
    return {
      depositAmount,
      depositSlipUrl: url,
      depositStatus: url ? "pending_review" : "none",
    };
  };

  // วันนี้ตามเวลาไทย — server รันเป็น UTC ใช้ตรงๆ จะคลาดวันช่วงหลังเที่ยงคืนไทย
  const todayBkk = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  // นัดเดิมของลูกค้าคนนี้ — ใช้กันจองซ้ำ (กดหลายรอบ/ลืมว่าจองแล้ว = กินคิวว่างฟรี)
  const myBookings = allMine.filter((x) => x.status !== "cancelled");

  if (service === "groom") {
    const date = String(body.date || "").trim();
    const time = String(body.time || "").trim();
    if (!date || !time) {
      return NextResponse.json({ error: "date and time required" }, { status: 400 });
    }
    if (date < todayBkk) {
      return NextResponse.json({ error: "past_date" }, { status: 400 });
    }
    // อาบน้ำกับนวดวันเดียวกันได้ — ซ้ำ = บริการเดียวกัน วันเดียวกัน ตัวเดียวกัน
    const cfgPrograms = lookupGroomPrograms(siteCfg);
    if (
      myBookings.some(
        (x) =>
          x.service === "groom" &&
          catNames.includes(x.catName) &&
          x.date === date &&
          isMassageBooking(x, cfgPrograms) === massage
      )
    ) {
      return NextResponse.json({ error: "duplicate_booking" }, { status: 409 });
    }
    // ร้านหลายสาขา: ลูกค้าเลือกสาขาตอนจอง (ไม่ส่งมา/ไม่ใช่สาขาของร้าน = สาขาแรก)
    const branchId = isMultiBranch(siteCfg)
      ? knownBranchId(siteCfg, String(body.branchId || "")) || mainBranchId(siteCfg)
      : undefined;
    const branchName = branchById(siteCfg, branchId)?.name;
    // บริการนอกสถานที่ — ช่างไปที่บ้านลูกค้า: ต้องเปิดฟีเจอร์ มีที่อยู่ และเลือกโซน (ถ้าร้านแยกโซน)
    // ค่าเดินทางคิดจากตั้งค่าของสาขาฝั่งเซิร์ฟเวอร์เสมอ ไม่เชื่อยอดที่ client ส่งมา
    let homeTransport: BookingTransport | undefined;
    if (body.home && typeof body.home === "object") {
      const homeCfg = configForBranch(siteCfg, branchId);
      if (!homeServiceOn(siteCfg) || (massage && !homeMassageAllowed(homeCfg))) {
        return NextResponse.json({ error: "feature_disabled", feature: "homeService" }, { status: 403 });
      }
      const h = body.home as Record<string, unknown>;
      const address = String(h.address || "").trim().slice(0, 300);
      const rawUrl = String(h.mapUrl || "").trim();
      const mapUrl = cleanMapUrl(rawUrl);
      if (rawUrl && !mapUrl) return NextResponse.json({ error: "bad_url" }, { status: 400 });
      if (!address && !mapUrl) return NextResponse.json({ error: "address_required" }, { status: 400 });
      const zone = resolveHomeZone(homeCfg, String(h.zoneId || ""));
      if (!zone) return NextResponse.json({ error: "zone_required" }, { status: 400 });
      homeTransport = {
        atHome: true,
        address: address || undefined,
        mapUrl,
        homeZoneId: zone.zoneId,
        homeZone: zone.zone,
        homeFee: zone.fee,
      };
    }
    const atHome = !!homeTransport;
    const { closed, slots, mode } = await getGroomAvailability(date, catNames.length, massage, branchId, atHome);
    if (closed) {
      return NextResponse.json({ error: "shop_closed" }, { status: 409 });
    }
    // โหมดคิดเวลา: ทั้งบ้านเริ่มพร้อมกันเวลาที่เลือก (เช็คแล้วว่าช่วงเวลาทั้งช่วงยังว่าง)
    // โหมดเดิม: ตัวแรกลงเวลาที่เลือก ถ้าเต็ม ตัวถัดไปไหลไปสล็อตถัดไปที่ว่างอัตโนมัติ
    const assignedTimes =
      mode === "together"
        ? (slots.find((s) => s.time === time)?.remaining ?? 0) > 0
          ? catNames.map(() => time)
          : null
        : assignGroomSlots(slots, time, catNames.length);
    if (!assignedTimes) {
      return NextResponse.json({ error: "slot_full" }, { status: 409 });
    }
    // โปรแกรมรายตัว (จองหลายตัว อาบคนละโปรแกรมได้) — รับเฉพาะ id ที่ร้านมีจริง
    // ไม่ส่งรายตัวมา (แอปเวอร์ชันเก่า) = ทุกตัวใช้โปรแกรมเดียวกันแบบเดิม
    // นวดต้องเป็นโปรแกรมนวด อาบน้ำต้องไม่ใช่โปรแกรมนวด (กันนัดไปลงผิดคิว)
    // โปรแกรมที่จองได้ = ของสาขาที่เลือก (สาขาตั้งราคา/โปรแกรมเองได้)
    const programs = allServicePrograms(configForBranch(siteCfg, branchId).groomPricePrograms);
    const validProgram = (v: unknown) => {
      const pid = String(v || "").trim();
      const p = pid ? groomProgram(pid, programs) : undefined;
      return p && isMassageProgram(p) === massage ? pid : undefined;
    };
    const fallbackMassage = massage ? programs.find(isMassageProgram)?.id : undefined;
    const programId = validProgram(body.groomProgram) || fallbackMassage;
    const perPet: Record<string, unknown> =
      body.petPrograms && typeof body.petPrograms === "object" ? body.petPrograms : {};
    const programOf = (name: string) =>
      (name in perPet ? validProgram(perPet[name]) : programId) || fallbackMassage;
    const deposit = await depositInfo();
    // ทุกตัวบันทึกพร้อมกัน (id สุ่มไม่ชนกัน) — เดิมรอทีละตัว ตัวละ 2-3 รอบ DB
    const bookings: StoredBooking[] = await Promise.all(
      catNames.map((catName, i) =>
        addBooking({
          customerName: customer.name,
          catName,
          service: "groom",
          date,
          time: assignedTimes[i],
          lineUserId,
          selfBooked: true,
          branchId,
          groomProgram: programOf(catNames[i]),
          transport: homeTransport,
          // ทั้งบ้านที่จองพร้อมกันได้ยอด/สลิป/สถานะเดียวกันทุกแถว (ยอดของทั้งกลุ่ม ไม่ใช่ต่อตัว)
          ...deposit,
        })
      )
    );
    await copyCustomerDocsToBookings(customer.id).catch(() => 0);
    // ครั้งแรกที่ให้ที่อยู่สำหรับบริการที่บ้าน — จำไว้ในโปรไฟล์ ครั้งหน้าเติมให้เอง (ไม่เขียนทับของเดิม)
    if (homeTransport && !customer.address && !customer.addressMapUrl) {
      await updateCustomer(customer.id, {
        ...(homeTransport.address ? { address: homeTransport.address } : {}),
        ...(homeTransport.mapUrl ? { addressMapUrl: homeTransport.mapUrl } : {}),
      }).catch(() => undefined);
    }
    const programName = (pid?: string) => (pid ? groomProgram(pid, programs)?.name || pid : "");
    const scheduleText = catNames
      .map((name, i) => {
        const prog = programName(programOf(name));
        return `${name} ${assignedTimes[i]}${prog ? ` (${prog})` : ""}`;
      })
      .join(", ");
    sendTelegramLater(
      formatBookingTelegram(massage ? "💆 ลูกค้าจองคิวนวดเอง (รอยืนยัน)" : "🐾 ลูกค้าจองคิวอาบน้ำเอง (รอยืนยัน)", {
        ลูกค้า: customer.name,
        น้อง: scheduleText,
        วันที่: date,
        ...(branchName ? { สาขา: branchName } : {}),
        ...(homeTransport
          ? {
              [`🏠 ${homeServiceLabel(siteCfg)}`]: [
                homeTransport.homeZone,
                homeTransport.homeFee ? `ค่าเดินทาง ฿${homeTransport.homeFee.toLocaleString("th-TH")}` : "",
              ]
                .filter(Boolean)
                .join(" · ") || "ที่บ้านลูกค้า",
              ที่อยู่: (homeTransport.address || "-").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"),
              ...(homeTransport.mapUrl ? { แผนที่: homeTransport.mapUrl } : {}),
            }
          : {}),
        ...depositTelegramLine(deposit),
      }),
      { branchId }
    );
    return NextResponse.json({ ok: true, booking: bookings[0], bookings });
  }

  // service === "room"
  const checkin = String(body.checkin || "").trim();
  const checkout = String(body.checkout || "").trim();
  const room = String(body.room || "").trim();
  if (!checkin || !checkout || !room) {
    return NextResponse.json({ error: "checkin, checkout, room required" }, { status: 400 });
  }
  if (checkout <= checkin) {
    return NextResponse.json({ error: "invalid_range" }, { status: 400 });
  }
  if (checkin < todayBkk) {
    return NextResponse.json({ error: "past_date" }, { status: 400 });
  }
  // แมวตัวไหนก็ได้ในที่เลือกมีการเข้าพักช่วงทับซ้อนอยู่แล้ว = จองซ้ำ
  if (
    myBookings.some(
      (x) =>
        x.service === "room" &&
        catNames.includes(x.catName) &&
        x.checkin &&
        x.checkout &&
        x.checkin < checkout &&
        x.checkout > checkin
    )
  ) {
    return NextResponse.json({ error: "duplicate_booking" }, { status: 409 });
  }
  const avail = await getRoomAvailability(room, checkin, checkout);
  if (!avail) return NextResponse.json({ error: "not_self_bookable" }, { status: 400 });
  if (avail.closed) {
    return NextResponse.json({ error: "shop_closed" }, { status: 409 });
  }
  // บ้านเดียวกันอยู่ห้องเดียวกัน — เกินจุห้องต้องใช้ห้องเพิ่ม
  const roomCfg = siteCfg.rooms.find((r) => r.id === room);
  const roomsNeeded = Math.ceil(catNames.length / Math.max(1, roomCfg?.maxCats || 1));
  if (avail.remaining < roomsNeeded) {
    return NextResponse.json({ error: "room_full" }, { status: 409 });
  }
  const deposit = await depositInfo();
  const bookings: StoredBooking[] = await Promise.all(
    catNames.map((name) =>
      addBooking({
        customerName: customer.name,
        catName: name,
        service: "room",
        date: checkin,
        checkin,
        checkout,
        room,
        lineUserId,
        selfBooked: true,
        ...deposit,
      })
    )
  );
  // สมุดวัคซีน / ข้อตกลงที่ส่งไว้ก่อนจอง → นับให้นัดใหม่ด้วย
  await copyCustomerDocsToBookings(customer.id).catch(() => 0);
  sendTelegramLater(
    formatBookingTelegram("🏠 ลูกค้าจองห้องพักเอง (รอยืนยัน)", {
      ลูกค้า: customer.name,
      น้อง: catNames.join(", "),
      เข้าพัก: `${checkin} → ${checkout}`,
      ห้อง: roomsNeeded > 1 ? `${roomCfg?.name || room} × ${roomsNeeded}` : roomCfg?.name || room,
      ...(roomBranchId(siteCfg, room) ? { สาขา: branchById(siteCfg, roomBranchId(siteCfg, room))?.name || "" } : {}),
      ...depositTelegramLine(deposit),
    }),
    { booking: { service: "room", room } }
  );
  return NextResponse.json({ ok: true, booking: bookings[0], bookings });
}
