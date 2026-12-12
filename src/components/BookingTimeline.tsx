"use client";

import { Icon } from "@/components/Icon";
import type { TimelineStep } from "@/lib/booking-timeline";

/**
 * แถบไทม์ไลน์บนการ์ดนัด — แต่ละขั้นเป็นแท่งสี + ชื่อใต้แท่ง
 * เขียว = เสร็จ · น้ำตาลจาง = ขั้นถัดไป · เหลือง = ต้องตามเงิน · เทา = ยังไม่ถึง
 */
export function BookingTimeline({ steps }: { steps: TimelineStep[] }) {
  if (steps.length === 0) return null;
  // สรุปบรรทัดเดียว: งานถึงขั้นไหนแล้ว · เงินถึงไหนแล้ว
  const pay = steps.find((s) => s.key === "payment");
  const lastDone = [...steps].reverse().find((s) => s.key !== "payment" && s.state === "done");
  const allDone = steps.every((s) => s.state === "done");
  const summary = [lastDone?.label, pay?.label].filter(Boolean).join(" · ");
  const warn = pay?.state === "warn";
  return (
    <div className="mt-2.5 rounded-petflow-sm bg-card px-2.5 py-2 ring-1 ring-petflow-line" aria-label="ไทม์ไลน์สถานะนัด">
      <ol className="flex gap-1">
        {steps.map((s, i) => (
          <li key={s.key} className="min-w-0 flex-1" title={s.label}>
            <span
              className={`block h-1.5 rounded-full ${
                s.state === "done"
                  ? "bg-ok"
                  : s.state === "warn"
                    ? "bg-wait"
                    : s.state === "current"
                      ? "bg-petflow-chocolate/35"
                      : "bg-petflow-line"
              }`}
            />
            <span
              className={`mt-1 line-clamp-2 block text-center text-[9px] leading-tight ${
                s.state === "done"
                  ? "font-bold text-ok"
                  : s.state === "warn"
                    ? "font-extrabold text-wait"
                    : s.state === "current"
                      ? "font-bold text-brown-soft"
                      : "text-brown-faint"
              }`}
            >
              <span className="sr-only">ขั้น {i + 1}: </span>
              {s.label}
            </span>
          </li>
        ))}
      </ol>
      {summary && (
        <p
          className={`mt-1.5 flex items-center gap-1 text-[11px] font-extrabold ${
            allDone ? "text-ok" : warn ? "text-wait" : "text-petflow-chocolate"
          }`}
        >
          <Icon name={allDone ? "check" : warn ? "receipt" : "clock"} size={13} strokeWidth={2.2} />
          {allDone ? "ครบทุกขั้นแล้ว" : `ตอนนี้: ${summary}`}
        </p>
      )}
    </div>
  );
}
