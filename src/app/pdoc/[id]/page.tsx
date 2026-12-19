"use client";

import { use, useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { Toaster } from "@/components/Toast";
import { DocPdfButton, InvoiceDocument, docTitle, type Data, type Kind } from "@/components/InvoiceDocument";

/**
 * เอกสารค่าบริการระบบที่ส่งให้ร้านทาง LINE (ใบเสนอราคา / ใบแจ้งหนี้ / ใบเสร็จ)
 * หน้าตาเดียวกับเอกสารที่ร้านออกให้ลูกค้า · บันทึกเป็น PDF ได้ในปุ่มเดียว
 */
export default function PlatformDocPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [res, setRes] = useState<{ kind: Kind; data: Data } | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "missing">("loading");

  useEffect(() => {
    fetch(`/api/pdoc?id=${encodeURIComponent(id)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { kind: Kind; data: Data } | null) => {
        setRes(d);
        setState(d ? "ok" : "missing");
      })
      .catch(() => setState("missing"));
  }, [id]);

  if (state === "loading") return <p className="py-16 text-center text-sm text-brown-soft">กำลังเปิดเอกสาร…</p>;
  if (!res) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-6 text-center">
        <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-paper text-brown-soft">
          <Icon name="receipt" size={26} />
        </span>
        <p className="text-base font-extrabold text-petflow-chocolate">เปิดเอกสารไม่ได้</p>
        <p className="mt-1 text-sm text-brown-soft">ลิงก์อาจไม่ครบ ลองกดจากข้อความใน LINE อีกครั้งนะคะ</p>
      </main>
    );
  }

  const { kind, data } = res;
  const title = docTitle(kind, false);
  const copies = ["ต้นฉบับ"] as const;

  return (
    <main className="min-h-screen bg-cream pb-28">
      <header className="mx-auto max-w-[800px] px-4 pb-3 pt-5 print:hidden">
        <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">{title.en}</p>
        <p className="truncate text-base font-extrabold text-petflow-chocolate">
          {title.th} · {data.doc.buyer?.name}
        </p>
      </header>
      <div className="px-3 sm:px-4">
        <InvoiceDocument data={data} kind={kind} copies={copies} />
      </div>
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-petflow-line bg-card/95 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 backdrop-blur print:hidden">
        <div className="mx-auto max-w-md">
          <DocPdfButton
            data={data}
            kind={kind}
            copies={copies}
            label="ดาวน์โหลด PDF"
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-petflow-chocolate text-base font-extrabold text-card disabled:opacity-60"
          />
        </div>
      </div>
      <Toaster />
    </main>
  );
}
