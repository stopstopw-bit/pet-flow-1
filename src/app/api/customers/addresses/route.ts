import { NextRequest, NextResponse } from "next/server";
import { mergeAddresses, type CustomerAddress } from "@/lib/customer-addresses";

/** ที่อยู่/แผนที่ของลูกค้า 1 คน รวมจากข้อมูลลูกค้า + จุดรับ-ส่งของนัด — หลังบ้านเท่านั้น (middleware) */
export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  const [{ getCustomer }, { listBookings, listBookingsByCustomerName }, { bookingMatchesCustomer }] =
    await Promise.all([
      import("@/lib/customers-store"),
      import("@/lib/bookings-store"),
      import("@/lib/booking-customer-match"),
    ]);
  const customer = await getCustomer(id);
  if (!customer) return NextResponse.json({ error: "not found" }, { status: 404 });

  const [byLine, byName] = await Promise.all([
    customer.lineUserId ? listBookings(customer.lineUserId).catch(() => []) : Promise.resolve([]),
    listBookingsByCustomerName(customer.name).catch(() => []),
  ]);

  const seenIds = new Set<string>();
  const bookings = [...byLine, ...byName].filter((b) => {
    if (seenIds.has(b.id)) return false;
    seenIds.add(b.id);
    return bookingMatchesCustomer(b, customer) && (b.transport?.mapUrl || b.transport?.address);
  });
  const dateOf = (b: (typeof bookings)[number]) => b.checkin || b.date || "";
  bookings.sort((a, b) => dateOf(b).localeCompare(dateOf(a)));

  const list: CustomerAddress[] = [];
  if (customer.address || customer.addressMapUrl) {
    const address = [customer.address, customer.postalCode && !customer.address?.includes(customer.postalCode) ? customer.postalCode : ""]
      .filter(Boolean)
      .join(" ");
    list.push({ source: "customer", label: "ที่อยู่ลูกค้า", address, mapUrl: customer.addressMapUrl });
  }
  for (const b of bookings) {
    list.push({
      source: "transport",
      label: "จุดรับ-ส่ง",
      address: b.transport?.address,
      mapUrl: b.transport?.mapUrl,
      date: dateOf(b) || undefined,
    });
  }
  return NextResponse.json({ addresses: mergeAddresses(list) });
}
