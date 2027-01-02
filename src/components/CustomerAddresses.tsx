"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { toast } from "@/components/Toast";
import { formatThaiDateShort } from "@/lib/format-thai-date";
import { addressCopyText, addressMapHref, type CustomerAddress } from "@/lib/customer-addresses";

/**
 * ที่อยู่ / Google Maps ของลูกค้า ใต้เบอร์โทรในหน้าลูกค้าหลังบ้าน
 * รวมทุกที่ที่ระบบมี (ข้อมูลลูกค้า · จุดรับ-ส่งของนัด) พร้อมป้ายบอกที่มา
 * แต่ละอันมีปุ่มเปิด Google Maps + ก๊อป · ยังไม่มี = ปุ่มเพิ่มที่อยู่ (เปิดหน้าแก้ไขลูกค้า)
 */
export function CustomerAddresses({
  customerId,
  hasOwnAddress,
  refreshKey,
  onEdit,
  onSaved,
}: {
  customerId: string;
  /** ลูกค้ามีที่อยู่ของตัวเองแล้ว — ไม่ต้องโชว์ปุ่ม "ตั้งเป็นที่อยู่ลูกค้า" */
  hasOwnAddress: boolean;
  /** เปลี่ยนค่านี้ = โหลดใหม่ (เช่น หลังแก้ไขข้อมูลลูกค้า) */
  refreshKey?: string;
  onEdit: () => void;
  onSaved: () => void;
}) {
  const [list, setList] = useState<CustomerAddress[] | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch(`/api/customers/addresses?id=${encodeURIComponent(customerId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => alive && setList(Array.isArray(d?.addresses) ? d.addresses : []))
      .catch(() => alive && setList([]));
    return () => {
      alive = false;
    };
  }, [customerId, refreshKey]);

  const copy = async (a: CustomerAddress) => {
    try {
      await navigator.clipboard.writeText(addressCopyText(a));
      toast("ก๊อปที่อยู่แล้ว", "success");
    } catch {
      toast("ก๊อปไม่ได้ — กดค้างที่ข้อความแล้วก๊อปเองนะคะ", "error");
    }
  };

  const setAsMain = async (a: CustomerAddress) => {
    setSaving(true);
    const res = await fetch("/api/customers", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: customerId,
        action: "update_customer",
        patch: { address: a.address || "", addressMapUrl: a.mapUrl || "" },
      }),
    }).catch(() => null);
    setSaving(false);
    if (res?.ok) {
      toast("ตั้งเป็นที่อยู่ลูกค้าแล้ว", "success");
      onSaved();
    } else {
      toast("บันทึกไม่สำเร็จ — ลองใหม่อีกครั้ง", "error");
    }
  };

  if (list === null) return null;

  if (!list.length) {
    return (
      <li className="flex items-center gap-2">
        <Icon name="pin" size={14} className="text-brown-faint" />
        <span className="text-brown-faint">ยังไม่มีที่อยู่ / แผนที่</span>
        <button
          type="button"
          onClick={onEdit}
          className="ml-auto min-h-[32px] rounded-full bg-paper px-3 text-[11px] font-bold text-latte-deep"
        >
          + เพิ่มที่อยู่
        </button>
      </li>
    );
  }

  return (
    <>
      {list.map((a, i) => {
        const href = addressMapHref(a);
        const label = a.source === "transport" && a.date ? `${a.label} · นัด ${formatThaiDateShort(a.date)}` : a.label;
        return (
          <li key={i} className="flex items-start gap-2">
            <Icon name="pin" size={14} className="mt-0.5 text-brown-faint" />
            <div className="min-w-0 flex-1">
              <span className="mb-0.5 inline-block rounded-full bg-paper px-2 py-px text-[10px] font-bold text-brown-soft">
                {label}
              </span>
              <p className="whitespace-pre-line break-words text-[12px] font-bold text-brown">
                {a.address || "มีแค่ลิงก์แผนที่"}
              </p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {href && (
                  <a
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-ok/15 px-3 text-[11px] font-bold text-ok"
                  >
                    <Icon name="pin" size={12} />
                    เปิด Google Maps
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => void copy(a)}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-paper px-3 text-[11px] font-bold text-brown-soft"
                >
                  <Icon name="copy" size={12} />
                  ก๊อป
                </button>
                {a.source === "customer" && (
                  <button
                    type="button"
                    onClick={onEdit}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-paper px-3 text-[11px] font-bold text-brown-soft"
                  >
                    <Icon name="edit" size={12} />
                    แก้ไข
                  </button>
                )}
                {a.source !== "customer" && !hasOwnAddress && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void setAsMain(a)}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-paper px-3 text-[11px] font-bold text-latte-deep disabled:opacity-50"
                  >
                    ตั้งเป็นที่อยู่ลูกค้า
                  </button>
                )}
              </div>
            </div>
          </li>
        );
      })}
      {!hasOwnAddress && (
        <li className="flex items-center gap-2 pl-[22px]">
          <button
            type="button"
            onClick={onEdit}
            className="min-h-[32px] rounded-full bg-paper px-3 text-[11px] font-bold text-latte-deep"
          >
            + เพิ่มที่อยู่ลูกค้า
          </button>
        </li>
      )}
    </>
  );
}
