"use client";

import { fieldLabel, type CustomerField, type CustomerFieldValues } from "@/lib/customer-fields";

/**
 * ช่องข้อมูลเพิ่มเติมที่ร้านตั้งเอง (เช่น เลขไอดีกล้องวงจรปิด) — ใช้ทั้งหน้าสมัคร หน้าข้อมูลของฉัน และหลังบ้าน
 * ช่องเป็นข้อความบรรทัดเดียวทั้งหมด
 */
export function CustomerFieldsInputs({
  fields,
  values,
  onChange,
  fieldClass,
  locale = "th",
  optionalText = "(ไม่บังคับ)",
  showRequired = true,
}: {
  fields: CustomerField[];
  values: CustomerFieldValues;
  onChange: (next: CustomerFieldValues) => void;
  fieldClass: string;
  locale?: "th" | "en";
  optionalText?: string;
  /** หลังบ้านไม่บังคับ (ร้านกรอกให้ทีหลังได้) */
  showRequired?: boolean;
}) {
  if (!fields.length) return null;
  return (
    <>
      {fields.map((f) => (
        <label key={f.id} className="block">
          <span className="mb-1 block text-xs font-bold text-brown">
            {fieldLabel(f, locale)}
            {!(showRequired && f.required) && <span className="font-normal text-brown-faint"> {optionalText}</span>}
          </span>
          <input
            value={values[f.id] || ""}
            onChange={(e) => onChange({ ...values, [f.id]: e.target.value })}
            placeholder={f.placeholder || ""}
            maxLength={300}
            className={fieldClass}
          />
        </label>
      ))}
    </>
  );
}

/** ช่องที่ลูกค้าต้องกรอกแต่ยังว่าง (ตัวแรก) — ไม่มี = undefined */
export function missingCustomerField(fields: CustomerField[], values: CustomerFieldValues) {
  return fields.find((f) => f.required && !(values[f.id] || "").trim());
}
