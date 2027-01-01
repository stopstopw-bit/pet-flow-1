import { listBookings } from "./bookings-store";
import { groupBookings, groupCatNames } from "./booking-group";
import { getSiteConfig } from "./config-store";
import { loadBelongings } from "./belongings";
import { belongingsFor, belongingsSummary, hasBelongings, resolveBelongings } from "./belongings-shared";
import { sendTelegram, sendTelegramPhotos } from "./telegram";

function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * สรุปเช้า: บ้านที่น้องกลับวันนี้และมีของฝาก → รูป + รายการ (1 ข้อความ/บ้าน)
 * + บ้านที่น้องกลับไปแล้ว (ย้อนหลัง 14 วัน) แต่ยังไม่กด "คืนครบแล้ว"
 * ร้านเปิดที่ ตั้งค่า › อัตโนมัติ › ของฝากลูกค้า
 */
export async function sendBelongingsReminders(today: string) {
  const config = await getSiteConfig();
  if (config.automation?.belongings !== true) return 0;
  const opts = resolveBelongings(config.belongings);
  if (!opts.morningReminder) return 0;
  const entries = (await loadBelongings()).filter((e) => hasBelongings(e) && !e.returnedAt);
  if (!entries.length) return 0;

  const live = (await listBookings()).filter((b) => b.status !== "cancelled" && b.status !== "no_show");
  const endOf = (b: (typeof live)[number]) => (b.service === "room" ? b.checkout || b.checkin || b.date : b.date) || "";
  let sent = 0;

  // น้องกลับวันนี้
  const dueGroups = groupBookings(
    live.filter((b) => endOf(b) === today && (b.service === "room" || opts.groom))
  );
  for (const g of dueGroups) {
    const e = belongingsFor(entries, g.map((b) => b.id));
    if (!e) continue;
    const caption = [
      `🎒 วันนี้ต้องคืนของฝาก · ${g[0].customerName} (${groupCatNames(g)})`,
      g.find((b) => b.pickupTime)?.pickupTime ? `มารับ ${g.find((b) => b.pickupTime)!.pickupTime} น.` : "",
      belongingsSummary(e),
      "คืนครบแล้วกด \"คืนครบแล้ว\" บนการ์ดนัด",
    ]
      .filter(Boolean)
      .join("\n")
      .slice(0, 1000);
    const opts2 = { booking: g[0] };
    const r = e.photos.length
      ? await sendTelegramPhotos(e.photos, caption, opts2)
      : await sendTelegram(esc(caption), opts2);
    if (r.ok) sent++;
    await new Promise((res) => setTimeout(res, 1100));
  }

  // กลับไปแล้วแต่ยังไม่กดคืน
  const past = new Date(`${today}T00:00:00Z`);
  past.setUTCDate(past.getUTCDate() - 14);
  const since = past.toISOString().slice(0, 10);
  // วันกลับดูจากนัดจริง (ต่อคืน/เลื่อนนัดแล้วก็ยังตรง) — นัดถูกยกเลิกหมด = ไม่เตือน
  const endById = new Map(live.map((b) => [b.id, endOf(b)]));
  const overdue = entries.filter((e) => {
    const ends = e.ids.map((id) => endById.get(id)).filter((x): x is string => !!x);
    if (!ends.length) return false;
    const end = ends.sort()[ends.length - 1];
    e.to = end;
    return end < today && end >= since;
  });
  if (overdue.length) {
    const lines = [
      "⚠️ <b>น้องกลับบ้านแล้ว แต่ยังไม่กด \"คืนของครบ\"</b>",
      ...overdue.map((e) => `• ${esc(e.customerName)}${e.catNames ? ` (${esc(e.catNames)})` : ""} · กลับ ${e.to || e.from} · ${esc(belongingsSummary(e))}`),
      "ถ้าคืนแล้ว กดบนการ์ดนัด · ถ้ายังอยู่ร้าน ทักลูกค้านะคะ",
    ];
    const r = await sendTelegram(lines.join("\n"));
    if (r.ok) sent++;
  }
  return sent;
}
