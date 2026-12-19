"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "@/components/Toast";
import { SectionLabel } from "@/components/ui";

type Plan = "month" | "year";
type Settings = {
  monthly: number;
  yearly: number;
  monthly2: number;
  yearly2: number;
  bankName: string;
  accountName: string;
  accountNo: string;
  promptpay: string;
  note: string;
};
type Payment = {
  id: string;
  plan: Plan;
  branches?: number;
  amount: number;
  slipUrl: string;
  status: "pending" | "approved" | "rejected";
  dueAfter: string | null;
  decidedNote: string;
  createdAt: string;
};
type Data = {
  status: string;
  dueDate: string | null;
  overdue: boolean;
  branchLimit: number;
  settings: Settings;
  payments: Payment[];
};

const PLAN_LABEL: Record<Plan, string> = { month: "รายเดือน", year: "รายปี" };
const STATUS_LABEL = { pending: "⏳ รออนุมัติ", approved: "✅ อนุมัติแล้ว", rejected: "❌ ไม่อนุมัติ" };

function thaiDate(d: string) {
  return new Date(`${d.slice(0, 10)}T00:00:00+07:00`).toLocaleDateString("th-TH", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Bangkok",
  });
}

/** ย่อรูปสลิปก่อนส่ง — รูปจากมือถือใหญ่หลาย MB อ่านยอดได้ที่ด้านยาว 1600px ก็พอ */
function shrinkImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("เปิดรูปไม่ได้"));
    };
    img.src = url;
  });
}

type BillLine = { linked: boolean; lineName: string; code: string; ready: boolean; chatUrl: string; addFriendUrl: string };

/**
 * รับบิลค่าบริการทาง LINE — ผูก LINE เจ้าของร้านครั้งเดียว ระบบส่งบิลก่อนครบกำหนด + แจ้งผลอนุมัติสลิป
 * กด "ผูก LINE รับบิล" → ได้รหัส → กดเปิด LINE (พิมพ์รหัสไว้ให้แล้ว) แล้วกดส่ง
 */
function BillLineCard({ isOwner }: { isOwner: boolean }) {
  const [line, setLine] = useState<BillLine | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/subscription/line").catch(() => null);
    if (res?.ok) setLine(await res.json());
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // รอเจ้าของร้านกดส่งรหัสใน LINE แล้วกลับมาหน้านี้ — เช็คสถานะใหม่ทุก 5 วินาทีระหว่างมีรหัสค้าง
  useEffect(() => {
    if (!line?.code || line.linked) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [line?.code, line?.linked, load]);

  const call = async (method: "POST" | "DELETE") => {
    setBusy(true);
    try {
      const res = await fetch("/api/subscription/line", { method });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) return toast(d.error || "ไม่สำเร็จ", "error");
      setLine(d);
      if (method === "DELETE") toast("เลิกผูก LINE แล้ว", "success");
    } finally {
      setBusy(false);
    }
  };

  if (!line || !line.ready) return null;
  return (
    <section>
      <SectionLabel>รับบิลทาง LINE</SectionLabel>
      <div className="space-y-3 rounded-petflow bg-card p-4 text-sm text-brown shadow-petflow-sm">
        {line.linked ? (
          <>
            <p className="font-bold text-emerald-700">✅ ผูก LINE แล้ว{line.lineName ? ` (${line.lineName})` : ""}</p>
            <p className="text-xs text-brown-soft">
              ระบบจะส่งบิลค่าบริการไปที่ LINE นี้ก่อนครบกำหนด 7 วัน 3 วัน 1 วัน และวันครบกำหนด พร้อมแจ้งผลตอนอนุมัติสลิป
            </p>
            {isOwner && (
              <button
                type="button"
                disabled={busy}
                onClick={() => confirm("เลิกผูก LINE รับบิล?") && call("DELETE")}
                className="text-xs font-bold text-brown-soft underline disabled:opacity-40"
              >
                เลิกผูก / เปลี่ยน LINE
              </button>
            )}
          </>
        ) : line.code ? (
          <>
            <p className="text-xs text-brown-soft">
              1. กดปุ่มเพิ่มเพื่อน LINE ของระบบก่อน (ถ้าเพิ่มแล้วข้ามได้) · 2. กดปุ่ม &quot;ส่งรหัสใน LINE&quot; แล้วกดส่งข้อความที่พิมพ์ไว้ให้
            </p>
            <p className="text-center text-2xl font-extrabold tracking-[0.3em] text-petflow-chocolate">{line.code}</p>
            <div className="grid grid-cols-2 gap-2">
              <a href={line.addFriendUrl} target="_blank" rel="noreferrer" className="rounded-full border-2 border-[#06C755] py-2.5 text-center text-xs font-extrabold text-[#06C755]">
                ➕ เพิ่มเพื่อน
              </a>
              <a href={line.chatUrl} target="_blank" rel="noreferrer" className="rounded-full bg-[#06C755] py-2.5 text-center text-xs font-extrabold text-white">
                💬 ส่งรหัสใน LINE
              </a>
            </div>
            <p className="text-[11px] text-brown-soft">ใช้คอม: เปิด LINE ในมือถือ แชทกับ LINE ของระบบ แล้วพิมพ์ &quot;ผูกบิล {line.code}&quot; · รหัสใช้ได้ 24 ชม.</p>
          </>
        ) : (
          <>
            <p className="text-xs text-brown-soft">
              ผูก LINE ของเจ้าของร้านไว้ ระบบจะส่งบิลค่าบริการพร้อมเลขบัญชีและปุ่มแนบสลิปให้ทุกรอบ ไม่ต้องจำวันครบกำหนดเอง
            </p>
            {isOwner ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => call("POST")}
                className="w-full rounded-full bg-[#06C755] py-3 text-sm font-extrabold text-white disabled:opacity-40"
              >
                📲 ผูก LINE รับบิล
              </button>
            ) : (
              <p className="text-xs font-bold">ให้เจ้าของร้านเข้ามากดผูก LINE รับบิลที่หน้านี้</p>
            )}
          </>
        )}
      </div>
    </section>
  );
}

type DocBuyer = { name: string; taxId?: string; branch?: string; address?: string; phone?: string };
type ShopDoc = { id: string; kind: "quote" | "invoice" | "receipt"; docNo: string; amount: number; issuedAt: string; url: string };
const DOC_LABEL = { quote: "ใบเสนอราคา", invoice: "ใบแจ้งหนี้", receipt: "ใบเสร็จรับเงิน" };
const BUYER_FIELDS: { key: keyof DocBuyer; label: string; placeholder?: string }[] = [
  { key: "name", label: "ชื่อบนเอกสาร (บริษัท/ชื่อ-นามสกุล)" },
  { key: "taxId", label: "เลขประจำตัวผู้เสียภาษี 13 หลัก" },
  { key: "branch", label: "สาขา", placeholder: "เช่น สำนักงานใหญ่" },
  { key: "address", label: "ที่อยู่ตามทะเบียน" },
  { key: "phone", label: "เบอร์โทร" },
];

/**
 * เอกสารค่าบริการ (ใบเสนอราคา / ใบแจ้งหนี้ / ใบเสร็จ) — ร้านกรอกข้อมูลออกเอกสารครั้งเดียว
 * ใช้ทำบัญชี/ยื่นภาษีได้ · เอกสารออกให้เองตอนส่งบิลและตอนอนุมัติสลิป
 */
function BillDocsCard({ isOwner }: { isOwner: boolean }) {
  const [buyer, setBuyer] = useState<DocBuyer | null>(null);
  const [saved, setSaved] = useState(false);
  const [docs, setDocs] = useState<ShopDoc[]>([]);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/subscription/docs").catch(() => null);
    if (!res?.ok) return;
    const d = await res.json();
    setBuyer(d.buyer);
    setSaved(!!d.saved);
    setDocs(d.docs || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    if (!buyer) return;
    setBusy(true);
    try {
      const res = await fetch("/api/subscription/docs", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buyer),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) return toast(d.error || "บันทึกไม่สำเร็จ", "error");
      setBuyer(d.buyer);
      setSaved(true);
      setEditing(false);
      toast("บันทึกข้อมูลออกเอกสารแล้ว", "success");
    } finally {
      setBusy(false);
    }
  };

  if (!buyer) return null;
  return (
    <section>
      <SectionLabel>เอกสารค่าบริการ (ใบเสนอราคา / ใบแจ้งหนี้ / ใบเสร็จ)</SectionLabel>
      <div className="space-y-3 rounded-petflow bg-card p-4 text-sm text-brown shadow-petflow-sm">
        {editing ? (
          <div className="space-y-2">
            {BUYER_FIELDS.map((f) => (
              <label key={f.key} className="block text-xs font-bold text-brown-soft">
                {f.label}
                {f.key === "address" ? (
                  <textarea
                    rows={2}
                    value={buyer[f.key] || ""}
                    onChange={(e) => setBuyer({ ...buyer, [f.key]: e.target.value })}
                    className="mt-1 w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2 text-sm font-normal text-brown"
                  />
                ) : (
                  <input
                    value={buyer[f.key] || ""}
                    placeholder={f.placeholder}
                    inputMode={f.key === "taxId" || f.key === "phone" ? "numeric" : undefined}
                    onChange={(e) => setBuyer({ ...buyer, [f.key]: e.target.value })}
                    className="mt-1 w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2 text-sm font-normal text-brown"
                  />
                )}
              </label>
            ))}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={save}
                className="flex-1 rounded-full bg-latte-deep py-2.5 text-sm font-extrabold text-white disabled:opacity-40"
              >
                บันทึก
              </button>
              <button type="button" onClick={() => setEditing(false)} className="rounded-full border border-petflow-line px-4 text-sm font-bold">
                ยกเลิก
              </button>
            </div>
          </div>
        ) : (
          <div>
            <p className="text-xs font-bold text-brown-soft">ออกเอกสารในนาม {saved ? "" : "(ยังไม่ได้ยืนยัน)"}</p>
            <p className="font-bold">
              {buyer.name || "-"}
              {buyer.branch ? ` (${buyer.branch})` : ""}
            </p>
            {buyer.taxId && <p className="text-xs">เลขประจำตัวผู้เสียภาษี {buyer.taxId}</p>}
            {buyer.address && <p className="whitespace-pre-line text-xs">{buyer.address}</p>}
            {isOwner && (
              <button type="button" onClick={() => setEditing(true)} className="mt-1 text-xs font-bold text-latte-deep underline">
                {saved ? "แก้ข้อมูลออกเอกสาร" : "ตรวจและยืนยันข้อมูลออกเอกสาร"}
              </button>
            )}
          </div>
        )}
        {docs.length > 0 ? (
          <ul className="divide-y divide-petflow-line border-t border-petflow-line">
            {docs.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <p className="text-sm font-bold">
                    {DOC_LABEL[d.kind]} {d.docNo}
                  </p>
                  <p className="text-[11px] text-brown-soft">
                    {thaiDate(d.issuedAt)} · {d.amount.toLocaleString()} บาท
                  </p>
                </div>
                <a href={d.url} target="_blank" rel="noreferrer" className="shrink-0 text-xs font-bold text-latte-deep underline">
                  เปิด / PDF
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-brown-soft">ยังไม่มีเอกสาร ใบแจ้งหนี้ออกให้ตอนส่งบิล ใบเสร็จออกให้ตอนอนุมัติสลิป</p>
        )}
      </div>
    </section>
  );
}

/** ค่าบริการ PetFlow — ร้านเลือกแพ็กเกจ โอนเงิน อัปสลิป แล้วรอผู้ดูแลระบบอนุมัติ */
export default function SubscriptionPage() {
  const [data, setData] = useState<Data | null>(null);
  const [plan, setPlan] = useState<Plan>("month");
  // แพ็กเกจกี่สาขา — ยังไม่เลือกเอง = ตามแพ็กเกจที่ร้านใช้อยู่ (ร้าน 2 สาขาต่ออายุแล้วไม่หลุดเป็น 1 สาขาเอง)
  const [tierPick, setTierPick] = useState<1 | 2 | null>(null);
  const [slip, setSlip] = useState("");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const isOwner = typeof window !== "undefined" && sessionStorage.getItem("petflow-role") !== "staff";

  const load = useCallback(async () => {
    const res = await fetch("/api/subscription").catch(() => null);
    if (res?.ok) setData(await res.json());
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const pickFile = async (file?: File) => {
    if (!file) return;
    try {
      setSlip(await shrinkImage(file));
    } catch {
      toast("เปิดรูปไม่ได้ ลองรูปอื่นนะคะ", "error");
    }
  };

  const has2 = !!data && (data.settings.monthly2 > 0 || data.settings.yearly2 > 0);
  const tier: 1 | 2 = has2 ? tierPick ?? (data && data.branchLimit >= 2 ? 2 : 1) : 1;

  const send = async () => {
    if (!slip) return toast("แนบรูปสลิปก่อนนะคะ", "error");
    setSending(true);
    try {
      const res = await fetch("/api/subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan, branches: tier, slip, note }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) return toast(d.error || "ส่งไม่สำเร็จ", "error");
      toast("ส่งสลิปแล้ว รออนุมัติสักครู่นะคะ", "success");
      setSlip("");
      setNote("");
      load();
    } finally {
      setSending(false);
    }
  };

  if (!data) return <p className="py-10 text-center text-sm text-brown-soft">กำลังโหลด…</p>;
  const s = data.settings;
  const priceOf = (p: Plan) => (tier === 2 ? (p === "year" ? s.yearly2 : s.monthly2) : p === "year" ? s.yearly : s.monthly);
  const price = priceOf(plan);
  const pending = data.payments.some((p) => p.status === "pending");

  return (
    <div className="space-y-5 pb-6">
      <div>
        <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">Subscription</p>
        <h1 className="text-xl font-extrabold text-petflow-chocolate">ค่าบริการ PetFlow</h1>
      </div>

      <div
        className={`rounded-petflow p-4 shadow-petflow-sm ${data.overdue ? "bg-red-50 text-red-800" : "bg-card text-brown"}`}
      >
        {data.dueDate ? (
          <>
            <p className="text-xs font-bold opacity-70">{data.overdue ? "เลยวันครบกำหนดแล้ว" : "ใช้งานได้ถึง"}</p>
            <p className="text-lg font-extrabold">{thaiDate(data.dueDate)}</p>
            {data.overdue && (
              <p className="mt-1 text-xs font-bold">
                ร้านถูกระงับชั่วคราว ลูกค้าจองไม่ได้ ชำระแล้วอัปสลิปด้านล่าง อนุมัติแล้วเปิดใช้ต่อได้ทันที
              </p>
            )}
          </>
        ) : (
          <p className="text-sm font-bold">ยังไม่มีรอบชำระ — ชำระครั้งแรกแล้วระบบนับรอบให้เอง</p>
        )}
        <p className="mt-2 text-xs font-bold">
          แพ็กเกจตอนนี้: {data.branchLimit >= 2 ? `${data.branchLimit} สาขา (ใช้ฟังก์ชันหลายสาขาได้)` : "1 สาขา"}
        </p>
        {pending && <p className="mt-2 text-xs font-bold">⏳ มีสลิปรอผู้ดูแลระบบอนุมัติอยู่</p>}
      </div>

      <BillLineCard isOwner={isOwner} />

      <BillDocsCard isOwner={isOwner} />

      {isOwner && (
        <section>
          <SectionLabel>ชำระค่าบริการ</SectionLabel>
          <div className="space-y-4 rounded-petflow bg-card p-4 shadow-petflow-sm">
            {has2 && (
              <div>
                <p className="mb-1.5 text-xs font-bold text-brown-soft">ร้านมีกี่สาขา</p>
                <div className="grid grid-cols-2 gap-2">
                  {([1, 2] as const).map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setTierPick(n)}
                      className={`rounded-petflow-sm border-2 p-3 text-left ${
                        tier === n ? "border-latte-deep bg-latte/10" : "border-petflow-line"
                      }`}
                    >
                      <p className="text-sm font-extrabold text-petflow-chocolate">{n} สาขา</p>
                      <p className="text-xs text-brown-soft">
                        {n === 1 ? "ร้านสาขาเดียว" : "เปิดฟังก์ชันหลายสาขา แยกห้อง คิว บิล และยอดตามสาขา"}
                      </p>
                    </button>
                  ))}
                </div>
                {tier === 1 && data.branchLimit >= 2 && (
                  <p className="mt-1.5 text-[11px] font-bold text-wait">
                    ถ้าต่ออายุแบบ 1 สาขา ฟังก์ชันหลายสาขาจะปิด ข้อมูลทุกสาขาจะนับรวมเป็นสาขาแรก
                  </p>
                )}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              {(["month", "year"] as Plan[]).map((p) => {
                const amount = priceOf(p);
                const monthAmount = priceOf("month");
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPlan(p)}
                    className={`rounded-petflow-sm border-2 p-3 text-left ${
                      plan === p ? "border-latte-deep bg-latte/10" : "border-petflow-line"
                    }`}
                  >
                    <p className="text-sm font-extrabold text-petflow-chocolate">{PLAN_LABEL[p]}</p>
                    <p className="text-xs text-brown-soft">
                      {amount ? `${amount.toLocaleString()} บาท` : "สอบถามราคา"}
                      {p === "year" && monthAmount > 0 && amount > 0 && amount < monthAmount * 12
                        ? ` · ประหยัด ${(monthAmount * 12 - amount).toLocaleString()} บาท`
                        : ""}
                    </p>
                  </button>
                );
              })}
            </div>

            {(s.accountNo || s.promptpay) && (
              <div className="rounded-petflow-sm bg-paper p-3 text-sm text-brown">
                <p className="text-xs font-bold text-brown-soft">โอนเงิน {price ? `${price.toLocaleString()} บาท` : ""} มาที่</p>
                {s.accountNo && (
                  <p className="font-bold">
                    {s.bankName} {s.accountNo}
                    {s.accountName && <span className="font-normal"> · {s.accountName}</span>}
                  </p>
                )}
                {s.promptpay && <p className="font-bold">พร้อมเพย์ {s.promptpay}</p>}
                {s.note && <p className="mt-1 text-xs text-brown-soft">{s.note}</p>}
              </div>
            )}

            <label className="block">
              <span className="text-xs font-bold text-brown-soft">รูปสลิป</span>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => pickFile(e.target.files?.[0])}
                className="mt-1 block w-full text-xs"
              />
            </label>
            {slip && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={slip} alt="สลิป" className="max-h-64 rounded-petflow-sm border border-petflow-line" />
            )}
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="หมายเหตุ (ถ้ามี)"
              className="w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2 text-sm"
            />
            <button
              type="button"
              disabled={sending || !slip}
              onClick={send}
              className="w-full rounded-full bg-latte-deep py-3 text-sm font-extrabold text-white disabled:opacity-40"
            >
              {sending ? "กำลังส่ง…" : "ส่งสลิปให้ตรวจ"}
            </button>
          </div>
        </section>
      )}

      {data.payments.length > 0 && (
        <section>
          <SectionLabel>ประวัติการชำระ</SectionLabel>
          <ul className="divide-y divide-petflow-line rounded-petflow bg-card shadow-petflow-sm">
            {data.payments.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <div className="min-w-0">
                  <p className="font-bold text-brown">
                    {PLAN_LABEL[p.plan]}
                    {(p.branches || 1) >= 2 ? ` ${p.branches} สาขา` : ""} · {p.amount.toLocaleString()} บาท
                  </p>
                  <p className="text-[11px] text-brown-soft">
                    ส่งเมื่อ {thaiDate(p.createdAt)}
                    {p.status === "approved" && p.dueAfter ? ` · ใช้ได้ถึง ${thaiDate(p.dueAfter)}` : ""}
                    {p.decidedNote ? ` · ${p.decidedNote}` : ""}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {p.slipUrl && (
                    <a href={p.slipUrl} target="_blank" rel="noreferrer" className="text-xs font-bold text-latte-deep underline">
                      สลิป
                    </a>
                  )}
                  <span className="text-xs font-bold">{STATUS_LABEL[p.status]}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
