"use client";

import { useCallback, useEffect, useState } from "react";

type Row = {
  id: string;
  tenantId: string;
  plan: "month" | "year";
  branches: number;
  amount: number;
  paidAt: string;
  receiptNo: string;
  receiptUrl: string;
};

const MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const bkk = (iso: string) => new Date(new Date(iso).getTime() + 7 * 3600_000);
const money = (n: number) => n.toLocaleString("th-TH", { maximumFractionDigits: 2 });

/** รายรับค่าบริการระบบ — สรุปรายเดือนของปีที่เลือก + รายการเงินเข้า + ดาวน์โหลด CSV */
export default function Income({ tenants }: { tenants: { id: string; name: string }[] }) {
  const thisYear = bkk(new Date().toISOString()).getUTCFullYear();
  const [year, setYear] = useState(thisYear);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState("");
  const [month, setMonth] = useState<number | null>(null);

  const nameOf = (id: string) => tenants.find((t) => t.id === id)?.name || "ร้านที่ถูกลบ";

  const load = useCallback(async () => {
    setRows(null);
    setErr("");
    const res = await fetch(`/api/platform/income?year=${year}`).catch(() => null);
    const d = await res?.json().catch(() => ({}));
    if (res?.ok) setRows(d.rows || []);
    else setErr(d?.error || "โหลดไม่สำเร็จ");
  }, [year]);

  useEffect(() => {
    load();
  }, [load]);

  const byMonth = Array.from({ length: 12 }, (_, m) => (rows || []).filter((r) => bkk(r.paidAt).getUTCMonth() === m));
  const sums = byMonth.map((list) => list.reduce((s, r) => s + r.amount, 0));
  const total = sums.reduce((a, b) => a + b, 0);
  const max = Math.max(1, ...sums);
  const list = month === null ? rows || [] : byMonth[month];
  const shops = new Set((rows || []).map((r) => r.tenantId)).size;

  const downloadCsv = () => {
    const head = ["วันที่รับเงิน", "ร้าน", "แพ็กเกจ", "สาขา", "จำนวนเงิน", "เลขที่ใบเสร็จ"];
    const lines = list.map((r) => [
      bkk(r.paidAt).toISOString().slice(0, 10),
      nameOf(r.tenantId),
      r.plan === "year" ? "รายปี" : "รายเดือน",
      String(r.branches),
      String(r.amount),
      r.receiptNo,
    ]);
    const csv = [head, ...lines].map((l) => l.map((v) => `"${v.replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = `income-${year}${month === null ? "" : `-${String(month + 1).padStart(2, "0")}`}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setYear(year - 1)} className="rounded-full bg-[#232637] px-3 py-1 text-xs">
            ◀
          </button>
          <p className="text-sm font-extrabold">ปี {year + 543}</p>
          <button
            type="button"
            disabled={year >= thisYear}
            onClick={() => setYear(year + 1)}
            className="rounded-full bg-[#232637] px-3 py-1 text-xs disabled:opacity-30"
          >
            ▶
          </button>
        </div>
        <button
          type="button"
          disabled={!list.length}
          onClick={downloadCsv}
          className="rounded-petflow-sm border border-white/20 px-3 py-1.5 text-[11px] font-bold disabled:opacity-40"
        >
          ⬇️ ดาวน์โหลด CSV{month === null ? " ทั้งปี" : ` ${MONTHS[month]}`}
        </button>
      </div>

      {err && <p className="text-xs text-white/70">❌ {err}</p>}
      {!rows && !err && <p className="text-center text-sm text-white/40">กำลังโหลด…</p>}

      {rows && (
        <>
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-petflow-sm border border-white/10 bg-[#232637] p-3">
              <p className="text-xl font-extrabold text-ok">{money(total)}</p>
              <p className="text-[11px] text-white/60">รายรับทั้งปี (บาท)</p>
            </div>
            <div className="rounded-petflow-sm border border-white/10 bg-[#232637] p-3">
              <p className="text-xl font-extrabold">{rows.length}</p>
              <p className="text-[11px] text-white/60">รายการชำระ</p>
            </div>
            <div className="rounded-petflow-sm border border-white/10 bg-[#232637] p-3">
              <p className="text-xl font-extrabold">{shops}</p>
              <p className="text-[11px] text-white/60">ร้านที่จ่าย</p>
            </div>
          </div>

          <div className="rounded-petflow border border-white/10 bg-[#232637] p-4">
            <p className="mb-2 text-xs font-extrabold text-white/80">รายรับรายเดือน (กดเดือนเพื่อดูรายการ)</p>
            <div className="space-y-1">
              {sums.map((s, m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMonth(month === m ? null : m)}
                  className={`grid w-full grid-cols-[48px_1fr_110px] items-center gap-2 rounded px-1 py-0.5 text-left text-[11px] ${
                    month === m ? "bg-latte-deep/25" : ""
                  }`}
                >
                  <span className="text-white/60">{MONTHS[m]}</span>
                  <span className="h-3 rounded bg-black/30">
                    <span className="block h-3 rounded bg-ok/70" style={{ width: `${(s / max) * 100}%` }} />
                  </span>
                  <span className="text-right font-bold">
                    {s ? money(s) : "-"}
                    <span className="ml-1 font-normal text-white/40">({byMonth[m].length})</span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-petflow border border-white/10 bg-[#232637] p-4">
            <p className="mb-2 text-xs font-extrabold text-white/80">
              รายการเงินเข้า {month === null ? `ทั้งปี` : MONTHS[month]} · {money(list.reduce((s, r) => s + r.amount, 0))} บาท
            </p>
            {list.length === 0 ? (
              <p className="text-xs text-white/40">ยังไม่มีรายการ</p>
            ) : (
              <ul className="divide-y divide-white/10 text-[11px]">
                {[...list].reverse().map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                    <span>
                      {bkk(r.paidAt).toISOString().slice(0, 10)} · <b>{nameOf(r.tenantId)}</b> ·{" "}
                      {r.plan === "year" ? "รายปี" : "รายเดือน"}
                      {r.branches >= 2 ? ` ${r.branches} สาขา` : ""}
                    </span>
                    <span className="flex items-center gap-2">
                      <b>{money(r.amount)} บาท</b>
                      {r.receiptUrl ? (
                        <a href={r.receiptUrl} target="_blank" rel="noreferrer" className="text-latte-deep underline">
                          {r.receiptNo}
                        </a>
                      ) : (
                        <span className="text-white/40">ไม่มีใบเสร็จ</span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-[10px] text-white/40">
              นับจากสลิปที่กดอนุมัติในแท็บค่าบริการ (วันที่ = วันอนุมัติ) · การกด &quot;รับเงินแล้ว +1 เดือน&quot; ในทะเบียนร้านไม่มียอดเงิน จึงไม่นับในนี้
            </p>
          </div>
        </>
      )}
    </div>
  );
}
