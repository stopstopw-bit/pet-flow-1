"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { pickableCatNames } from "@/lib/unknown-cat";

/**
 * (ยกจาก Catcha) เพิ่มน้องเข้านัดเดิม — ดึงรายชื่อน้องของลูกค้ามาให้ติ๊กเลือก (ตัวที่อยู่ในนัดแล้วไม่โชว์)
 * ตัวที่ยังไม่อยู่ในรายชื่อ พิมพ์ชื่อเพิ่มเองได้ (หลายตัวคั่นด้วย , )
 */
export function AddCatsSheet({
  customerId,
  customerName,
  taken,
  onClose,
  onSubmit,
}: {
  customerId?: string;
  customerName: string;
  /** ชื่อน้องที่อยู่ในนัดนี้แล้ว */
  taken: string[];
  onClose: () => void;
  onSubmit: (names: string[]) => Promise<void> | void;
}) {
  const [cats, setCats] = useState<string[] | null>(customerId ? null : []);
  const [picked, setPicked] = useState<string[]>([]);
  const [extra, setExtra] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!customerId) return;
    let alive = true;
    fetch(`/api/customers?id=${encodeURIComponent(customerId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const list = (d?.customer?.cats as { name?: string }[] | undefined) || [];
        if (alive) setCats(list.map((c) => String(c.name || "").trim()).filter(Boolean));
      })
      .catch(() => alive && setCats([]));
    return () => {
      alive = false;
    };
  }, [customerId]);

  const choices = pickableCatNames(cats || [], taken);
  const norm = (s: string) => s.trim().toLowerCase();
  const typed = extra
    .split(",")
    .map((n) => n.trim())
    .filter(Boolean);
  const names: string[] = [];
  for (const n of [...picked, ...typed]) {
    if (taken.some((t) => norm(t) === norm(n)) || names.some((x) => norm(x) === norm(n))) continue;
    names.push(n);
  }

  const toggle = (n: string) =>
    setPicked((p) => (p.includes(n) ? p.filter((x) => x !== n) : [...p, n]));

  const submit = async () => {
    if (names.length === 0 || saving) return;
    setSaving(true);
    try {
      await onSubmit(names);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-petflow-chocolate/40 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-card px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-petflow sm:rounded-petflow sm:p-5"
      >
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-petflow-line sm:hidden" />
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">เพิ่มน้อง</p>
            <h2 className="truncate text-lg font-extrabold text-petflow-chocolate">{customerName}</h2>
          </div>
          <button
            type="button"
            aria-label="ปิด"
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-paper text-brown"
          >
            <Icon name="x" size={18} />
          </button>
        </div>

        <p className="mb-2 text-xs font-bold text-brown-soft">น้องในรายชื่อลูกค้า</p>
        {cats === null ? (
          <p className="mb-4 text-sm text-brown-soft">กำลังโหลด…</p>
        ) : choices.length === 0 ? (
          <p className="mb-4 rounded-petflow-sm bg-paper px-3 py-2.5 text-sm text-brown-soft">
            {(cats || []).length === 0 ? "ยังไม่มีน้องในรายชื่อ — พิมพ์ชื่อด้านล่างได้เลย" : "น้องทุกตัวอยู่ในนัดนี้แล้ว"}
          </p>
        ) : (
          <ul className="mb-4 divide-y divide-petflow-line overflow-hidden rounded-petflow-sm border border-petflow-line">
            {choices.map((n) => {
              const on = picked.includes(n);
              return (
                <li key={n}>
                  <button
                    type="button"
                    onClick={() => toggle(n)}
                    aria-pressed={on}
                    className={`flex min-h-[48px] w-full items-center gap-3 px-3 text-left text-sm font-bold ${
                      on ? "bg-paper text-petflow-chocolate" : "bg-card text-brown"
                    }`}
                  >
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${
                        on ? "border-petflow-chocolate bg-petflow-chocolate text-white" : "border-petflow-line"
                      }`}
                    >
                      {on && <Icon name="check" size={14} />}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{n}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <label className="mb-1.5 block text-xs font-bold text-brown-soft" htmlFor="add-cat-extra">
          ตัวใหม่ที่ยังไม่อยู่ในรายชื่อ (ถ้ามี)
        </label>
        <input
          id="add-cat-extra"
          value={extra}
          onChange={(e) => setExtra(e.target.value)}
          placeholder="ใส่ชื่อ — หลายตัวคั่นด้วย ,"
          className="mb-5 min-h-[44px] w-full rounded-petflow-sm border border-petflow-line bg-card px-3 text-sm text-brown"
        />

        <button
          type="button"
          onClick={submit}
          disabled={names.length === 0 || saving}
          className="flex min-h-[48px] w-full items-center justify-center rounded-full bg-petflow-chocolate text-sm font-bold text-white disabled:opacity-40"
        >
          {saving ? "กำลังเพิ่ม…" : names.length ? `เพิ่ม ${names.length} ตัวเข้านัด` : "เลือกน้องก่อน"}
        </button>
      </div>
    </div>
  );
}
