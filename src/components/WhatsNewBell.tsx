"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { LATEST_UPDATE, WHATS_NEW, WHATS_NEW_SEEN_KEY, thaiDate, unseenCount, type WhatsNewEntry } from "@/lib/whats-new";

function readSeen() {
  try {
    return localStorage.getItem(WHATS_NEW_SEEN_KEY);
  } catch {
    return null;
  }
}

/** รายการอัปเดตหนึ่งวัน — ใช้ทั้งในแผ่นแจ้งเตือนหลังร้าน และหน้า /guide/whats-new */
export function WhatsNewEntryCard({ e, isNew }: { e: WhatsNewEntry; isNew?: boolean }) {
  return (
    <article className="rounded-petflow bg-card p-4 shadow-petflow-sm ring-1 ring-petflow-line">
      <div className="flex items-center gap-2">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-honey/40 text-lg">{e.icon}</span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold text-latte-deep">
            อัปเดต {thaiDate(e.date, true)}
            {isNew && <span className="ml-1.5 rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] text-white">ใหม่</span>}
          </p>
          <h3 className="text-sm font-extrabold leading-snug text-brown">{e.title}</h3>
        </div>
      </div>
      <ul className="mt-3 space-y-2">
        {e.items.map((it, i) => {
          return (
            <li key={i} className="flex gap-2 text-[13px] leading-relaxed text-brown-soft">
              <span aria-hidden className="mt-0.5 text-latte-deep">
                •
              </span>
              <span className="min-w-0 flex-1">
                {it.text}
                {it.guide && (
                  <Link href={`/guide/${it.guide}`} className="ml-1 whitespace-nowrap font-bold text-latte-deep underline">
                    📖 ดูวิธีใช้
                  </Link>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </article>
  );
}

/**
 * กระดิ่ง "มีอะไรใหม่" ในแถบหัวหลังร้าน — จุดแดงบอกจำนวนอัปเดตที่ยังไม่ได้อ่าน
 * แตะแล้วเปิดแผ่นรายการอัปเดตพร้อมวันที่ และนับว่าอ่านแล้ว (จำในเครื่อง)
 */
export function WhatsNewBell({ subtle }: { subtle?: boolean }) {
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState<string | null>(LATEST_UPDATE.date);
  useEffect(() => {
    setSeen(readSeen());
    const sync = () => setSeen(readSeen());
    window.addEventListener("petflow-whats-new-seen", sync);
    return () => window.removeEventListener("petflow-whats-new-seen", sync);
  }, []);
  const count = unseenCount(seen);

  const show = () => {
    setOpen(true);
    try {
      localStorage.setItem(WHATS_NEW_SEEN_KEY, LATEST_UPDATE.date);
    } catch {}
    window.dispatchEvent(new Event("petflow-whats-new-seen"));
  };

  return (
    <>
      <button
        type="button"
        onClick={show}
        aria-label={count ? `มีอะไรใหม่ ${count} เรื่อง` : "มีอะไรใหม่"}
        className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg ${
          subtle ? "bg-paper" : "bg-card/70 shadow-petflow-sm backdrop-blur"
        }`}
      >
        <span aria-hidden>🔔</span>
        {count > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-extrabold text-white ring-2 ring-card">
            {count}
          </span>
        )}
      </button>
      {open && (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center bg-petflow-chocolate/40 backdrop-blur-[2px] sm:items-center sm:p-4 print:hidden"
          onClick={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-label="มีอะไรใหม่"
            onClick={(ev) => ev.stopPropagation()}
            className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-t-petflow bg-cream p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-petflow sm:rounded-petflow"
          >
            <div className="mb-3 flex items-center gap-2">
              <h2 className="flex-1 text-lg font-extrabold text-petflow-chocolate">✨ มีอะไรใหม่</h2>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="ปิด"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-card text-petflow-chocolate shadow-petflow-sm"
              >
                ✕
              </button>
            </div>
            <div className="space-y-3">
              {WHATS_NEW.slice(0, 5).map((e) => (
                <WhatsNewEntryCard key={e.date} e={e} isNew={!seen ? e === LATEST_UPDATE : e.date > seen} />
              ))}
            </div>
            <Link
              href="/guide/whats-new"
              className="mt-4 block rounded-petflow-sm bg-petflow-chocolate py-3 text-center text-sm font-extrabold text-card"
            >
              ดูอัปเดตทั้งหมด ({WHATS_NEW.length} ครั้ง)
            </Link>
          </div>
        </div>
      )}
    </>
  );
}

/** แถบบาง ๆ ใต้แถบหัว บอกว่ามีอัปเดตใหม่ — แตะเปิดดู หรือกดปิด หายไปจนกว่าจะมีอัปเดตครั้งหน้า */
export function WhatsNewStrip() {
  const [seen, setSeen] = useState<string | null>(LATEST_UPDATE.date);
  useEffect(() => {
    setSeen(readSeen());
    const sync = () => setSeen(readSeen());
    window.addEventListener("petflow-whats-new-seen", sync);
    return () => window.removeEventListener("petflow-whats-new-seen", sync);
  }, []);
  if (unseenCount(seen) === 0) return null;
  const dismiss = () => {
    try {
      localStorage.setItem(WHATS_NEW_SEEN_KEY, LATEST_UPDATE.date);
    } catch {}
    window.dispatchEvent(new Event("petflow-whats-new-seen"));
  };
  return (
    <div className="flex items-center gap-2 bg-honey/50 px-4 py-2 text-xs font-bold text-petflow-chocolate print:hidden">
      <span className="min-w-0 flex-1 truncate">
        ✨ อัปเดตใหม่ {thaiDate(LATEST_UPDATE.date)}: {LATEST_UPDATE.title}
      </span>
      <Link href="/guide/whats-new" onClick={dismiss} className="shrink-0 underline">
        ดูว่ามีอะไรใหม่
      </Link>
      <button type="button" onClick={dismiss} aria-label="ปิดแถบนี้" className="shrink-0 px-1">
        ✕
      </button>
    </div>
  );
}
