"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import type { CustomerSpend, SpendLine } from "@/lib/customer-spend";

const baht = (n: number) => `฿${Math.round(n).toLocaleString("th-TH")}`;

function thaiDate(d?: string) {
  if (!d) return "";
  const dt = new Date(`${d}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return d;
  return dt.toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" });
}

function Rows({ lines, green }: { lines: SpendLine[]; green?: boolean }) {
  return (
    <ul className="divide-y divide-petflow-line rounded-petflow-sm bg-paper text-xs">
      {lines.map((l) => (
        <li key={l.label} className="flex items-center gap-2 px-3 py-2">
          <span className="min-w-0 flex-1 truncate font-bold text-brown">{l.label}</span>
          {l.count && l.unit ? (
            <span className="shrink-0 text-[11px] text-brown-soft">
              {l.count.toLocaleString("th-TH")} {l.unit}
            </span>
          ) : null}
          <span className={`w-20 shrink-0 text-right font-extrabold ${green ? "text-ok" : "text-petflow-chocolate"}`}>
            {green ? `-${baht(l.amount)}` : baht(l.amount)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * การ์ด "สรุปยอดลูกค้าคนนี้" — จ่ายเข้าร้านไปทั้งหมดเท่าไหร่ ได้ส่วนลดไปเท่าไหร่ ใช้บริการอะไรไปบ้าง
 * เปิด/ปิดได้ที่ ตั้งค่า › เปิด-ปิดฟีเจอร์ (customerSpend) · พนักงานที่ไม่มีสิทธิ์ดูบิล/บัญชีจะไม่เห็น
 */
export function CustomerSpendSummary({ customerId, reloadKey }: { customerId: string; reloadKey?: unknown }) {
  const [spend, setSpend] = useState<CustomerSpend | null>(null);
  const [hidden, setHidden] = useState(false);
  const [showPaid, setShowPaid] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch(`/api/customers/spend?id=${encodeURIComponent(customerId)}`)
      .then(async (r) => {
        if (!alive) return;
        if (!r.ok) {
          setHidden(true);
          return;
        }
        const d = await r.json().catch(() => ({}));
        if (alive && d?.spend) {
          setSpend(d.spend);
          setHidden(false);
        }
      })
      .catch(() => alive && setHidden(true));
    return () => {
      alive = false;
    };
  }, [customerId, reloadKey]);

  if (hidden || !spend) return null;
  const empty = spend.paidTotal === 0 && spend.paidBills === 0 && spend.outstanding === 0;

  return (
    <section className="mb-4 rounded-catcha bg-card p-4 shadow-petflow-sm">
      <div className="mb-3 flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-honey/25 text-petflow-chocolate">
          <Icon name="money" size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-extrabold text-petflow-chocolate">สรุปยอดลูกค้าคนนี้</h2>
          <div className="truncate text-[11px] text-brown-soft">
            {spend.paidBills
              ? `บิลที่ชำระแล้ว ${spend.paidBills} ใบ${
                  spend.firstPaid ? ` · ${thaiDate(spend.firstPaid)} – ${thaiDate(spend.lastPaid)}` : ""
                }`
              : "ยังไม่มีบิลที่ชำระแล้ว"}
          </div>
        </div>
      </div>

      {empty ? (
        <p className="rounded-petflow-sm bg-paper px-3 py-3 text-xs text-brown-faint">ยังไม่มียอดจ่ายของลูกค้าคนนี้</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-petflow-sm bg-paper px-3 py-2.5">
              <p className="text-[11px] font-bold text-brown-soft">จ่ายเข้าร้านแล้วทั้งหมด</p>
              <p className="text-lg font-extrabold text-petflow-chocolate">{baht(spend.paidTotal)}</p>
            </div>
            <div className="rounded-petflow-sm bg-sage/15 px-3 py-2.5">
              <p className="text-[11px] font-bold text-brown-soft">ได้ส่วนลดไปทั้งหมด</p>
              <p className="text-lg font-extrabold text-ok">{baht(spend.discountTotal)}</p>
            </div>
          </div>

          {(spend.creditUsed > 0 || spend.courseBills > 0 || spend.outstanding > 0) && (
            <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-bold">
              {spend.creditUsed > 0 && (
                <span className="rounded-full bg-paper px-2.5 py-1 text-brown">
                  ใช้เครดิต Member จ่าย {baht(spend.creditUsed)} ({spend.creditBills} บิล)
                </span>
              )}
              {spend.courseBills > 0 && (
                <span className="rounded-full bg-paper px-2.5 py-1 text-brown">
                  ใช้คอร์ส {spend.courseBills} บิล
                  {spend.courseCovered > 0 ? ` · มูลค่า ${baht(spend.courseCovered)}` : ""}
                </span>
              )}
              {spend.outstanding > 0 && (
                <span className="rounded-full bg-red-50 px-2.5 py-1 text-red-600">
                  ค้างชำระ {baht(spend.outstanding)} ({spend.pendingBills} บิล)
                </span>
              )}
            </div>
          )}

          {spend.services.length > 0 && (
            <div className="mt-3">
              <p className="mb-1.5 text-[11px] font-extrabold text-brown-soft">ใช้บริการอะไรไปบ้าง (บิลที่ชำระแล้ว)</p>
              <Rows lines={spend.services} />
            </div>
          )}

          {spend.discountBreakdown.length > 0 && (
            <div className="mt-3">
              <p className="mb-1.5 text-[11px] font-extrabold text-brown-soft">ส่วนลดที่ได้</p>
              <Rows lines={spend.discountBreakdown} green />
            </div>
          )}

          {spend.paidBreakdown.length > 0 && (
            <div className="mt-3">
              <button
                type="button"
                onClick={() => setShowPaid((v) => !v)}
                className="flex min-h-[36px] w-full items-center justify-between text-[11px] font-extrabold text-latte-deep"
              >
                <span>เงินที่จ่ายเข้ามา แยกตามประเภท</span>
                <Icon name="chevron" size={14} className={`transition-transform ${showPaid ? "rotate-90" : ""}`} />
              </button>
              {showPaid && <Rows lines={spend.paidBreakdown} />}
            </div>
          )}
          <p className="mt-2 text-[10px] text-brown-faint">
            ยอดจ่าย = เงินที่ลงรายรับไว้ (มัดจำ จ่ายบิล เติมเครดิต ซื้อคอร์ส) · ใช้เครดิต/คอร์สจ่ายไม่นับซ้ำ
          </p>
        </>
      )}
    </section>
  );
}
