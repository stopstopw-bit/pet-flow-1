"use client";

import { useCallback, useEffect, useState } from "react";
import { adminJson } from "@/lib/admin-fetch";
import { toast } from "@/components/Toast";
import { Icon } from "@/components/Icon";
import { PreviewSendModal } from "@/components/PreviewSendModal";
import { formatThaiDateShort } from "@/lib/format-thai-date";
import type { MissedLineEntry } from "@/lib/missed-line";

/**
 * หน้าแรกหลังบ้าน: การ์ด LINE อัตโนมัติที่ส่งไม่ถึงลูกค้า (เช่นโควตาข้อความ LINE เต็ม)
 * กดดู → พรีวิวการ์ดเดิม + ปุ่ม 📋 ก๊อปข้อความเต็ม (มีลิงก์กรอกข้อมูล) ไปวางในแชทลูกค้าเอง / ส่งอีกครั้ง
 * ไม่มีรายการ = ไม่โชว์อะไรเลย · ร้านเปิดการเก็บเองที่ การ์ด LINE › ข้อความก๊อปส่งเอง (ค่าเริ่มต้น ปิด)
 */
export function MissedLineCards() {
  const [entries, setEntries] = useState<MissedLineEntry[]>([]);
  const [open, setOpen] = useState<MissedLineEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(async () => {
    const r = await adminJson<{ entries: MissedLineEntry[] }>("/api/admin/missed-line");
    if (r.ok) setEntries(r.data.entries || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (entries.length === 0) return null;

  const act = async (action: "resend" | "done", e: MissedLineEntry) => {
    setBusy(true);
    const r = await adminJson("/api/admin/missed-line", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, id: e.id }),
    });
    setBusy(false);
    if (!r.ok) {
      toast(action === "resend" ? `ยังส่งไม่ได้: ${r.error}` : r.error);
      return;
    }
    toast(action === "resend" ? "ส่งการ์ดแล้ว" : "เอาออกจากรายการแล้ว");
    setOpen(null);
    load();
  };

  const quota = entries.some((e) => e.quota);
  const shown = showAll ? entries : entries.slice(0, 5);

  return (
    <section>
      <div className="mb-2 flex items-end justify-between gap-3 px-1">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">LINE</p>
          <h2 className="text-base font-extrabold text-petflow-chocolate">การ์ดที่ส่งไม่ถึง ({entries.length})</h2>
        </div>
      </div>
      <div className="rounded-petflow bg-card px-4 py-3 shadow-petflow-sm">
        <p className="mb-2 text-xs leading-relaxed text-brown-soft">
          {quota ? "โควตาข้อความ LINE เดือนนี้เต็ม " : "ส่ง LINE อัตโนมัติไม่ผ่าน "}
          — กดที่รายการ แล้วกด “📋 ก๊อปข้อความเต็ม” ไปวางในแชทลูกค้าเอง (ลิงก์กรอกข้อมูลอยู่ในข้อความ) หรือกดส่งอีกครั้งเมื่อโควตากลับมา
        </p>
        <div className="divide-y divide-petflow-line">
          {shown.map((e) => (
            <button
              key={e.id}
              type="button"
              onClick={() => setOpen(e)}
              className="flex w-full items-center gap-3 py-2.5 text-left"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
                <Icon name="send" size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold text-petflow-chocolate">
                  {e.customerName || "ลูกค้า"}
                  {e.catName ? ` · ${e.catName}` : ""}
                </span>
                <span className="block truncate text-[11px] text-brown-soft">
                  {e.label}
                  {e.date ? ` · นัด ${formatThaiDateShort(e.date)}` : ""}
                </span>
              </span>
              <span className="shrink-0 text-[11px] font-bold text-latte-deep">ก๊อป/ส่ง</span>
            </button>
          ))}
        </div>
        {entries.length > 5 && (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="mt-1 w-full py-1.5 text-center text-xs font-bold text-latte-deep"
          >
            {showAll ? "ย่อ" : `ดูทั้งหมด ${entries.length} รายการ`}
          </button>
        )}
      </div>

      {open && (
        <div className="contents">
          <PreviewSendModal
            messages={open.messages}
            recipients={[open.customerName || "ลูกค้า"]}
            sending={busy}
            onConfirm={() => act("resend", open)}
            onCancel={() => setOpen(null)}
            forceCopy
          />
          {/* ก๊อปไปส่งเองแล้ว — เอาออกจากรายการ (ลอยเหนือป๊อปอัป) */}
          <div className="fixed inset-x-0 top-3 z-[80] flex justify-center px-4">
            <button
              type="button"
              disabled={busy}
              onClick={() => act("done", open)}
              className="rounded-full bg-petflow-chocolate px-4 py-2 text-xs font-bold text-white shadow-petflow disabled:opacity-50"
            >
              ✓ ส่งเองในแชทแล้ว เอาออกจากรายการ
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
