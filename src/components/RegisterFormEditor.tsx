"use client";

import { Icon } from "@/components/Icon";
import {
  REGISTER_FORM_DEFAULTS,
  REGISTER_GROUP_LABELS,
  resolveRegisterForm,
  type RegisterFieldConfig,
  type RegisterFieldDef,
  type RegisterFormConfig,
} from "@/lib/register-form";
import { newCustomerFieldId, type CustomerField } from "@/lib/customer-fields";

const GROUPS: RegisterFieldDef["group"][] = ["owner", "cat", "end"];

/** ตัวแก้ช่องฟอร์มสมัครสมาชิก — เปิด/ปิด บังคับกรอก แก้ชื่อช่อง */
export function RegisterFormEditor({
  value,
  onPatch,
  onReset,
}: {
  value: RegisterFormConfig;
  onPatch: (key: string, p: Partial<RegisterFieldConfig>) => void;
  onReset: () => void;
}) {
  const resolved = resolveRegisterForm(value);
  return (
    <div className="space-y-4">
      {GROUPS.map((g) => (
        <div key={g} className="space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">
            {REGISTER_GROUP_LABELS[g]}
          </p>
          {REGISTER_FORM_DEFAULTS.filter((d) => d.group === g).map((def) => {
            const f = resolved[def.key];
            return (
              <div
                key={def.key}
                className={`rounded-petflow-sm border p-3 ${
                  f.enabled ? "border-petflow-line bg-paper/40" : "border-dashed border-petflow-line bg-paper/20 opacity-60"
                }`}
              >
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  {def.locked ? (
                    <span className="flex items-center gap-1 rounded-full bg-card px-2 py-0.5 text-[10px] font-bold text-brown-faint">
                      ต้องมีเสมอ
                    </span>
                  ) : (
                    <>
                      <label className="flex items-center gap-1.5 text-[11px] font-bold text-brown">
                        <input
                          type="checkbox"
                          checked={f.enabled}
                          onChange={(e) => onPatch(def.key, { enabled: e.target.checked })}
                          className="h-4 w-4 accent-latte-deep"
                        />
                        แสดงช่องนี้
                      </label>
                      <label className="flex items-center gap-1.5 text-[11px] font-bold text-brown">
                        <input
                          type="checkbox"
                          checked={f.required}
                          disabled={!f.enabled}
                          onChange={(e) => onPatch(def.key, { required: e.target.checked })}
                          className="h-4 w-4 accent-latte-deep"
                        />
                        บังคับกรอก
                      </label>
                    </>
                  )}
                </div>
                <input
                  value={value[def.key]?.label ?? def.label}
                  disabled={!f.enabled}
                  onChange={(e) => onPatch(def.key, { label: e.target.value })}
                  className="w-full rounded-petflow-sm border border-petflow-line bg-card px-2.5 py-2 text-xs font-bold text-brown"
                />
                {/* ลูกค้าที่เลือกภาษาอังกฤษในแอปเห็นชื่อนี้ — เว้นว่าง = ใช้ภาษาอังกฤษของระบบ */}
                <input
                  value={value[def.key]?.labelEn ?? ""}
                  disabled={!f.enabled}
                  placeholder={`EN: ${def.en}`}
                  onChange={(e) => onPatch(def.key, { labelEn: e.target.value })}
                  className="mt-1.5 w-full rounded-petflow-sm border border-petflow-line bg-card px-2.5 py-1.5 text-[11px] text-brown-soft"
                />
              </div>
            );
          })}
        </div>
      ))}
      <p className="text-[10px] text-brown-faint">
        ตัวเลือกสายพันธุ์ และตัวเลือกรู้จักเราจากทางไหน แก้ได้ที่ ตั้งค่า › รายการ
      </p>
      <button
        type="button"
        onClick={onReset}
        className="flex h-10 items-center gap-1.5 rounded-full bg-paper px-4 text-[11px] font-bold text-wait"
      >
        <Icon name="back" size={14} />
        รีเซ็ตฟอร์มกลับค่าเริ่มต้นทั้งหมด
      </button>
    </div>
  );
}

/** ค่ารีเซ็ต — ส่งทุก key เป็น {} (config merge ทีละชั้น) */
export function resetRegisterForm(): RegisterFormConfig {
  return Object.fromEntries(REGISTER_FORM_DEFAULTS.map((d) => [d.key, {}]));
}

/** พรีวิวรายการช่องที่ลูกค้าจะเห็น */
export function RegisterFormPreview({ value, extra = [] }: { value: RegisterFormConfig; extra?: CustomerField[] }) {
  const resolved = resolveRegisterForm(value);
  return (
    <div className="rounded-2xl bg-[#efe6d6] p-3">
      <div className="rounded-petflow bg-[#fdfaf4] p-3">
        <p className="text-sm font-extrabold text-[#4a3a12]">สมัครสมาชิก</p>
        {GROUPS.map((g) => (
          <div key={g} className="mt-2.5">
            <p className="text-[9.5px] font-bold uppercase tracking-[0.12em] text-[#8a7a5c]">
              {REGISTER_GROUP_LABELS[g]}
            </p>
            {REGISTER_FORM_DEFAULTS.filter((d) => d.group === g && resolved[d.key].enabled).map((d) => (
              <div
                key={d.key}
                className="mt-1 rounded border border-[#e2d4b8] bg-white px-2 py-1.5 text-[10px] font-bold text-[#6b5c40]"
              >
                {resolved[d.key].label}
                {resolved[d.key].required ? " *" : <span className="font-normal text-[#b3a68a]"> (ไม่บังคับ)</span>}
              </div>
            ))}
            {g === "owner" &&
              extra
                .filter((f) => f.askCustomer && f.label.trim())
                .map((f) => (
                  <div
                    key={f.id}
                    className="mt-1 rounded border border-[#e2d4b8] bg-white px-2 py-1.5 text-[10px] font-bold text-[#6b5c40]"
                  >
                    {f.label}
                    {f.required ? " *" : <span className="font-normal text-[#b3a68a]"> (ไม่บังคับ)</span>}
                  </div>
                ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * ช่องข้อมูลลูกค้าเพิ่มเติมที่ร้านตั้งเอง (เช่น เลขไอดีกล้องวงจรปิด) — เพิ่ม/ลบ/แก้ชื่อได้
 * ติ๊ก "ถามลูกค้าตอนสมัคร" = ลูกค้ากรอกเองในหน้าสมัคร/ข้อมูลของฉัน · ไม่ติ๊ก = ร้านกรอกเองในหน้าลูกค้า
 */
export function CustomerFieldsEditor({
  value,
  onChange,
}: {
  value: CustomerField[];
  onChange: (next: CustomerField[]) => void;
}) {
  const patch = (id: string, p: Partial<CustomerField>) =>
    onChange(value.map((f) => (f.id === id ? { ...f, ...p } : f)));
  return (
    <div className="space-y-2">
      <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">ช่องเพิ่มเติมของร้าน</p>
      <p className="text-[10px] text-brown-faint">
        อยากเก็บข้อมูลลูกค้าเรื่องอื่น เช่น เลขไอดีกล้องวงจรปิด — เพิ่มช่องเองได้ ข้อมูลขึ้นในหน้าลูกค้าหลังบ้าน (แก้ได้ที่ ⋯ › แก้ไขข้อมูลลูกค้า)
      </p>
      {value.map((f) => (
        <div key={f.id} className="rounded-petflow-sm border border-petflow-line bg-paper/40 p-3">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-[11px] font-bold text-brown">
              <input
                type="checkbox"
                checked={Boolean(f.askCustomer)}
                onChange={(e) => patch(f.id, { askCustomer: e.target.checked, ...(e.target.checked ? {} : { required: false }) })}
                className="h-4 w-4 accent-latte-deep"
              />
              ถามลูกค้าตอนสมัคร
            </label>
            <label className="flex items-center gap-1.5 text-[11px] font-bold text-brown">
              <input
                type="checkbox"
                checked={Boolean(f.required)}
                disabled={!f.askCustomer}
                onChange={(e) => patch(f.id, { required: e.target.checked })}
                className="h-4 w-4 accent-latte-deep"
              />
              บังคับกรอก
            </label>
            <button
              type="button"
              onClick={() => {
                if (confirm(`ลบช่อง "${f.label || "ไม่มีชื่อ"}"? (ข้อมูลที่ลูกค้ากรอกไว้จะไม่ขึ้นแล้ว)`)) onChange(value.filter((x) => x.id !== f.id));
              }}
              className="ml-auto flex h-8 items-center gap-1 rounded-full px-2 text-[11px] font-bold text-wait"
            >
              <Icon name="trash" size={13} />
              ลบช่อง
            </button>
          </div>
          <input
            value={f.label}
            placeholder="ชื่อช่อง เช่น เลขไอดีกล้องวงจรปิด"
            onChange={(e) => patch(f.id, { label: e.target.value })}
            className="w-full rounded-petflow-sm border border-petflow-line bg-card px-2.5 py-2 text-xs font-bold text-brown"
          />
          <input
            value={f.labelEn ?? ""}
            placeholder="EN: ชื่อช่องภาษาอังกฤษ (ไม่ใส่ก็ได้)"
            onChange={(e) => patch(f.id, { labelEn: e.target.value })}
            className="mt-1.5 w-full rounded-petflow-sm border border-petflow-line bg-card px-2.5 py-1.5 text-[11px] text-brown-soft"
          />
          <input
            value={f.placeholder ?? ""}
            placeholder="ข้อความตัวอย่างในช่อง (ไม่ใส่ก็ได้)"
            onChange={(e) => patch(f.id, { placeholder: e.target.value })}
            className="mt-1.5 w-full rounded-petflow-sm border border-petflow-line bg-card px-2.5 py-1.5 text-[11px] text-brown-soft"
          />
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...value, { id: newCustomerFieldId(), label: "", askCustomer: true }])}
        className="flex h-10 items-center gap-1.5 rounded-full bg-paper px-4 text-[11px] font-bold text-latte-deep"
      >
        <Icon name="plus" size={14} />
        เพิ่มช่องข้อมูลลูกค้า
      </button>
    </div>
  );
}
