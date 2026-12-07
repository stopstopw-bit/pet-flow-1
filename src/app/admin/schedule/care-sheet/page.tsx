"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Icon } from "@/components/Icon";
import { EmptyState } from "@/components/ui";
import { toast } from "@/components/Toast";
import { useConfig } from "@/components/ConfigProvider";
import {
  CARE_KEYWORD_DEFAULTS,
  CARE_SHEET_DEFAULTS,
  resolveCareSheet,
  stayDays,
  type CareCol,
  type CareKeywordRule,
  type CareSheet,
  type CareSheetCat,
  type CareSheetConfig,
  type CareSheetSection,
  type ResolvedCareSheet,
} from "@/lib/care-sheet";

/**
 * หลังบ้าน › ตารางนัด › พิมพ์เช็กลิสต์ดูแล
 * ยกจาก Catcha #328/#334 · ร้านต้องเปิดเองที่ ตั้งค่า › อัตโนมัติ (automation.careSheet)
 * 1 ใบ A4 = 1 บ้านที่พักอยู่ · ย่อคำตอบลูกค้า (อาหาร การดูแล สุขภาพ) + ตารางติ๊ก มื้ออาหาร / อึ / ฉี่ ทุกวันที่พัก
 * โครงตาราง (มื้อ เวลา รอบขับถ่าย ช่องเพิ่ม ข้อความท้ายใบ) ร้านตั้งเองได้ที่ "ตั้งค่าแบบฟอร์ม" — เก็บใน site_config.careSheetLayout
 * ข้อความในกล่องสรุปแก้ได้บนหน้าจอก่อนพิมพ์ (ไม่บันทึก)
 */

const TH_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const dayMonth = (iso: string) => {
  const d = new Date(`${iso}T12:00:00`);
  return `${d.getDate()} ${TH_MONTHS[d.getMonth()]}`;
};
const thaiYear = (iso: string) => new Date(`${iso}T12:00:00`).getFullYear() + 543;
function rangeText(a: string, b: string) {
  if (a === b) return `${dayMonth(a)} ${thaiYear(a)}`;
  const sameYear = thaiYear(a) === thaiYear(b);
  return `${dayMonth(a)}${sameYear ? "" : ` ${thaiYear(a)}`} ถึง ${dayMonth(b)} ${thaiYear(b)}`;
}
function bangkokToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
}

/** สีกลุ่มคอลัมน์ต่อตัว (วนซ้ำ) — โทนเดียวกับใบที่ร้านทำเอง */
const CAT_TONES = ["#E4EFDA", "#DDE9F3", "#F6E1E4", "#EDE6F5", "#F3EAD8"];
const SECTION_TONES = ["#FBF1DA", "#EEEDF3", "#E9F0E4", "#F6E9E2"];

type Col = { key: string; top: string; bottom: string };
type Group = { label: string; tone: string; cols: Col[] };

function buildGroups(sheet: CareSheet, cfg: ResolvedCareSheet): Group[] {
  const groups: Group[] = [];
  const asCols = (p: string, list: CareCol[]): Col[] =>
    list.map((m, i) => ({ key: `${p}k${i}`, top: m.time || "", bottom: m.label }));
  const toilet = (p: string): Col[] => {
    const out: Col[] = [];
    const types = [cfg.trackPoop ? "อึ" : "", cfg.trackPee ? "ฉี่" : ""].filter(Boolean);
    const slots = cfg.toiletSlots.length ? cfg.toiletSlots : [""];
    for (const s of slots) for (const t of types) out.push({ key: `${p}${t}${s}`, top: t, bottom: s });
    return out;
  };
  const multi = sheet.cats.length > 1;
  if (sheet.shared.length)
    groups.push({ label: multi ? `อาหารของทั้ง ${sheet.cats.length} ตัว` : "อาหาร", tone: "#FBEBC9", cols: asCols("h", sheet.shared) });
  sheet.cats.forEach((c, i) => {
    const p = `c${i}`;
    const cols: Col[] = [...asCols(p, c.cols), ...toilet(p)];
    if (cols.length) groups.push({ label: multi ? c.name : "ดูแล / ขับถ่าย", tone: CAT_TONES[i % CAT_TONES.length], cols });
  });
  return groups;
}

const Box = () => (
  <span className="inline-block h-[13px] w-[13px] rounded-[2px] border border-[#8a7f72] bg-white align-middle" />
);

function Editable({ text, className = "" }: { text: string; className?: string }) {
  return (
    <span
      contentEditable
      suppressContentEditableWarning
      className={`rounded outline-none focus:bg-honey/30 ${className}`}
    >
      {text}
    </span>
  );
}

/** หลายตัว: หัวข้อที่ตอบเหมือนกันทุกตัวรวมเป็นกล่องเดียว ("อาหารของทั้ง 3 ตัว") ที่เหลือแยกกล่องรายตัว */
function multiBoxes(cats: CareSheetCat[]): { title: string; lines: string[] }[] {
  const text = (s?: CareSheetSection) => (s ? s.lines.join(" | ") : "");
  const titles = Array.from(new Set(cats.flatMap((c) => c.sections.map((s) => s.title))));
  const common = titles.filter((t) => {
    const all = cats.map((c) => text(c.sections.find((s) => s.title === t)));
    return all[0] && all.every((x) => x === all[0]);
  });
  const out: { title: string; lines: string[] }[] = common.map((t) => ({
    title: `${t}ของทั้ง ${cats.length} ตัว`,
    lines: [text(cats[0].sections.find((s) => s.title === t))],
  }));
  for (const c of cats) {
    const rest = c.sections.filter((s) => !common.includes(s.title));
    if (rest.length) out.push({ title: c.name, lines: rest.map((s) => `${s.title}: ${text(s)}`) });
  }
  return out;
}

function SummaryBoxes({ sheet }: { sheet: CareSheet }) {
  const multi = sheet.cats.length > 1;
  // AI ย่อแล้ว → ใช้หัวข้อที่ AI จัดให้
  const boxes: { title: string; lines: string[] }[] = sheet.aiSummary
    ? sheet.aiSummary
    : multi
      ? multiBoxes(sheet.cats)
      : sheet.cats[0]?.sections.map((s) => ({ title: s.title, lines: [s.lines.join(" | ")] })) || [];
  return (
    <div className="mt-2 space-y-1.5">
      {boxes.map((b, i) => (
        <div key={`${b.title}-${i}`} className="rounded-md px-3 py-1.5" style={{ background: SECTION_TONES[i % SECTION_TONES.length] }}>
          <p className="text-[11.5px] font-extrabold text-[#3d342b]">
            <Editable text={b.title} />
          </p>
          {b.lines.map((l, j) => (
            <p key={j} className="text-[11px] leading-[1.55] text-[#4a4038]">
              <Editable text={l} />
            </p>
          ))}
        </div>
      ))}
    </div>
  );
}

function SheetPage({ sheet, cfg, shop }: { sheet: CareSheet; cfg: ResolvedCareSheet; shop: string }) {
  const days = stayDays(sheet.checkin, sheet.checkout);
  const groups = buildGroups(sheet, cfg);
  const cols = groups.flatMap((g) => g.cols);
  const photos = cfg.showPhotos ? sheet.cats.filter((c) => c.photo) : [];
  const groomOn = sheet.groomItems.length > 0;
  return (
    <div className="care-page mx-auto w-[794px] bg-white px-[40px] pb-[32px] pt-[30px] text-[#333] shadow-petflow-sm print:shadow-none print:[print-color-adjust:exact]">
      {/* หัวใบ */}
      <div className="flex items-start justify-between gap-4 rounded-lg bg-[#FBF3DC] px-5 py-4">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-[#5b4e42]">{shop}</p>
          <h2 className="mt-1 text-[26px] font-extrabold leading-tight text-[#2f2721]">
            {sheet.cats.map((c) => c.name).join(" / ")}
          </h2>
          <p className="mt-1 text-[12.5px] text-[#5b4e42]">
            {rangeText(sheet.checkin, sheet.checkout)} | {sheet.customerName}
            {sheet.pickupTime ? ` | ส่ง ${sheet.pickupTime} น.` : " | ยังไม่ระบุเวลาส่ง"}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          {sheet.room && (
            <span className="rounded bg-[#F8E3A3] px-3 py-1 text-[12px] font-bold text-[#4a3d2f]">{sheet.room}</span>
          )}
          {photos.length > 0 && (
            <div className="flex gap-2">
              {photos.slice(0, 4).map((c) => (
                <figure key={c.name} className="w-[72px] text-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={c.photo} alt={c.name} className="h-[72px] w-[72px] rounded border border-[#e5dccb] object-cover" />
                  <figcaption className="mt-0.5 truncate text-[10px] font-bold text-[#4a4038]">{c.name}</figcaption>
                </figure>
              ))}
            </div>
          )}
        </div>
      </div>

      {sheet.alerts.length > 0 && (
        <div className="mt-2 rounded-md bg-[#FBE7A1] px-3 py-2">
          {sheet.alerts.map((a, i) => (
            <p key={i} className="text-[11.5px] font-bold leading-[1.55] text-[#3d342b]">
              <Editable text={a} />
            </p>
          ))}
        </div>
      )}

      {cfg.showSummary && <SummaryBoxes sheet={sheet} />}

      {/* ตารางติ๊ก */}
      <h3 className="mt-4 text-[15px] font-extrabold text-[#2f2721]">{cfg.title}</h3>
      <p className="text-[10.5px] text-[#6b5f53]">ติ๊กเมื่อทำเสร็จ หรือเมื่อพบอึหรือฉี่ของน้องในรอบนั้น</p>
      <table className="mt-1.5 w-full table-fixed border-collapse text-center text-[10px] text-[#3d342b]">
        <colgroup>
          <col style={{ width: 64 }} />
          {cols.map((c) => (
            <col key={c.key} />
          ))}
        </colgroup>
        <thead>
          <tr>
            <th rowSpan={2} className="border border-[#cfc6b8] bg-[#F4EEE3] text-[11px] font-bold">
              วันที่
            </th>
            {groups.map((g, i) => (
              <th key={i} colSpan={g.cols.length} className="border border-[#cfc6b8] py-1 text-[11px] font-bold" style={{ background: g.tone }}>
                {g.label}
              </th>
            ))}
          </tr>
          <tr>
            {groups.flatMap((g) =>
              g.cols.map((c) => (
                <th key={c.key} className="border border-[#cfc6b8] px-0.5 py-1 font-semibold leading-tight" style={{ background: g.tone }}>
                  {c.top && <span className="block text-[9.5px]">{c.top}</span>}
                  <span className="block">{c.bottom}</span>
                </th>
              ))
            )}
          </tr>
        </thead>
        <tbody>
          {days.map((d, i) => (
            <tr key={d}>
              <td className="whitespace-nowrap border border-[#cfc6b8] bg-[#FAF7F1] py-[5px] text-[10.5px] font-semibold">
                {dayMonth(d)}
                {i === 0 && days.length > 1 ? <span className="block text-[9px] font-normal">(เข้า)</span> : null}
                {i === days.length - 1 && days.length > 1 ? <span className="block text-[9px] font-normal">(กลับ)</span> : null}
              </td>
              {cols.map((c) => (
                <td key={c.key} className="border border-[#cfc6b8] py-[5px]">
                  <Box />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      {sheet.bathDate && (
        <div className="mt-2 flex items-center gap-3 rounded-md border border-[#e9cf73] bg-[#FBEBA9] px-3 py-1.5 text-[12px] font-bold text-[#3d342b]">
          <Box />
          <span>{dayMonth(sheet.bathDate)}</span>
          <span className="font-semibold">อาบน้ำก่อนกลับบ้าน</span>
        </div>
      )}

      {groomOn && (
        <div className="mt-3">
          <div className="flex items-end justify-between">
            <p className="text-[12px] font-extrabold text-[#2f2721]">ดูแลขนและตา</p>
            <p className="text-[9.5px] text-[#6b5f53]">แต่ละวันติ๊ก: {sheet.groomItems.join(" · ")}</p>
          </div>
          <table className="mt-1 w-full table-fixed border-collapse text-center text-[9.5px] text-[#3d342b]">
            <colgroup>
              <col style={{ width: 64 }} />
            </colgroup>
            <thead>
              <tr>
                <th className="border border-[#d8cfe3] bg-[#EEE8F5] py-0.5">ชื่อน้อง</th>
                {days.map((d) => (
                  <th key={d} className="border border-[#d8cfe3] bg-[#EEE8F5] py-0.5 font-semibold">
                    {dayMonth(d)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sheet.cats.map((c) => (
                <tr key={c.name}>
                  <td className="truncate border border-[#d8cfe3] bg-[#F7F4FA] px-1 py-[3px] font-semibold">{c.name}</td>
                  {days.map((d) => (
                    <td key={d} className="border border-[#d8cfe3] py-[3px]">
                      <span className="inline-flex gap-[3px]">
                        {sheet.groomItems.map((g) => (
                          <Box key={g} />
                        ))}
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {cfg.noteLines > 0 && (
        <div className="mt-3">
          <p className="text-[12px] font-extrabold text-[#2f2721]">
            บันทึกเพิ่มเติม <span className="text-[10px] font-normal text-[#6b5f53]">ระบุวันที่และชื่อน้อง</span>
          </p>
          {Array.from({ length: cfg.noteLines }).map((_, i) => (
            <div key={i} className="mt-5 border-b border-[#cfc6b8]" />
          ))}
        </div>
      )}

      {cfg.footer.trim() && <p className="mt-3 text-[10.5px] text-[#6b5f53]">{cfg.footer}</p>}
    </div>
  );
}

/** ปรับช่องของใบนี้ก่อนพิมพ์ (ไม่บันทึก) — ลบช่องที่ไม่ใช้ / เพิ่มช่องที่ลูกค้าขอเพิ่ม */
function ColumnEditor({ sheet, onChange }: { sheet: CareSheet; onChange: (s: CareSheet) => void }) {
  const [draft, setDraft] = useState<Record<string, string>>({});
  const rows: { id: string; title: string; cols: CareCol[]; set: (c: CareCol[]) => void }[] = [];
  if (sheet.shared.length)
    rows.push({ id: "shared", title: "อาหารรวม", cols: sheet.shared, set: (c) => onChange({ ...sheet, shared: c }) });
  sheet.cats.forEach((cat, i) =>
    rows.push({
      id: `c${i}`,
      title: cat.name,
      cols: cat.cols,
      set: (c) => onChange({ ...sheet, cats: sheet.cats.map((x, j) => (j === i ? { ...x, cols: c } : x)) }),
    })
  );
  rows.push({
    id: "groom",
    title: "ขน/ตา",
    cols: sheet.groomItems.map((g) => ({ label: g })),
    set: (c) => onChange({ ...sheet, groomItems: c.map((x) => x.label) }),
  });
  const addTo = (r: (typeof rows)[number]) => {
    const label = (draft[r.id] || "").trim();
    if (!label) return;
    r.set([...r.cols, { label }]);
    setDraft((d) => ({ ...d, [r.id]: "" }));
  };
  return (
    <div className="mx-auto mt-2 w-[794px] max-w-full space-y-1.5 rounded-petflow bg-card p-3 shadow-petflow-sm print:hidden">
      <p className="text-xs font-bold text-brown">ปรับช่องใบนี้ (ไม่บันทึก)</p>
      {rows.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center gap-1.5">
          <span className="w-20 shrink-0 truncate text-[11px] font-bold text-brown-soft">{r.title}</span>
          {r.cols.map((c, j) => (
            <span key={`${c.label}-${j}`} className="inline-flex items-center gap-1 rounded-full bg-paper px-2 py-0.5 text-[11px] text-brown">
              {c.time ? `${c.time} ` : ""}
              {c.label}
              <button type="button" aria-label={`ลบ ${c.label}`} onClick={() => r.set(r.cols.filter((_, k) => k !== j))} className="text-brown-soft">
                ×
              </button>
            </span>
          ))}
          <input
            value={draft[r.id] || ""}
            onChange={(e) => setDraft((d) => ({ ...d, [r.id]: e.target.value }))}
            onKeyDown={(e) => e.key === "Enter" && addTo(r)}
            placeholder="+ ช่อง"
            className="w-24 rounded-full border border-petflow-line bg-white px-2 py-0.5 text-[11px]"
          />
          {(draft[r.id] || "").trim() && (
            <button type="button" onClick={() => addTo(r)} className="text-[11px] font-bold text-latte-deep">
              เพิ่ม
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

/** แผงตั้งค่าแบบฟอร์ม — ร้านแก้เองได้ทุกช่อง บันทึกลง site_config.careSheetLayout */
function SettingsPanel({ value, onSaved }: { value: ResolvedCareSheet; onSaved: () => Promise<void> }) {
  const [f, setF] = useState(value);
  const [busy, setBusy] = useState(false);
  useEffect(() => setF(value), [value]);
  const set = <K extends keyof ResolvedCareSheet>(k: K, v: ResolvedCareSheet[K]) => setF((x) => ({ ...x, [k]: v }));
  const listText = (v: string[]) => v.join(", ");
  const parseList = (s: string) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);

  const save = async (next: CareSheetConfig) => {
    setBusy(true);
    try {
      const r = await fetch("/api/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ careSheetLayout: next }),
      });
      if (!r.ok) throw new Error();
      await onSaved();
      toast("บันทึกแบบฟอร์มแล้ว");
    } catch {
      toast("บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง", "error");
    } finally {
      setBusy(false);
    }
  };

  const input = "w-full rounded-xl border border-petflow-line bg-white px-3 py-2 text-sm text-brown";
  const Check = ({ k, label }: { k: "autoFromAnswers" | "mealsPerCat" | "trackPoop" | "trackPee" | "medColumn" | "showPhotos" | "showSummary"; label: string }) => (
    <label className="flex items-center gap-2 text-sm text-brown">
      <input type="checkbox" checked={f[k]} onChange={(e) => set(k, e.target.checked)} className="h-4 w-4 accent-[#bd3a6a]" />
      {label}
    </label>
  );

  return (
    <div className="space-y-4 rounded-petflow bg-card p-4 shadow-petflow-sm">
      <div>
        <p className="mb-1 text-xs font-bold text-brown-soft">ชื่อตาราง</p>
        <input className={input} value={f.title} onChange={(e) => set("title", e.target.value)} />
      </div>

      <div className="rounded-xl bg-paper p-3">
        <Check k="autoFromAnswers" label="จัดช่องตารางตามคำตอบลูกค้าแต่ละบ้าน (แนะนำ)" />
        <p className="mt-1 text-[11px] text-brown-soft">
          อ่านจากคำตอบว่ากินกี่มื้อ ช่วงไหน เม็ด/เปียก/บาร์ฟ/บุฟเฟต์ มียาไหม ขนม แล้วจัดช่องให้แต่ละบ้านต่างกัน ถ้าอ่านไม่ออกจะใช้มื้อมาตรฐานด้านล่าง
        </p>
      </div>

      <div>
        <p className="mb-1 text-xs font-bold text-brown-soft">มื้อมาตรฐาน + เวลา (เวลาของช่วงเช้า/เที่ยง/เย็น/ก่อนนอน ใช้จากตรงนี้)</p>
        <div className="space-y-2">
          {f.meals.map((m, i) => (
            <div key={i} className="flex gap-2">
              <input
                className={input}
                value={m.label}
                placeholder="เช่น มื้อเช้า / เม็ดบุฟเฟต์"
                onChange={(e) => set("meals", f.meals.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
              />
              <input
                className={`${input} max-w-[110px]`}
                value={m.time || ""}
                placeholder="08:00"
                onChange={(e) => set("meals", f.meals.map((x, j) => (j === i ? { ...x, time: e.target.value } : x)))}
              />
              <button
                type="button"
                aria-label="ลบมื้อ"
                onClick={() => set("meals", f.meals.filter((_, j) => j !== i))}
                className="shrink-0 rounded-xl px-2 text-brown-soft"
              >
                <span className="text-lg leading-none">×</span>
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => set("meals", [...f.meals, { label: "", time: "" }])}
            className="text-xs font-bold text-latte-deep"
          >
            + เพิ่มมื้อ
          </button>
        </div>
      </div>

      <div>
        <p className="mb-1 text-xs font-bold text-brown-soft">รอบเช็กขับถ่าย (คั่นด้วย ,)</p>
        <input className={input} value={listText(f.toiletSlots)} onChange={(e) => set("toiletSlots", parseList(e.target.value))} placeholder="เช้า, เย็น" />
        <div className="mt-2 flex flex-wrap gap-4">
          <Check k="trackPoop" label="ช่องอึ" />
          <Check k="trackPee" label="ช่องฉี่" />
        </div>
      </div>

      <div>
        <p className="mb-1 text-xs font-bold text-brown-soft">ช่องติ๊กเพิ่มให้ทุกตัวทุกบ้าน (คั่นด้วย ,)</p>
        <input className={input} value={listText(f.extraColumns)} onChange={(e) => set("extraColumns", parseList(e.target.value))} placeholder="เช่น หยอดหู, เช็ดหู" />
      </div>

      <div>
        <p className="mb-1 text-xs font-bold text-brown-soft">ตารางดูแลขนและตา</p>
        <select
          className={input}
          value={f.groomTable}
          onChange={(e) => set("groomTable", e.target.value as ResolvedCareSheet["groomTable"])}
        >
          <option value="auto">แสดงเฉพาะบ้านที่ลูกค้าขอ (เจอคำในรายการด้านล่าง)</option>
          <option value="always">แสดงทุกบ้าน</option>
          <option value="off">ไม่แสดง</option>
        </select>
        {f.groomTable === "always" && (
          <input className={`${input} mt-2`} value={listText(f.groomItems)} onChange={(e) => set("groomItems", parseList(e.target.value))} placeholder="หวีขน, เช็ดตา" />
        )}
      </div>

      <div>
        <p className="mb-1 text-xs font-bold text-brown-soft">ถ้าลูกค้าพูดถึงคำเหล่านี้ → เพิ่มช่องให้น้องตัวนั้น</p>
        <div className="space-y-2">
          {f.keywordRules.map((r, i) => (
            <div key={i} className="flex flex-wrap gap-2 sm:flex-nowrap">
              <input
                className={input}
                value={r.words}
                placeholder="คำที่เจอ เช่น หยอดหู, ยาหยอดหู"
                onChange={(e) => set("keywordRules", f.keywordRules.map((x, j) => (j === i ? { ...x, words: e.target.value } : x)))}
              />
              <input
                className={`${input} sm:max-w-[130px]`}
                value={r.label}
                placeholder="ชื่อช่อง"
                onChange={(e) => set("keywordRules", f.keywordRules.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
              />
              <select
                className={`${input} sm:max-w-[140px]`}
                value={r.target}
                onChange={(e) =>
                  set("keywordRules", f.keywordRules.map((x, j) => (j === i ? { ...x, target: e.target.value as CareKeywordRule["target"] } : x)))
                }
              >
                <option value="daily">ช่องรายวัน</option>
                <option value="groom">ตารางขน/ตา</option>
              </select>
              <button
                type="button"
                aria-label="ลบ"
                onClick={() => set("keywordRules", f.keywordRules.filter((_, j) => j !== i))}
                className="shrink-0 rounded-xl px-2 text-brown-soft"
              >
                <span className="text-lg leading-none">×</span>
              </button>
            </div>
          ))}
          <div className="flex gap-4">
            <button
              type="button"
              onClick={() => set("keywordRules", [...f.keywordRules, { words: "", label: "", target: "daily" }])}
              className="text-xs font-bold text-latte-deep"
            >
              + เพิ่มคำ
            </button>
            <button type="button" onClick={() => set("keywordRules", CARE_KEYWORD_DEFAULTS)} className="text-xs font-bold text-brown-soft">
              ใช้รายการเริ่มต้น
            </button>
          </div>
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <Check k="mealsPerCat" label="ช่องอาหารแยกรายตัวเสมอ (ปกติรวมเมื่อกินเหมือนกัน)" />
        <Check k="medColumn" label="ช่อง “ยา” ให้น้องที่ลูกค้าแจ้งว่ามียา" />
        <Check k="showPhotos" label="แสดงรูปน้อง" />
        <Check k="showSummary" label="แสดงสรุปคำตอบลูกค้า" />
      </div>

      <div className="grid gap-3 sm:grid-cols-[120px_1fr]">
        <div>
          <p className="mb-1 text-xs font-bold text-brown-soft">บรรทัดบันทึก</p>
          <input type="number" min={0} max={8} className={input} value={f.noteLines} onChange={(e) => set("noteLines", Number(e.target.value) || 0)} />
        </div>
        <div>
          <p className="mb-1 text-xs font-bold text-brown-soft">ข้อความท้ายใบ (ไม่ใส่ก็ได้)</p>
          <input className={input} value={f.footer} onChange={(e) => set("footer", e.target.value)} placeholder="เช่น ของในห้อง: กล้อง CCTV / ที่นอน / ของเล่น" />
        </div>
      </div>

      <div className="flex items-center justify-between gap-3">
        <button type="button" disabled={busy} onClick={() => save(CARE_SHEET_DEFAULTS)} className="text-xs font-bold text-brown-soft">
          กลับเป็นค่าเริ่มต้น
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => save(f)}
          className="rounded-full bg-[#bd3a6a] px-5 py-2 text-sm font-bold text-white disabled:opacity-60"
        >
          {busy ? "กำลังบันทึก…" : "บันทึกแบบฟอร์ม"}
        </button>
      </div>
    </div>
  );
}

export default function CareSheetPage() {
  return (
    <Suspense fallback={null}>
      <CareSheetInner />
    </Suspense>
  );
}

function CareSheetInner() {
  const search = useSearchParams();
  const { config, refresh } = useConfig();
  const cfg = useMemo(() => resolveCareSheet(config.careSheetLayout), [config.careSheetLayout]);
  const [date, setDate] = useState(() => {
    const q = search.get("date") || "";
    return /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : bangkokToday();
  });
  const [sheets, setSheets] = useState<CareSheet[] | null>(null);
  const [error, setError] = useState(false);
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const [showSettings, setShowSettings] = useState(false);

  useEffect(() => {
    let alive = true;
    setSheets(null);
    setError(false);
    fetch(`/api/admin/care-sheet?date=${date}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => {
        if (!alive) return;
        setSheets(d.sheets || []);
        setSkip(new Set());
      })
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, [date]);

  const enabled = config.automation?.careSheet === true;
  const chosen = (sheets || []).filter((s) => !skip.has(s.key));
  const shop = config.business?.name || "";

  return (
    <div>
      <style>{`@media print { @page { size: A4; margin: 0; } html, body, main, .bg-petflow-gradient { background: #fff !important; } .care-wrap { break-after: page; } .care-wrap:last-child { break-after: auto; } tr { break-inside: avoid; } }`}</style>

      <div className="print:hidden">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">Care sheet</p>
            <h1 className="text-xl font-extrabold text-petflow-chocolate">พิมพ์เช็กลิสต์ดูแลน้อง</h1>
          </div>
          <Link href="/admin/schedule" className="text-xs font-bold text-latte-deep">
            กลับตารางนัด
          </Link>
        </div>

        <div className="mb-3 space-y-3 rounded-petflow bg-card p-4 shadow-petflow-sm">
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-sm font-bold text-brown">
              บ้านที่พักอยู่วันที่{" "}
              <input
                type="date"
                value={date}
                onChange={(e) => e.target.value && setDate(e.target.value)}
                className="ml-1 rounded-xl border border-petflow-line bg-white px-3 py-1.5 text-sm"
              />
            </label>
            <span className="text-xs text-brown-soft">
              {sheets ? `${chosen.length}/${sheets.length} ใบที่จะพิมพ์` : "กำลังโหลด…"}
            </span>
          </div>

          {sheets && sheets.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {sheets.map((s) => {
                const on = !skip.has(s.key);
                return (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() =>
                      setSkip((x) => {
                        const n = new Set(x);
                        if (on) n.add(s.key);
                        else n.delete(s.key);
                        return n;
                      })
                    }
                    className={`rounded-full px-3 py-1.5 text-xs font-bold ring-1 ${
                      on ? "bg-honey/40 text-brown ring-honey-deep/40" : "bg-white text-brown-soft ring-petflow-line line-through"
                    }`}
                  >
                    {s.cats.map((c) => c.name).join(" / ")}
                    {s.room ? ` · ${s.room}` : ""}
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!chosen.length}
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#bd3a6a] px-5 py-2 text-sm font-bold text-white disabled:opacity-50"
            >
              <Icon name="doc" size={16} /> พิมพ์ {chosen.length ? `${chosen.length} ใบ` : ""}
            </button>
            <button
              type="button"
              onClick={() => setShowSettings((v) => !v)}
              className="ml-auto text-xs font-bold text-latte-deep"
            >
              {showSettings ? "ปิดตั้งค่าแบบฟอร์ม" : "ตั้งค่าแบบฟอร์ม"}
            </button>
          </div>
          <p className="text-[11px] text-brown-soft">ตารางของแต่ละบ้านจัดตามคำตอบลูกค้าให้แล้ว · แตะข้อความบนใบเพื่อแก้ หรือปรับช่องใต้ใบได้ก่อนพิมพ์ (ไม่บันทึก)</p>
        </div>

        {showSettings && (
          <div className="mb-3">
            <SettingsPanel value={cfg} onSaved={refresh} />
          </div>
        )}

        {!enabled && (
          <p className="mb-3 rounded-petflow bg-card px-4 py-4 text-center text-xs font-bold text-brown shadow-petflow-sm">
            ยังไม่ได้เปิดใช้ — เปิดได้ที่ ตั้งค่า › อัตโนมัติ › พิมพ์เช็กลิสต์ดูแลน้องรายวัน
          </p>
        )}
        {enabled && error && (
          <p className="rounded-petflow bg-card px-4 py-6 text-center text-xs font-bold text-wait shadow-petflow-sm">
            โหลดข้อมูลไม่สำเร็จ ลองรีเฟรชหน้าอีกครั้ง
          </p>
        )}
        {sheets && sheets.length === 0 && (
          <div className="rounded-petflow bg-card shadow-petflow-sm">
            <EmptyState icon="bed" title="วันนี้ไม่มีน้องพักอยู่" sub="เลือกวันอื่นด้านบน" />
          </div>
        )}
      </div>

      <div className="-mx-4 overflow-x-auto px-4 pb-4 print:m-0 print:overflow-visible print:p-0">
        <div className="space-y-4 print:space-y-0">
          {(sheets || []).map((s) => (
            <div key={s.key} className={skip.has(s.key) ? "hidden" : "care-wrap"}>
              <SheetPage sheet={s} cfg={cfg} shop={shop} />
              <ColumnEditor sheet={s} onChange={(n) => setSheets((list) => (list || []).map((x) => (x.key === n.key ? n : x)))} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
