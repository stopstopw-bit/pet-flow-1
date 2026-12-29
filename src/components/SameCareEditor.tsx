"use client";

import { Icon } from "@/components/Icon";
import type { GroomField } from "@/lib/groom-form";
import {
  SAME_CARE_DEFAULT_BATH_KEYS,
  SAME_CARE_DEFAULT_KEYS,
  SAME_CARE_NEVER,
  sameCareBathKeys,
  sameCareKeys,
  type SameCareConfig,
} from "@/lib/same-care";

/**
 * ตั้งค่า "การดูแลเหมือนน้องอีกตัว" (ฟอร์มก่อนเข้าพัก) — เปิด/ปิด + ติ๊กข้อที่ให้คัดลอกจากน้องอีกตัวในบ้านได้
 * อยู่ใต้ตัวแก้คำถามฟอร์มก่อนเข้าพัก (การ์ด LINE › ฟอร์มก่อนเข้าพัก)
 */
export function SameCareEditor({
  on,
  onToggle,
  value,
  onChange,
  stayFields,
  bathFields,
}: {
  on: boolean;
  onToggle: (on: boolean) => void;
  value: SameCareConfig;
  onChange: (v: SameCareConfig) => void;
  /** คำถามฟอร์มก่อนเข้าพักที่เปิดใช้อยู่ */
  stayFields: GroomField[];
  /** คำถามส่วนอาบน้ำของฟอร์มรวม (เข้าพัก + อาบก่อนกลับ) */
  bathFields: GroomField[];
}) {
  const keys = sameCareKeys(value);
  const bathKeys = sameCareBathKeys(value);
  const toggle = (list: string[], key: string, checked: boolean) =>
    checked ? [...list.filter((k) => k !== key), key] : list.filter((k) => k !== key);

  const Row = ({ fd, checked, onCheck }: { fd: GroomField; checked: boolean; onCheck: (c: boolean) => void }) => {
    const never = SAME_CARE_NEVER.includes(fd.key);
    return (
      <label className={`flex items-start gap-2 py-1.5 text-xs ${never ? "opacity-50" : ""}`}>
        <input
          type="checkbox"
          checked={!never && checked}
          disabled={!on || never}
          onChange={(e) => onCheck(e.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0 accent-latte-deep"
        />
        <span className="text-brown">
          {fd.label}
          {never && <span className="text-brown-faint"> (คัดลอกไม่ได้ — คนละตัวไม่เท่ากัน)</span>}
        </span>
      </label>
    );
  };

  return (
    <div className="mt-4 rounded-petflow-sm border border-petflow-line bg-paper/40 p-3">
      <label className="flex items-center gap-2 text-sm font-extrabold text-petflow-chocolate">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => onToggle(e.target.checked)}
          className="h-4 w-4 accent-latte-deep"
        />
        <Icon name="copy" size={16} />
        ให้ลูกค้าติ๊ก &quot;การดูแลเหมือนน้องอีกตัว&quot;
      </label>
      <p className="mt-1 text-[11px] leading-relaxed text-brown-soft">
        บ้านที่มีหลายตัว ลูกค้าแตะชื่อน้องอีกตัว (ที่กรอกในหน้าเดียวกัน หรือเคยกรอกไว้แล้ว) แล้วคำตอบข้อที่ติ๊กไว้ด้านล่างจะคัดลอกให้
        ลูกค้ายังแก้รายตัวได้ ข้อที่ไม่ติ๊กลูกค้าต้องตอบเองทุกตัว · ปิด = ใช้ปุ่ม &quot;ตอบเหมือนตัวแรก&quot; แบบเดิม
      </p>
      <div className={on ? "" : "pointer-events-none opacity-60"}>
        <p className="mt-3 text-[11px] font-bold text-brown-soft">คัดลอกข้อไหนได้ — ฟอร์มก่อนเข้าพัก</p>
        <div className="divide-y divide-petflow-line/60">
          {stayFields.map((fd) => (
            <Row
              key={fd.key}
              fd={fd}
              checked={keys.includes(fd.key)}
              onCheck={(c) => onChange({ ...value, keys: toggle(keys, fd.key, c) })}
            />
          ))}
        </div>
        {bathFields.length > 0 && (
          <>
            <p className="mt-3 text-[11px] font-bold text-brown-soft">ส่วนอาบน้ำ (เข้าพัก + อาบก่อนกลับ)</p>
            <div className="divide-y divide-petflow-line/60">
              {bathFields.map((fd) => (
                <Row
                  key={fd.key}
                  fd={fd}
                  checked={bathKeys.includes(fd.key)}
                  onCheck={(c) => onChange({ ...value, bathKeys: toggle(bathKeys, fd.key, c) })}
                />
              ))}
            </div>
          </>
        )}
        <button
          type="button"
          onClick={() => onChange({ keys: [...SAME_CARE_DEFAULT_KEYS], bathKeys: [...SAME_CARE_DEFAULT_BATH_KEYS] })}
          className="mt-2 text-[11px] font-bold text-latte-deep underline"
        >
          กลับเป็นค่าเริ่มต้น (กิน ขนม ชอบ/ไม่ชอบ การดูแลพิเศษ · ไม่คัดลอกโรคประจำตัว/ยา)
        </button>
      </div>
    </div>
  );
}
