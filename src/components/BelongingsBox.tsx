"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { toast } from "@/components/Toast";
import { toJpegDataUrl } from "@/lib/image-convert";
import { stayRange, type HouseLike } from "@/lib/stay-notes-shared";
import {
  belongingsFor,
  hasBelongings,
  type BelongingsEntry,
} from "@/lib/belongings-shared";

/**
 * ของฝากลูกค้า บนการ์ดนัด (ทั้งบ้าน ไม่ใช่รายตัว)
 * 1) ยังไม่มี → ปุ่ม "ถ่ายรูปของฝาก" แตะเดียวเปิดกล้อง ถ่ายแล้วบันทึกเลย
 * 2) มีแล้ว ยังไม่คืน → กล่องส้ม รูปอยู่บนสุด + ปุ่ม "คืนครบแล้ว"
 * 3) คืนแล้ว → บรรทัดเขียว (แตะยกเลิกได้)
 * การ์ดทุกใบใช้ข้อมูลชุดเดียวกัน โหลดครั้งเดียว
 */

const EVT = "belongings-changed";
let cache: BelongingsEntry[] | null = null;
let loading: Promise<BelongingsEntry[]> | null = null;

function loadAll(force = false): Promise<BelongingsEntry[]> {
  if (cache && !force) return Promise.resolve(cache);
  if (loading && !force) return loading;
  loading = fetch("/api/admin/belongings")
    .then((r) => (r.ok ? r.json() : { entries: [] }))
    .then((d) => (cache = Array.isArray(d.entries) ? d.entries : []))
    .catch(() => (cache = cache || []))
    .finally(() => {
      loading = null;
    }) as Promise<BelongingsEntry[]>;
  return loading;
}

function setAll(entries: BelongingsEntry[]) {
  cache = entries;
  window.dispatchEvent(new CustomEvent(EVT));
}

/** รายการของฝากทั้งหมด (ใช้ทำป้ายบนการ์ด) — อัปเดตเองเมื่อการ์ดใบไหนบันทึก */
export function useBelongings(enabled = true) {
  const [entries, setEntries] = useState<BelongingsEntry[] | null>(cache);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    loadAll().then((e) => alive && setEntries(e));
    const on = () => setEntries(cache ? [...cache] : []);
    window.addEventListener(EVT, on);
    return () => {
      alive = false;
      window.removeEventListener(EVT, on);
    };
  }, [enabled]);
  return entries;
}

export function BelongingsBox({
  group,
  today,
  chips,
}: {
  group: (HouseLike & { catName?: string })[];
  today: string;
  chips: string[];
}) {
  const all = useBelongings();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  if (!all) return null;

  const b = group[0];
  const ids = group.map((x) => x.id);
  const entry = belongingsFor(all, ids);
  const { from, to } = stayRange(group);
  const endDay = to || from;
  const dueToday = !!endDay && endDay <= today;
  const catNames = Array.from(new Set(group.map((x) => x.catName).filter(Boolean))).join(", ");

  const post = async (payload: Record<string, unknown>, ok?: string) => {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/belongings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ids: Array.from(new Set([...(entry?.ids || []), ...ids])),
          customerName: b.customerName,
          catNames,
          service: b.service,
          from,
          to,
          ...payload,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || "");
      setAll(d.entries || []);
      if (ok) toast(ok, "success");
      return true;
    } catch (e) {
      toast((e as Error).message || "บันทึกไม่สำเร็จ ลองใหม่อีกครั้งนะคะ", "error");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const onPick = async (file?: File | null) => {
    if (!file) return;
    try {
      const photo = await toJpegDataUrl(file, 1400);
      await post({ photo }, "บันทึกรูปของฝากแล้ว");
    } catch (e) {
      toast((e as Error).message || "เปิดรูปไม่ได้", "error");
    }
    if (fileRef.current) fileRef.current.value = "";
  };

  const picker = (
    <input
      ref={fileRef}
      type="file"
      accept="image/*"
      className="hidden"
      onChange={(e) => onPick(e.target.files?.[0])}
    />
  );

  if (!hasBelongings(entry)) {
    return (
      <div className="mt-2">
        {picker}
        <button
          type="button"
          disabled={busy}
          onClick={() => fileRef.current?.click()}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-latte/15 px-3 py-1 text-[11px] font-bold text-brown disabled:opacity-60"
        >
          <Icon name="image" size={13} strokeWidth={2.2} />
          {busy ? "กำลังบันทึก…" : "ถ่ายรูปของฝาก (หวี ของเล่น ฯลฯ)"}
        </button>
      </div>
    );
  }

  const e = entry!;
  if (e.returnedAt) {
    return (
      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-bold text-ok">
        <Icon name="check" size={13} strokeWidth={2.4} />
        <span>คืนของฝากครบแล้ว</span>
        <button
          type="button"
          disabled={busy}
          onClick={() => post({ action: "return", undo: true }, "ยกเลิกแล้ว — ยังไม่คืน")}
          className="rounded-full px-2 py-1 text-[11px] font-bold text-brown-soft underline"
        >
          ยกเลิก
        </button>
      </div>
    );
  }

  const toggleItem = (it: string) => {
    const items = e.items.includes(it) ? e.items.filter((x) => x !== it) : [...e.items, it];
    post({ items });
  };

  return (
    <div className="mt-2 rounded-petflow-sm border border-wait/40 bg-wait/10 p-2.5">
      {picker}
      <p className="flex items-center gap-1 text-[11px] font-extrabold text-wait">
        <Icon name="bag" size={13} strokeWidth={2.2} />
        ของฝากบ้านนี้ · ยังไม่คืน
      </p>
      {e.photos.length > 0 && (
        <div className="mt-1.5 flex gap-1.5 overflow-x-auto">
          {e.photos.map((p) => (
            <div key={p} className="relative shrink-0">
              <a href={p} target="_blank" rel="noreferrer" className="block">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p} alt="ของฝาก" className="h-28 w-28 rounded-petflow-sm object-cover ring-1 ring-wait/30" />
              </a>
              <button
                type="button"
                disabled={busy}
                aria-label="ลบรูปนี้"
                title="ลบรูปนี้"
                onClick={() => {
                  if (!confirm("ลบรูปของฝากรูปนี้?")) return;
                  post({ removePhoto: p }, "ลบรูปแล้ว");
                }}
                className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white disabled:opacity-50"
              >
                <Icon name="x" size={14} strokeWidth={2.6} />
              </button>
            </div>
          ))}
        </div>
      )}
      {chips.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {Array.from(new Set([...chips, ...e.items])).map((it) => {
            const on = e.items.includes(it);
            return (
              <button
                key={it}
                type="button"
                disabled={busy}
                onClick={() => toggleItem(it)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                  on ? "bg-wait text-white" : "bg-white/70 text-brown-soft ring-1 ring-petflow-line"
                }`}
              >
                {on ? "✓ " : ""}
                {it}
              </button>
            );
          })}
        </div>
      )}
      {editing ? (
        <div className="mt-1.5">
          <textarea
            value={draft}
            onChange={(ev) => setDraft(ev.target.value)}
            rows={2}
            autoFocus
            placeholder="เช่น ผ้าห่มลายแมวสีฟ้า 1 ผืน"
            className="w-full rounded-petflow-sm border border-petflow-line bg-white px-2.5 py-2 text-sm text-petflow-chocolate outline-none"
          />
          <div className="mt-1 flex justify-end gap-2">
            <button type="button" onClick={() => setEditing(false)} className="px-3 py-1.5 text-xs font-bold text-brown-soft">
              ยกเลิก
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                if (await post({ text: draft })) setEditing(false);
              }}
              className="rounded-full bg-petflow-chocolate px-4 py-1.5 text-xs font-bold text-white disabled:opacity-60"
            >
              บันทึก
            </button>
          </div>
        </div>
      ) : (
        e.text && <p className="mt-1.5 whitespace-pre-wrap break-words text-[12px] font-bold text-petflow-chocolate">{e.text}</p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => post({ action: "return" }, "คืนของครบแล้ว")}
          className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-xs font-extrabold text-white disabled:opacity-60 ${
            dueToday ? "bg-ok" : "bg-ok/80"
          }`}
        >
          <Icon name="check" size={15} strokeWidth={2.6} />
          คืนครบแล้ว
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => fileRef.current?.click()}
          className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-white/70 px-3 text-[11px] font-bold text-brown"
        >
          <Icon name="plus" size={12} strokeWidth={2.4} />
          รูป
        </button>
        {!editing && (
          <button
            type="button"
            onClick={() => {
              setDraft(e.text || "");
              setEditing(true);
            }}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-white/70 px-3 text-[11px] font-bold text-brown"
          >
            <Icon name="edit" size={12} />
            {e.text ? "แก้ข้อความ" : "พิมพ์เพิ่ม"}
          </button>
        )}
      </div>
    </div>
  );
}
