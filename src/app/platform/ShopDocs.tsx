"use client";

import { useCallback, useEffect, useState } from "react";

type Doc = { id: string; kind: "quote" | "invoice" | "receipt"; docNo: string; amount: number; issuedAt: string; url: string };
type File = { id: string; title: string; mime: string; createdAt: string };
const KIND = { quote: "ใบเสนอราคา", invoice: "ใบแจ้งหนี้", receipt: "ใบเสร็จ" };
const day = (iso: string) => new Date(new Date(iso).getTime() + 7 * 3600_000).toISOString().slice(0, 10);

function readFile(file: globalThis.File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ""));
    r.onerror = () => reject(new Error("อ่านไฟล์ไม่ได้"));
    r.readAsDataURL(file);
  });
}

/** 📁 เอกสารของร้าน (ในทะเบียนร้าน) — เอกสารที่ระบบออกให้ + ไฟล์ที่ผู้ดูแลระบบแนบเอง เช่น สัญญา */
export default function ShopDocs({ tenantId }: { tenantId: string }) {
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const apply = (d: { docs?: Doc[]; files?: File[] }) => {
    setDocs(d.docs || []);
    setFiles(d.files || []);
  };

  const load = useCallback(async () => {
    const res = await fetch(`/api/platform/registry/${encodeURIComponent(tenantId)}`).catch(() => null);
    if (res?.ok) apply(await res.json());
    else setDocs([]);
  }, [tenantId]);

  useEffect(() => {
    load();
  }, [load]);

  const upload = async (f?: globalThis.File) => {
    if (!f) return;
    if (f.size > 3 * 1024 * 1024) return setErr("ไฟล์ใหญ่เกิน 3MB");
    setBusy(true);
    setErr("");
    try {
      const res = await fetch(`/api/platform/registry/${encodeURIComponent(tenantId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim() || f.name, file: await readFile(f) }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) return setErr(d.error || "แนบไม่สำเร็จ");
      apply(d);
      setTitle("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "แนบไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (f: File) => {
    if (!confirm(`ลบไฟล์ "${f.title}"?`)) return;
    const res = await fetch(`/api/platform/registry/${encodeURIComponent(tenantId)}?file=${encodeURIComponent(f.id)}`, {
      method: "DELETE",
    });
    if (res.ok) apply(await res.json());
  };

  return (
    <section className="rounded-petflow-sm bg-black/20 p-3">
      <p className="mb-2 text-xs font-extrabold text-white/80">📁 เอกสารของร้าน</p>
      {docs === null ? (
        <p className="text-[11px] text-white/40">กำลังโหลด…</p>
      ) : (
        <>
          <p className="mb-1 text-[11px] font-bold text-white/60">เอกสารที่ระบบออกให้</p>
          {docs.length === 0 ? (
            <p className="text-[11px] text-white/40">ยังไม่มี</p>
          ) : (
            <ul className="mb-2 space-y-0.5 text-[11px]">
              {docs.map((d) => (
                <li key={d.id} className="flex justify-between gap-2">
                  <span>
                    {day(d.issuedAt)} · {KIND[d.kind]} {d.docNo} · {d.amount.toLocaleString()} บาท
                  </span>
                  <a href={d.url} target="_blank" rel="noreferrer" className="shrink-0 text-latte-deep underline">
                    เปิด
                  </a>
                </li>
              ))}
            </ul>
          )}
          <p className="mb-1 mt-2 text-[11px] font-bold text-white/60">ไฟล์ที่แนบเอง (สัญญา เอกสารที่ออกนอกระบบ ฯลฯ)</p>
          {files.length > 0 && (
            <ul className="mb-2 space-y-0.5 text-[11px]">
              {files.map((f) => (
                <li key={f.id} className="flex justify-between gap-2">
                  <span>
                    {day(f.createdAt)} · {f.mime === "application/pdf" ? "📄" : "🖼️"} {f.title}
                  </span>
                  <span className="flex shrink-0 gap-2">
                    <a href={`/api/platform/registry/file?id=${encodeURIComponent(f.id)}`} target="_blank" rel="noreferrer" className="text-latte-deep underline">
                      เปิด
                    </a>
                    <button type="button" onClick={() => remove(f)} className="text-white/40 underline">
                      ลบ
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="ชื่อเอกสาร เช่น สัญญาใช้บริการ"
              className="min-w-0 flex-1 rounded border border-white/15 bg-black/30 px-2 py-1 text-[11px] text-white"
            />
            <label className={`cursor-pointer rounded-full bg-latte/20 px-3 py-1 text-[11px] font-extrabold text-latte-deep ${busy ? "opacity-40" : ""}`}>
              {busy ? "กำลังแนบ…" : "📎 แนบไฟล์ (รูป/PDF)"}
              <input
                type="file"
                accept="image/*,application/pdf"
                disabled={busy}
                className="hidden"
                onChange={(e) => {
                  upload(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
          </div>
          {err && <p className="mt-1 text-[11px] text-red-300">{err}</p>}
        </>
      )}
    </section>
  );
}
