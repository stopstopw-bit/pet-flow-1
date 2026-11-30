"use client";

import { useCallback, useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { toast } from "@/components/Toast";
import {
  houseKeyOf,
  pickStayNotes,
  stayNoteWhen,
  stayRange,
  type HouseLike,
  type StayNoteEntry,
} from "@/lib/stay-notes-shared";

const EVT = "stay-notes-changed";

/**
 * โน้ตบ้านต่อรอบ บนการ์ดนัด — ของทั้งบ้าน ไม่ใช่รายตัว
 * - รอบนี้: กดเขียน/แก้ได้ทันทีบนการ์ด
 * - รอบที่แล้ว: ถ้าบ้านนี้เคยมีโน้ต ขึ้นเป็นป้ายเตือนสีเหลืองให้เห็นก่อน
 */
export function StayNoteBox({ group }: { group: HouseLike[] }) {
  const b = group[0];
  const house = houseKeyOf(b);
  const [entries, setEntries] = useState<StayNoteEntry[] | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    fetch(`/api/admin/stay-notes?house=${encodeURIComponent(house)}`)
      .then((r) => (r.ok ? r.json() : { entries: [] }))
      .then((d) => setEntries(Array.isArray(d.entries) ? d.entries : []))
      .catch(() => setEntries([]));
  }, [house]);

  useEffect(() => {
    load();
    // การ์ดอื่นของบ้านเดียวกัน (เช่น วันเข้า/วันออก) บันทึกแล้ว → โหลดใหม่ให้ตรงกัน
    const onChange = (e: Event) => {
      if ((e as CustomEvent<string>).detail === house) load();
    };
    window.addEventListener(EVT, onChange);
    return () => window.removeEventListener(EVT, onChange);
  }, [house, load]);

  if (!entries) return null;
  const { current, previous } = pickStayNotes(entries, group);

  const save = async () => {
    setSaving(true);
    const { from, to } = stayRange(group);
    try {
      const res = await fetch("/api/admin/stay-notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          house,
          ids: Array.from(new Set([...(current?.ids || []), ...group.map((x) => x.id)])),
          from,
          to,
          service: b.service,
          text: draft,
        }),
      });
      if (!res.ok) throw new Error();
      const d = await res.json();
      setEntries(d.entries || []);
      setEditing(false);
      window.dispatchEvent(new CustomEvent(EVT, { detail: house }));
      toast(draft.trim() ? "บันทึกโน้ตรอบนี้แล้ว" : "ลบโน้ตรอบนี้แล้ว", "success");
    } catch {
      toast("บันทึกโน้ตไม่สำเร็จ ลองใหม่อีกครั้งนะคะ", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-2 space-y-1.5">
      {previous && (
        <div className="rounded-petflow-sm bg-honey/25 px-2.5 py-2 text-[12px] text-petflow-chocolate ring-1 ring-honey-deep/40">
          <p className="flex items-center gap-1 text-[11px] font-extrabold text-wait">
            <Icon name="alert" size={13} strokeWidth={2.2} />
            โน้ตบ้านนี้รอบที่แล้ว · {stayNoteWhen(previous)}
          </p>
          <p className="mt-0.5 whitespace-pre-wrap break-words font-bold">{previous.text}</p>
        </div>
      )}
      {editing ? (
        <div className="rounded-petflow-sm bg-latte/15 p-2">
          <p className="mb-1 text-[11px] font-extrabold text-brown">โน้ตบ้านนี้ · เฉพาะรอบนี้</p>
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={3}
            autoFocus
            placeholder="เช่น รอบนี้ขอรูปทุกเย็น / ฝากของเล่นมา 2 ชิ้น"
            className="w-full rounded-petflow-sm border border-petflow-line bg-white px-2.5 py-2 text-sm text-petflow-chocolate outline-none focus:border-latte-deep"
          />
          <div className="mt-1.5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="rounded-full px-3 py-1.5 text-xs font-bold text-brown-soft"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={save}
              className="rounded-full bg-petflow-chocolate px-4 py-1.5 text-xs font-bold text-white disabled:opacity-60"
            >
              {saving ? "กำลังบันทึก…" : "บันทึก"}
            </button>
          </div>
        </div>
      ) : current ? (
        <button
          type="button"
          onClick={() => {
            setDraft(current.text);
            setEditing(true);
          }}
          className="block w-full rounded-petflow-sm bg-latte/15 px-2.5 py-2 text-left text-[12px] text-petflow-chocolate"
        >
          <span className="flex items-center gap-1 text-[11px] font-extrabold text-brown">
            <Icon name="edit" size={12} />
            โน้ตบ้านนี้รอบนี้ · แตะเพื่อแก้
          </span>
          <span className="mt-0.5 block whitespace-pre-wrap break-words font-bold">{current.text}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => {
            setDraft("");
            setEditing(true);
          }}
          className="inline-flex items-center gap-1 rounded-full bg-latte/15 px-3 py-1 text-[11px] font-bold text-brown"
        >
          <Icon name="plus" size={12} strokeWidth={2.4} />
          โน้ตบ้านนี้รอบนี้
        </button>
      )}
    </div>
  );
}
