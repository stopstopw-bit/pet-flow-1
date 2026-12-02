"use client";

import { useMemo, useState } from "react";
import { Icon } from "@/components/Icon";
import { assignStays, freeUnitsForRange, type BoardBooking, type BoardRoomType } from "@/lib/room-board";

/**
 * ย้ายห้องเองจากผังห้อง — แตะห้องที่มีน้อง แล้วเลือกเลขห้องใหม่ (ห้องแบบเดียวกันที่ว่างตลอดช่วงพัก)
 * เลือกเฉพาะบางตัว = แยกห้อง (ตัวที่เหลือปักหมุดห้องเดิมไว้ ไม่ให้ระบบจับกลับมารวม)
 * บันทึก = ปักเลขห้องให้นัด (roomUnit) ระบบไม่ย้ายเองทีหลัง
 */
export function RoomMoveSheet({
  typeId,
  typeName,
  unit,
  cats,
  rooms,
  bookings,
  onClose,
  onEdit,
  onSaved,
}: {
  typeId: string;
  typeName: string;
  unit: number;
  /** น้องที่อยู่ห้องนี้วันนั้น */
  cats: BoardBooking[];
  rooms: BoardRoomType[];
  /** นัดห้องพักทั้งหมดที่ยังไม่ยกเลิก */
  bookings: BoardBooking[];
  onClose: () => void;
  onEdit: () => void;
  onSaved: () => void;
}) {
  // นัดที่ย้ายห้องกลางทางอยู่แล้ว ย้ายจากตรงนี้ไม่ได้ (ต้องแก้ในหน้าแก้ไขนัด)
  const movable = cats.filter((c) => !c.roomSegments?.length);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(movable.map((c) => c.id)));
  const [saving, setSaving] = useState(false);
  const chosen = movable.filter((c) => picked.has(c.id));

  const free = useMemo(() => {
    if (chosen.length === 0) return [];
    const ci = chosen.map((c) => c.checkin || "").filter(Boolean).sort()[0];
    const co = chosen.map((c) => c.checkout || c.checkin || "").sort().pop() || ci;
    if (!ci) return [];
    const ids = new Set(chosen.map((c) => c.id));
    return freeUnitsForRange(rooms, bookings.filter((b) => !ids.has(b.id)), typeId, ci, co).filter((u) => u !== unit);
  }, [chosen, rooms, bookings, typeId, unit]);

  const move = async (to: number) => {
    if (saving) return;
    setSaving(true);
    try {
      const calls: { id: string; roomUnit: number }[] = chosen.map((c) => ({ id: c.id, roomUnit: to }));
      // ตัวที่ไม่ได้ย้าย ปักหมุดห้องเดิมไว้ ไม่งั้นผังห้องจะจับไปอยู่กับตัวที่ย้ายไป
      const stay = cats.filter((c) => !picked.has(c.id) && !c.roomUnit && !c.roomSegments?.length);
      if (stay.length > 0) {
        const { assign } = assignStays(rooms, bookings);
        for (const c of stay) {
          const cur = assign.get(c.id)?.units[0];
          if (cur && cur.typeId === typeId) calls.push({ id: c.id, roomUnit: cur.unit });
        }
      }
      const ok = await Promise.all(
        calls.map((x) =>
          fetch("/api/bookings", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: x.id, action: "update", roomUnit: x.roomUnit }),
          }).then((r) => r.ok)
        )
      );
      if (ok.every(Boolean)) onSaved();
      else alert("ย้ายห้องบางตัวไม่สำเร็จ ลองอีกครั้ง");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-catcha-chocolate/40 backdrop-blur-[2px] sm:items-center sm:p-4" onClick={onClose}>
      <div
        className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-card p-5 pb-8 shadow-xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <p className="text-base font-extrabold text-catcha-chocolate">
            ย้ายห้อง · {typeName} #{unit}
          </p>
          <button type="button" onClick={onClose} aria-label="ปิด" className="rounded-full p-2 text-brown-soft hover:bg-paper">
            <Icon name="x" size={18} />
          </button>
        </div>

        {movable.length > 1 && <p className="mb-1.5 text-xs font-bold text-brown-soft">ย้ายตัวไหน (เลือกบางตัว = แยกห้อง)</p>}
        <div className="mb-3 flex flex-wrap gap-1.5">
          {movable.map((c) => {
            const on = picked.has(c.id);
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                disabled={movable.length === 1}
                onClick={() =>
                  setPicked((s) => {
                    const n = new Set(s);
                    if (n.has(c.id)) n.delete(c.id);
                    else n.add(c.id);
                    return n;
                  })
                }
                className={`flex min-h-[40px] items-center gap-1 rounded-full px-3.5 text-xs font-bold ${
                  on ? "bg-catcha-chocolate text-card" : "bg-card text-brown-soft ring-1 ring-catcha-line"
                }`}
              >
                {on && <Icon name="check" size={14} />}
                {c.catName}
                <span className="font-normal opacity-70">· ถึง {c.checkout || "-"}</span>
              </button>
            );
          })}
        </div>
        {cats.length > movable.length && (
          <p className="mb-3 text-[11px] text-brown-faint">
            {cats.filter((c) => c.roomSegments?.length).map((c) => c.catName).join(", ")} ย้ายห้องกลางทางอยู่ แก้ได้ในหน้าแก้ไขนัด
          </p>
        )}

        <p className="mb-1.5 text-xs font-bold text-brown-soft">ไปห้อง (ว่างตลอดช่วงพัก)</p>
        {chosen.length === 0 ? (
          <p className="text-xs text-brown-faint">เลือกน้องที่จะย้ายก่อน</p>
        ) : free.length === 0 ? (
          <p className="rounded-xl bg-paper px-3 py-2 text-xs text-brown-soft">ไม่มี {typeName} ห้องอื่นที่ว่างตลอดช่วงนี้ ลองย้ายน้องตัวอื่นออกก่อน หรือเปลี่ยนประเภทห้องในหน้าแก้ไขนัด</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {free.map((u) => (
              <button
                key={u}
                type="button"
                disabled={saving}
                onClick={() => move(u)}
                className="min-h-[44px] min-w-[64px] rounded-full bg-honey/30 px-4 text-sm font-extrabold text-catcha-chocolate ring-1 ring-honey hover:bg-honey/50 disabled:opacity-50"
              >
                #{u}
              </button>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={onEdit}
          className="mt-5 flex h-11 w-full items-center justify-center gap-1.5 rounded-full text-sm font-bold text-brown-soft ring-1 ring-catcha-line hover:bg-paper"
        >
          <Icon name="edit" size={15} />
          เปิดหน้าแก้ไขนัด
        </button>
      </div>
    </div>
  );
}
