"use client";

import { useState } from "react";
import { toast } from "@/components/Toast";
import { PreviewSendModal } from "@/components/PreviewSendModal";
import { useConfig } from "@/components/ConfigProvider";
import { planCancelCredit, remainingCreditIndexes, type CreditPlanItem } from "@/lib/cancel-credit-plan";

/**
 * 🔁 ยกเลิกนัด เก็บยอดเป็นเครดิต — ปุ่มบนบิลที่รับเงินมาแล้ว (จ่ายครบ / มัดจำ / จ่ายบางส่วน)
 * ใช้ทั้งในตารางนัดและหน้าคิดบิล · `total` = ยอดที่รับมาแล้วจริง (ยอดที่จะเข้าเครดิต)
 * กดแล้วเปิดแผงยืนยันก่อน เลือกได้ว่าจะแจ้งยอดเครดิตทาง LINE ไหม (ติ๊ก → ดูการ์ดก่อนส่ง)
 * บิลปิดแล้ว + มีหลายรายการ → ติ๊กเลือกได้ว่าจะเก็บรายการไหน (เช่น ยกเลิกแค่อาบน้ำ ห้องยังพักตามเดิม)
 */
export function CancelToCreditButton({
  invoiceId,
  total,
  onDone,
  size = "sm",
  paid = true,
  items,
}: {
  invoiceId: string;
  total: number;
  /** รายการในบิล — บิลปิดแล้วติ๊กเลือกรายการที่จะเก็บเป็นเครดิตได้ */
  items?: CreditPlanItem[];
  /** false = บิลยังไม่ปิด (รับมัดจำ/จ่ายบางส่วนมาแล้ว) */
  paid?: boolean;
  onDone?: () => void;
  size?: "sm" | "md";
}) {
  const [open, setOpen] = useState(false);
  const [notify, setNotify] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Record<string, unknown>[] | null>(null);
  // เลือกบางรายการ — เปิดรายร้านที่ ตั้งค่า › automation.cancelCreditPerItem (ปิด = ทั้งบิลเหมือนเดิม)
  const perItemOn = useConfig().config.automation?.cancelCreditPerItem === true;
  const itemMode = perItemOn && paid && !!items && items.length > 0;
  const remaining = itemMode ? remainingCreditIndexes(items) : [];
  const [picked, setPicked] = useState<number[] | null>(null);
  const pickedNow = picked ?? remaining;
  const plan = itemMode ? planCancelCredit(items, total, pickedNow) : null;
  const creditAmount = plan ? plan.amount : total;
  const partial = !!plan && !plan.complete;
  const alreadySome = itemMode && remaining.length < items!.length;
  const toggle = (i: number) =>
    setPicked((cur) => {
      const base = cur ?? remaining;
      return base.includes(i) ? base.filter((x) => x !== i) : [...base, i];
    });

  const btn =
    size === "md"
      ? "rounded-full px-3 py-1.5 text-xs font-bold disabled:opacity-40"
      : "rounded-full px-2.5 py-1 text-[10px] font-bold disabled:opacity-40";

  const run = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/invoices", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: invoiceId,
          action: "cancel_to_credit",
          notify,
          ...(itemMode ? { items: pickedNow } : {}),
        }),
      });
      const d = await res.json().catch(() => ({}));
      setPreview(null);
      if (res.ok) {
        setOpen(false);
        setNotify(false);
        setPicked(null);
        toast(
          `${d.partial ? "ยกเลิกรายการที่เลือกแล้ว" : "ยกเลิกนัดแล้ว"} · เก็บเป็นเครดิต +${(d.amount ?? 0).toLocaleString()} บาท (คงเหลือ ${(d.balance ?? 0).toLocaleString()})` +
            (notify
              ? d.notifyError
                ? ` · ⚠️ ส่ง LINE ไม่ได้: ${d.notifyError}`
                : " · แจ้งลูกค้าแล้ว 💬"
              : ""),
          d.notifyError ? "error" : "success"
        );
        onDone?.();
      } else {
        toast(d.error ? `ไม่สำเร็จ: ${d.error}` : "ไม่สำเร็จ", "error");
      }
    } finally {
      setBusy(false);
    }
  };

  /** ติ๊กแจ้ง LINE → ดูการ์ดก่อน (แบบเดียวกับเติมเครดิตหน้าลูกค้า) · ไม่ติ๊ก → ทำเลย */
  const start = async () => {
    if (plan && plan.picked.length === 0) return toast("ติ๊กเลือกรายการที่จะเก็บเป็นเครดิตก่อนนะคะ", "error");
    if (!notify) return run();
    setBusy(true);
    try {
      const res = await fetch("/api/invoices", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: invoiceId,
          action: "cancel_to_credit",
          notify: true,
          preview: true,
          ...(itemMode ? { items: pickedNow } : {}),
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(d.preview) && d.preview.length > 0) {
        setPreview(d.preview);
      } else if (res.ok) {
        toast("ลูกค้ายังไม่มี LINE — เอาติ๊กแจ้ง LINE ออกแล้วกดใหม่", "error");
      } else {
        toast("ดูตัวอย่างการ์ดไม่สำเร็จ", "error");
      }
    } finally {
      setBusy(false);
    }
  };

  // เก็บครบทุกรายการแล้ว — ไม่มีอะไรให้กดอีก
  if (itemMode && remaining.length === 0) {
    return <span className="text-[10px] font-bold text-brown-soft">🔁 เก็บยอดเป็นเครดิตครบทุกรายการแล้ว</span>;
  }

  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() => setOpen((v) => !v)}
        className={`${btn} bg-honey/40 text-petflow-chocolate`}
      >
        🔁 {alreadySome ? "ยกเลิกรายการที่เหลือ เก็บยอดเป็นเครดิต" : "ยกเลิกนัด เก็บยอดเป็นเครดิต"}
      </button>
      {open && (
        <div className="mt-2 w-full rounded-petflow-sm border border-petflow-line bg-paper p-2 text-[10px] text-brown-soft">
          {itemMode && items!.length > 1 && (
            <div className="mb-1.5">
              <p className="font-bold text-petflow-chocolate">ติ๊กรายการที่ลูกค้ายกเลิก (ที่ไม่ติ๊ก = ยังใช้บริการตามเดิม)</p>
              <div className="mt-1 space-y-1">
                {items!.map((it, i) =>
                  it.creditedAt ? (
                    <div key={i} className="flex justify-between gap-2 pl-5 text-brown-faint line-through">
                      <span className="min-w-0 truncate">{it.label}</span>
                      <span className="shrink-0 no-underline">เก็บแล้ว {Math.round(it.creditedAmount || 0).toLocaleString()} ฿</span>
                    </div>
                  ) : (
                    <label key={i} className="flex items-center gap-1.5 font-bold">
                      <input
                        type="checkbox"
                        checked={pickedNow.includes(i)}
                        onChange={() => toggle(i)}
                        className="h-3.5 w-3.5 shrink-0 accent-latte-deep"
                      />
                      <span className="min-w-0 flex-1 truncate">{it.label}</span>
                      <span className="shrink-0">{it.amount.toLocaleString()} ฿</span>
                    </label>
                  )
                )}
              </div>
            </div>
          )}
          <p className="font-bold text-petflow-chocolate">
            🔁 {partial ? "ยกเลิกเฉพาะรายการที่ติ๊ก" : "ยกเลิกนัดนี้"} แล้วเก็บยอด {creditAmount.toLocaleString()} บาท เป็นเครดิต Member
          </p>
          {partial && (
            <p className="mt-0.5">
              ยอดคิดตามสัดส่วนของยอดที่จ่ายจริง (หักส่วนลดทั้งบิลตามสัดส่วนแล้ว) · ยกเลิกเฉพาะนัดของรายการที่ติ๊ก
              รายการที่ไม่ติ๊กยังเป็นนัด/บิลเดิม · ภายหลังเก็บรายการที่เหลือเพิ่มได้
            </p>
          )}
          {paid ? (
            <p className="mt-0.5">
              บิลยังเป็น &quot;จ่ายแล้ว&quot; เหมือนเดิม · <b>ไม่ลงรายรับซ้ำ ไม่ให้แต้มซ้ำ</b> (ได้ไปแล้วตอนจ่ายบิล)
              · ประวัติเครดิตจะโชว์เลขบิลนี้ · ถ้าคืนเงินสดให้ลูกค้าจริง ใช้ &quot;ยกเลิกการชำระ&quot; แทน
            </p>
          ) : (
            <p className="mt-0.5">
              เก็บเฉพาะยอดที่รับมาแล้ว (มัดจำ/จ่ายบางส่วน) · <b>ไม่ลงรายรับซ้ำ</b> (ลงไปแล้วตอนรับเงิน)
              · หลังจากนี้บิลนี้รับเงินเพิ่มไม่ได้ · ประวัติเครดิตจะโชว์เลขบิลนี้
            </p>
          )}
          <label className="mt-1.5 flex items-center gap-1.5 font-bold">
            <input
              type="checkbox"
              checked={notify}
              onChange={(e) => setNotify(e.target.checked)}
              className="h-3.5 w-3.5 accent-latte-deep"
            />
            💬 แจ้งยอดเครดิตให้ลูกค้าทาง LINE (เสียโควตา 1 ข้อความ)
          </label>
          <div className="mt-1.5 flex gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={start}
              className={`${btn} bg-sage/25 text-ok`}
            >
              {busy
                ? "…"
                : notify
                  ? "🔍 ดูการ์ดก่อนยืนยัน"
                  : partial
                    ? `✅ ยืนยัน เก็บ ${creditAmount.toLocaleString()} บาท เป็นเครดิต`
                    : "✅ ยืนยัน ยกเลิกนัด + เก็บเป็นเครดิต"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setOpen(false)}
              className={`${btn} bg-paper text-brown-soft`}
            >
              ปิด
            </button>
          </div>
        </div>
      )}
      {preview && (
        <PreviewSendModal
          messages={preview}
          sending={busy}
          onConfirm={run}
          onCancel={() => setPreview(null)}
        />
      )}
    </>
  );
}
