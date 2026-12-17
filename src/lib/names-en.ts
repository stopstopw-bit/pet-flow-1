/**
 * ใส่ชื่อภาษาอังกฤษของโปร/คอร์ส/แพ็กเกจ (ที่ร้านตั้งเองหรือระบบแปลไว้) ลงในข้อความไทย
 * ใช้ได้ทั้งฝั่งเซิร์ฟเวอร์และหน้าเว็บ — ไม่มีการเรียก AI
 *
 * map = { ข้อความไทย: English } จาก site_config.textEn + ชื่ออังกฤษที่ร้านกรอกในฟอร์มโปร
 * ตรงทั้งข้อความ = แทนทั้งก้อน · ไม่ตรง = หาชื่อที่อยู่ข้างใน (เช่น "โปร A + แลกแต้ม 20 แต้ม") แทนเฉพาะชื่อนั้น
 * ไม่มีคำแปล = คืนข้อความเดิม (ภาษาไทยเหมือนเดิม)
 */

const THAI = /[฀-๿]/;

/** ชื่อสั้นกว่านี้ไม่แทนกลางประโยค กันไปทับคำทั่วไป */
const MIN_INNER = 4;

export function withEnNames(text: string | undefined | null, map: Record<string, string> | undefined): string {
  const s = text || "";
  if (!s || !map || !THAI.test(s)) return s;
  const t = s.trim();
  const hit = map[t];
  if (hit) return s.replace(t, hit);
  const keys = Object.keys(map)
    .filter((k) => k.length >= MIN_INNER && map[k] && s.includes(k))
    .sort((a, b) => b.length - a.length);
  let out = s;
  for (const k of keys) out = out.split(k).join(map[k]);
  return out;
}

/** ชื่อโปรที่ระบบตัดวงเล็บออกตอนใส่ในบิล (line-discount) — เพิ่มคีย์แบบไม่มีวงเล็บด้วย */
export function addNameVariants(map: Record<string, string>): Record<string, string> {
  const out = { ...map };
  for (const [th, en] of Object.entries(map)) {
    const bare = th.replace(/[()]/g, "").trim();
    if (bare && bare !== th && !(bare in out)) out[bare] = en.replace(/[()]/g, "").trim();
  }
  return out;
}
