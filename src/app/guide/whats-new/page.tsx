import type { Metadata } from "next";
import Link from "next/link";
import { WHATS_NEW, thaiDate } from "@/lib/whats-new";
import { WhatsNewEntryCard } from "@/components/WhatsNewBell";

export const metadata: Metadata = {
  title: "มีอะไรใหม่ | วิธีใช้งานหลังร้าน",
  description: "รายการอัปเดตระบบหลังร้านทั้งหมด พร้อมวันที่",
  robots: { index: false, follow: false },
};

/** ประวัติการอัปเดตทั้งหมด ล่าสุดอยู่บน — ข้อมูลจาก src/lib/whats-new.ts */
export default function WhatsNewPage() {
  return (
    <main className="min-h-screen bg-cream pb-24">
      <header className="relative overflow-hidden bg-gradient-to-br from-honey/70 via-cream to-lavender px-5 pb-8 pt-5">
        <span aria-hidden className="pointer-events-none absolute -right-4 -top-2 text-[110px] opacity-20">
          ✨
        </span>
        <div className="relative mx-auto max-w-3xl">
          <Link
            href="/guide"
            className="inline-flex items-center gap-1 rounded-full bg-card/80 px-3 py-1.5 text-xs font-bold text-brown shadow-petflow-sm"
          >
            ← คู่มือใช้งาน
          </Link>
          <h1 className="mt-4 text-[26px] font-extrabold leading-tight text-petflow-chocolate sm:text-3xl">✨ มีอะไรใหม่</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-brown-soft">
            ทุกครั้งที่ระบบอัปเดต จะบอกไว้ที่นี่พร้อมวันที่ เรื่องไหนมีวิธีใช้ แตะ “📖 ดูวิธีใช้” ไปที่บทในคู่มือได้เลย
          </p>
          <p className="mt-3 inline-flex rounded-full bg-card px-3 py-1.5 text-xs font-bold text-brown shadow-petflow-sm">
            อัปเดตล่าสุด {thaiDate(WHATS_NEW[0].date, true)}
          </p>
        </div>
      </header>
      <div className="mx-auto max-w-3xl space-y-3 px-4 pt-6">
        {WHATS_NEW.map((e) => (
          <WhatsNewEntryCard key={e.date} e={e} />
        ))}
      </div>
    </main>
  );
}
