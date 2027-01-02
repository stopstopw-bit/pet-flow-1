"use client";

import { useState } from "react";
import { Icon } from "@/components/Icon";
import { toast } from "@/components/Toast";
import { useConfig } from "@/components/ConfigProvider";
import { toJpegDataUrl } from "@/lib/image-convert";
import { watermarkIdCard } from "@/lib/id-card-watermark";
import { fleaQuestions, parseFleaInfo } from "@/lib/flea-update";
import type { CustomerRecord } from "@/lib/customers-store";

/** วันนี้ตามเวลาไทย YYYY-MM-DD */
const todayTh = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

/**
 * พนักงานแนบบัตรประชาชนแทนลูกค้า (รูปที่ลูกค้าส่งมาในแชท) — ขีดทับรูปบนเครื่องก่อนส่งขึ้นระบบ เหมือนลูกค้าแนบเอง
 */
export function StaffIdCardButton({ customer, onDone }: { customer: CustomerRecord; onDone: () => void }) {
  const { config } = useConfig();
  const [busy, setBusy] = useState(false);
  const upload = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    try {
      const image = await watermarkIdCard(file, 1400, config.business?.name);
      const res = await fetch("/api/admin/intake-fill", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "idcard", customerId: customer.id, image }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "บันทึกไม่สำเร็จ");
      toast("แนบบัตรประชาชนแทนลูกค้าแล้ว", "success");
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : "บันทึกไม่สำเร็จ", "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <label className="flex min-h-[36px] shrink-0 cursor-pointer items-center gap-1 rounded-full bg-honey/25 px-3 text-[11px] font-extrabold text-latte-deep">
      <Icon name="image" size={13} />
      {busy ? "…" : customer.idCardUrl ? "เปลี่ยนแทน" : "แนบแทน"}
      <input
        type="file"
        accept="image/*"
        className="hidden"
        disabled={busy}
        onChange={(e) => {
          upload(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </label>
  );
}

/** ลบรูปบัตรประชาชนที่แนบไว้ (แนบผิด/ลูกค้าขอลบ) — ถามยืนยันก่อน */
export function StaffIdCardRemove({ customer, onDone }: { customer: CustomerRecord; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  if (!customer.idCardUrl) return null;
  const remove = async () => {
    if (!confirm("ลบรูปบัตรประชาชนของลูกค้าคนนี้?\nลบแล้วกู้คืนไม่ได้")) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/intake-fill", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "idcard_remove", customerId: customer.id }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "ลบไม่สำเร็จ");
      toast("ลบรูปบัตรประชาชนแล้ว", "success");
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : "ลบไม่สำเร็จ", "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      disabled={busy}
      onClick={remove}
      aria-label="ลบรูปบัตรประชาชน"
      title="ลบรูปบัตรประชาชน"
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-paper text-wait disabled:opacity-50"
    >
      <Icon name="trash" size={14} />
    </button>
  );
}

/**
 * พนักงานอัปเดตยากำจัดเห็บหมัดแทนลูกค้า — เลือกวิธี + วันที่ให้ยาล่าสุด (+ รูปหลักฐานถ้ามี) ทีละตัว
 */
export function StaffFleaFill({
  customer,
  cats,
  onClose,
  onDone,
}: {
  customer: CustomerRecord;
  cats: CustomerRecord["cats"];
  onClose: () => void;
  onDone: () => void;
}) {
  const { config } = useConfig();
  const q = fleaQuestions(config);
  const [rows, setRows] = useState(() =>
    cats.map((c) => {
      const f = parseFleaInfo(c.stayInfo);
      return { cat: c, method: f.method || "", date: f.date || "", photos: [] as string[] };
    })
  );
  const [saving, setSaving] = useState(false);
  const set = (i: number, patch: Partial<(typeof rows)[number]>) =>
    setRows((prev) => prev.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  const save = async () => {
    const todo = rows.filter((r) => r.method || r.date);
    if (todo.length === 0) return toast("เลือกวิธีและวันที่ให้ยาก่อนนะคะ", "error");
    const bad = todo.find((r) => !r.method || !r.date);
    if (bad) return toast(`${bad.cat.name}: เลือกทั้งวิธีและวันที่ให้ยานะคะ`, "error");
    setSaving(true);
    try {
      for (const r of todo) {
        const res = await fetch("/api/admin/intake-fill", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "flea", customerId: customer.id, catId: r.cat.id, method: r.method, date: r.date, photos: r.photos }),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(`${r.cat.name}: ${d.error === "date" ? "วันที่ต้องไม่เกินวันนี้" : d.error || "บันทึกไม่สำเร็จ"}`);
      }
      toast("บันทึกยาเห็บหมัดแทนลูกค้าแล้ว", "success");
      onDone();
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : "บันทึกไม่สำเร็จ", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-2 rounded-petflow-sm border border-dashed border-latte/60 bg-honey/10 p-3">
      <p className="text-xs font-extrabold text-petflow-chocolate">อัปเดตยาเห็บหมัดแทนลูกค้า</p>
      {rows.map((r, i) => (
        <div key={r.cat.id} className="mt-2">
          {rows.length > 1 && <p className="text-[11px] font-bold text-brown-soft">{r.cat.name}</p>}
          <div className="mt-1 flex flex-wrap gap-1.5">
            {q.methods.map((o) => (
              <button
                key={o.key}
                type="button"
                onClick={() => set(i, { method: o.key })}
                aria-pressed={r.method === o.key}
                className={`min-h-[36px] rounded-full px-3 text-[11px] font-bold ${
                  r.method === o.key ? "bg-latte-deep text-white" : "bg-paper text-brown-soft"
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
          <label className="mt-1.5 flex items-center gap-2 text-[11px] font-bold text-brown-soft">
            ให้ยาล่าสุด
            <input
              type="date"
              max={todayTh()}
              value={r.date}
              onChange={(e) => set(i, { date: e.target.value })}
              className="min-h-[36px] rounded-petflow-sm border border-petflow-line bg-paper px-2 text-xs"
            />
          </label>
          <label className="mt-1.5 flex min-h-[36px] cursor-pointer items-center gap-1 text-[11px] font-bold text-latte-deep underline">
            <Icon name="image" size={13} />
            {r.photos.length ? `แนบรูปแล้ว ${r.photos.length} รูป` : "แนบรูปหลักฐาน (ถ้ามี)"}
            <input
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={async (e) => {
                const files = Array.from(e.target.files || []).slice(0, 3);
                e.target.value = "";
                const urls: string[] = [];
                for (const f of files) urls.push(await toJpegDataUrl(f).catch(() => ""));
                set(i, { photos: urls.filter(Boolean) });
              }}
            />
          </label>
        </div>
      ))}
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[40px] flex-1 rounded-petflow-sm bg-paper text-xs font-bold text-brown-soft"
        >
          ยกเลิก
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={save}
          className="min-h-[40px] flex-1 rounded-petflow-sm bg-latte-deep text-xs font-extrabold text-white disabled:opacity-50"
        >
          {saving ? "กำลังบันทึก…" : "บันทึกแทนลูกค้า"}
        </button>
      </div>
    </div>
  );
}
