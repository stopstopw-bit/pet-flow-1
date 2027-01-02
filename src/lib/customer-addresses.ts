/**
 * ที่อยู่ / ตำแหน่งบ้านลูกค้า รวมจากทุกที่ที่ระบบเก็บไว้ — โชว์ในหน้าลูกค้าหลังบ้าน
 * 1) ที่อยู่ในข้อมูลลูกค้า (customers.address / address_map_url — ร้านหรือลูกค้ากรอก)
 * 2) จุดรับ-ส่งของแต่ละนัด (bookings.transport.mapUrl / address — ลูกค้ากรอกก่อนวันนัด)
 * อ่านอย่างเดียว ไม่เขียนอะไรลงฐานข้อมูล
 */

export type AddressSource = "customer" | "transport" | "billing";

export type CustomerAddress = {
  source: AddressSource;
  /** ป้ายบอกที่มา เช่น "ที่อยู่ลูกค้า" / "จุดรับ-ส่ง · นัด 12 ม.ค. 70" */
  label: string;
  address?: string;
  mapUrl?: string;
  /** วันที่ของนัด (YYYY-MM-DD) — เฉพาะจุดรับ-ส่ง */
  date?: string;
};

/** ลิงก์ Google Maps ค้นจากข้อความที่อยู่ — ใช้เมื่อไม่มีลิงก์แผนที่ */
export function mapsSearchUrl(address: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address.trim())}`;
}

/** ลิงก์ที่ปุ่ม "เปิดแผนที่" ใช้ — มีลิงก์จริงใช้ลิงก์จริง ไม่มีค้นจากที่อยู่ */
export function addressMapHref(a: Pick<CustomerAddress, "address" | "mapUrl">): string | undefined {
  if (a.mapUrl) return a.mapUrl;
  if (a.address?.trim()) return mapsSearchUrl(a.address);
  return undefined;
}

/** ข้อความที่ปุ่ม "ก๊อป" คัดลอก — ที่อยู่ + ลิงก์แผนที่ (บรรทัดละอย่าง) */
export function addressCopyText(a: Pick<CustomerAddress, "address" | "mapUrl">): string {
  return [a.address?.trim(), a.mapUrl].filter(Boolean).join("\n");
}

const key = (a: { address?: string; mapUrl?: string }) =>
  `${(a.address || "").replace(/\s+/g, "").toLowerCase()}|${(a.mapUrl || "").trim()}`;

/** รวมรายการ ตัดที่ซ้ำกัน (ที่อยู่ + ลิงก์เหมือนกัน) — อันแรกที่เจอชนะ */
export function mergeAddresses(list: CustomerAddress[], maxTransport = 5): CustomerAddress[] {
  const seen = new Set<string>();
  const out: CustomerAddress[] = [];
  let transportCount = 0;
  for (const a of list) {
    const address = a.address?.trim() || undefined;
    const mapUrl = a.mapUrl?.trim() || undefined;
    if (!address && !mapUrl) continue;
    const k = key({ address, mapUrl });
    if (seen.has(k)) continue;
    // ลิงก์เดียวกับที่มีแล้ว แต่ไม่มีที่อยู่เพิ่ม = ซ้ำ
    if (!address && mapUrl && out.some((o) => o.mapUrl === mapUrl)) continue;
    if (a.source === "transport") {
      if (transportCount >= maxTransport) continue;
      transportCount++;
    }
    seen.add(k);
    out.push({ ...a, address, mapUrl });
  }
  return out;
}
