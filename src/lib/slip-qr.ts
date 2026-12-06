import jsQR from "jsqr";
import sharp from "sharp";

/**
 * อ่าน QR ในรูปเองก่อน (ฟรี ไม่ต้องส่ง EasySlip) — สลิปโอนเงินไทยทุกธนาคารมี QR ตรวจสลิปมุมล่าง
 * รูปน้อง/รูปทั่วไปไม่มี QR → ไม่ต้องเสียโควต้า EasySlip
 * - QR พร้อมเพย์/QR จ่ายเงิน (ขึ้นต้น 000201) และลิงก์เว็บ ไม่ใช่สลิป
 * - อ่านไม่ได้ (รูปเสีย/ไฟล์แปลก) → "unknown" ให้ผู้เรียกตัดสินเอง
 */
export async function slipQrCheck(image: ArrayBuffer | Uint8Array): Promise<"slip" | "no_slip" | "unknown"> {
  const input = Buffer.from(image instanceof Uint8Array ? image : new Uint8Array(image));
  let found: string[] = [];
  try {
    // ลองหลายขนาด: สลิปส่วนใหญ่อ่านได้ที่ 1000px · รูปใหญ่ที่ QR เล็กลองที่ 1800px
    for (const width of [1000, 1800]) {
      const { data, info } = await sharp(input, { failOn: "none" })
        .rotate()
        .resize({ width, withoutEnlargement: true })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const qr = jsQR(new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), info.width, info.height);
      if (qr?.data) {
        found = [qr.data];
        break;
      }
      // รูปเล็กอยู่แล้ว ลองขนาดใหญ่ขึ้นก็ได้ภาพเดิม
      if (info.width < width) break;
    }
  } catch {
    return "unknown";
  }
  if (!found.length) return "no_slip";
  return found.some(isSlipQr) ? "slip" : "no_slip";
}

/** QR สลิปธนาคารไทย (mini QR) — ไม่ใช่ QR จ่ายเงินพร้อมเพย์ และไม่ใช่ลิงก์ */
export function isSlipQr(text: string) {
  const t = text.trim();
  if (!t) return false;
  if (t.startsWith("000201")) return false;
  if (/^(https?:|www\.|line:|tel:|mailto:)/i.test(t)) return false;
  return /^00\d{2}0006/.test(t) || /5102TH/.test(t) || /^[0-9A-Za-z]{20,}$/.test(t);
}
