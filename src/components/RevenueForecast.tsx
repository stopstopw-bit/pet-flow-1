"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useConfig } from "@/components/ConfigProvider";
import { Icon } from "@/components/Icon";
import { resolveGroomPrograms } from "@/lib/grooming-prices";
import { roomPricing } from "@/lib/room-board";
import { dayCarePercent } from "@/lib/shop-rules";
import { forecastMonth, type ForecastBooking, type ForecastInvoice } from "@/lib/revenue-forecast";

const MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const shortDate = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1] || ""}`;
const baht = (n: number) => `${Math.round(n).toLocaleString()} ฿`;

/**
 * การ์ด "คาดการณ์รายได้เดือนนี้" — เงินเข้าแล้ว + บิลรอชำระ + นัดที่ยังไม่ออกบิล (ราคาประมาณ)
 * ดูเดือนปัจจุบันเสมอ ไม่ขึ้นกับช่วงวันที่ที่เลือกดูรายการด้านล่าง
 */
export function RevenueForecast({ received, today }: { received: number; today: string }) {
  const { config } = useConfig();
  const [invoices, setInvoices] = useState<ForecastInvoice[] | null>(null);
  const [bookings, setBookings] = useState<ForecastBooking[]>([]);
  const [open, setOpen] = useState<"balance" | "unpaid" | "unbilled" | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([fetch("/api/invoices").then((r) => r.json()), fetch("/api/bookings").then((r) => r.json())])
      .then(([i, b]) => {
        if (!alive) return;
        setInvoices(Array.isArray(i.invoices) ? i.invoices : []);
        setBookings(Array.isArray(b.bookings) ? b.bookings : []);
      })
      .catch(() => alive && setInvoices([]));
    return () => {
      alive = false;
    };
  }, []);

  const fc = useMemo(() => {
    const rooms = (config.rooms || []).map((r) => ({
      id: r.id,
      name: r.name,
      price: Number(r.price) || 0,
      pricing: roomPricing(r),
    }));
    return forecastMonth({
      today,
      received,
      invoices: invoices || [],
      bookings,
      rooms,
      programs: resolveGroomPrograms(config.groomPricePrograms),
      dayCarePct: dayCarePercent(config),
    });
  }, [config, today, received, invoices, bookings]);

  const loading = invoices === null;
  const pct = (n: number) => (fc.total > 0 ? `${(n / fc.total) * 100}%` : "0%");

  return (
    <div className="mb-4 rounded-petflow bg-card p-4 shadow-petflow-sm">
      <p className="text-[11px] font-bold text-brown-soft">คาดการณ์รายได้เดือนนี้ · {shortDate(`${fc.month}-01`).split(" ")[1]}</p>
      <p className="text-2xl font-extrabold text-petflow-chocolate">{loading ? "…" : `≈ ${baht(fc.total)}`}</p>

      <div className="mt-2 flex h-2.5 w-full overflow-hidden rounded-full bg-paper">
        <div className="h-full bg-ok" style={{ width: pct(fc.received) }} />
        <div className="h-full bg-latte-deep" style={{ width: pct(fc.balanceDue) }} />
        <div className="h-full bg-latte" style={{ width: pct(fc.unpaidDue) }} />
        <div className="h-full bg-honey" style={{ width: pct(fc.unbilled) }} />
      </div>

      <div className="mt-3 space-y-1.5 text-sm">
        <div className="flex items-center justify-between gap-2 rounded-petflow-sm bg-sage/15 px-3 py-2">
          <span className="flex items-center gap-2 text-brown">
            <span className="h-2.5 w-2.5 rounded-full bg-ok" />
            เงินเข้าแล้ว
          </span>
          <span className="font-extrabold text-ok">{baht(fc.received)}</span>
        </div>

        {(
          [
            {
              id: "balance" as const,
              label: "มัดจำแล้ว รอเก็บส่วนที่เหลือ",
              dot: "bg-latte-deep",
              tone: "bg-latte/20 text-latte-deep",
              amount: fc.balanceDue,
              bills: fc.pendingBills.filter((b) => b.paid > 0),
              empty: "ไม่มีบิลที่รอเก็บส่วนที่เหลือ",
            },
            {
              id: "unpaid" as const,
              label: "ยังไม่จ่าย (รวมรอมัดจำ)",
              dot: "bg-latte",
              tone: "bg-latte/10 text-latte-deep",
              amount: fc.unpaidDue,
              bills: fc.pendingBills.filter((b) => b.paid <= 0),
              empty: "ไม่มีบิลที่ยังไม่จ่าย",
            },
          ]
        ).map((row) => {
          const carried = row.bills.filter((b) => b.carried).length;
          return (
            <div key={row.id} className="space-y-1.5">
              <button
                type="button"
                onClick={() => setOpen(open === row.id ? null : row.id)}
                className={`flex w-full items-center justify-between gap-2 rounded-petflow-sm px-3 py-2 text-left ${row.tone}`}
              >
                <span className="flex min-w-0 items-center gap-2 text-brown">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${row.dot}`} />
                  <span className="truncate">
                    {row.label} <span className="text-[11px] text-brown-soft">{row.bills.length} บิล</span>
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1 font-extrabold">
                  {baht(row.amount)}
                  <span className={`inline-block transition-transform ${open === row.id ? "-rotate-90" : "rotate-90"}`}>
                    <Icon name="chevron" size={14} />
                  </span>
                </span>
              </button>
              {open === row.id && (
                <ul className="space-y-1 px-1 text-[12px] text-brown-soft">
                  {row.bills.length === 0 && <li className="px-2">{row.empty}</li>}
                  {carried > 0 && <li className="px-2 text-wait">มี {carried} บิลค้างจากเดือนก่อน (รวมอยู่ในยอดนี้)</li>}
                  {row.bills.map((b) => (
                    <li key={b.id}>
                      <Link href={`/admin/billing?bill=${b.id}`} className="flex justify-between gap-2 rounded-petflow-sm px-2 py-1 active:bg-paper">
                        <span className="truncate">
                          {shortDate(b.due)} · {[b.catName, b.customerName].filter(Boolean).join(" · ")}
                          {b.paid > 0 && <span> · จ่ายแล้ว {b.paid.toLocaleString()}</span>}
                          {b.carried && <span className="text-wait"> · ค้าง</span>}
                        </span>
                        <span className="shrink-0 font-bold text-brown">{baht(b.outstanding)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}

        <button
          type="button"
          onClick={() => setOpen(open === "unbilled" ? null : "unbilled")}
          className="flex w-full items-center justify-between gap-2 rounded-petflow-sm bg-honey/20 px-3 py-2 text-left"
        >
          <span className="flex min-w-0 items-center gap-2 text-brown">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-honey" />
            <span className="truncate">
              นัดที่ยังไม่ออกบิล <span className="text-[11px] text-brown-soft">{fc.unbilledRows.length} นัด</span>
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1 font-extrabold text-wait">
            ≈ {baht(fc.unbilled)}
            <span className={`inline-block transition-transform ${open === "unbilled" ? "-rotate-90" : "rotate-90"}`}>
              <Icon name="chevron" size={14} />
            </span>
          </span>
        </button>
        {open === "unbilled" && (
          <ul className="space-y-1 px-1 text-[12px] text-brown-soft">
            {fc.unbilledRows.length === 0 && <li className="px-2">ไม่มีนัดค้างออกบิลในเดือนนี้</li>}
            {fc.unbilledRows.map((r) => (
              <li key={r.bookingId}>
                <Link href={`/admin/billing?bookingId=${r.bookingId}`} className="flex justify-between gap-2 rounded-petflow-sm px-2 py-1 active:bg-paper">
                  <span className="truncate">
                    {shortDate(r.start)}
                    {r.service === "room" && r.end !== r.start ? `–${shortDate(r.end)}` : ""} · {r.service === "room" ? "พัก" : "อาบน้ำ"} ·{" "}
                    {[r.catNames, r.customerName].filter(Boolean).join(" · ")}
                  </span>
                  <span className="shrink-0 font-bold text-brown">≈ {baht(r.estimate)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      <p className="mt-2 text-[11px] leading-snug text-brown-faint">
        นับตามวันเช็คเอาท์/วันอาบน้ำ · ≈ ราคาประมาณจากราคาห้อง/อาบน้ำตั้งต้น ยังไม่รวมส่วนลด คอร์ส และค่ารับ-ส่ง · กดรายการเพื่อเปิดบิล/ออกบิล
      </p>
    </div>
  );
}
