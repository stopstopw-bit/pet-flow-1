"use client";

import Link from "next/link";
import { useConfig } from "@/components/ConfigProvider";
import { BookingCalendar } from "@/components/BookingCalendar";

/**
 * ตารางนัด — จองใหม่ใช้ปุ่ม + ในแถบล่าง (มือถือ) หรือเมนูซ้าย (จอใหญ่) ที่เดียว
 * ไม่ซ้ำปุ่มบนหัวหน้า
 */
export default function SchedulePage() {
  const { config } = useConfig();
  return (
    <div>
      <div className="mb-4 flex items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">Schedule</p>
          <h1 className="text-xl font-extrabold text-petflow-chocolate">ตารางนัด</h1>
        </div>
        {config.automation?.careSheet === true && (
          <Link href="/admin/schedule/care-sheet" className="text-xs font-bold text-latte-deep">
            พิมพ์เช็กลิสต์ดูแล
          </Link>
        )}
      </div>
      <BookingCalendar />
    </div>
  );
}
