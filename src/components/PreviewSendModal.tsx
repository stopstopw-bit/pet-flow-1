"use client";

import { useEffect, useMemo, useState } from "react";
import { useConfig } from "@/components/ConfigProvider";
import { toast } from "@/components/Toast";
import { copyTextOptions, copyToClipboard, countImages, messagesToPlainText } from "@/lib/flex-to-text";
import { FlexPreviewStack } from "@/components/FlexPreview";
import { Icon } from "@/components/Icon";
import { runWithCardLang, type CardLangChoice } from "@/lib/card-lang-client";

/** พรีวิวการ์ดก่อนส่งจริง — ใช้ร่วมกันทั้งปุ่มส่งเดี่ยวและส่งชุดการ์ด */
export function PreviewSendModal({
  messages,
  skipped,
  recipients,
  sending,
  onConfirm,
  onCancel,
  forceCopy,
}: {
  messages: Record<string, unknown>[];
  skipped?: string[];
  /** ส่งแบบกลุ่ม — ชื่อผู้รับที่เลือกไว้ แสดงใต้การ์ด */
  recipients?: string[];
  sending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  /** โชว์ปุ่มก๊อปข้อความเต็มเสมอ (รายการการ์ดที่ส่งไม่ถึง — ก๊อปไปส่งเองคือจุดประสงค์หลัก) */
  forceCopy?: boolean;
}) {
  // ภาษาการ์ด: ตามที่ลูกค้าตั้งไว้ (ค่าเริ่มต้น) / บังคับไทย / บังคับอังกฤษ
  const [lang, setLang] = useState<CardLangChoice>("auto");
  const [enMessages, setEnMessages] = useState<Record<string, unknown>[] | null>(null);
  const [translating, setTranslating] = useState(false);
  const [translateFailed, setTranslateFailed] = useState(false);
  /** ร้านเปิดการ์ดภาษาอังกฤษไว้ไหม (ตั้งค่า › อัตโนมัติ) — ปิด = ไม่โชว์ตัวเลือกภาษา */
  const [langEnabled, setLangEnabled] = useState(false);
  useEffect(() => {
    fetch("/api/line/translate")
      .then((r) => r.json().catch(() => null))
      .then((d) => setLangEnabled(d?.enabled === true))
      .catch(() => {});
  }, []);
  /** แปลได้บางข้อความ — ที่เหลือยังเป็นไทย */
  const [partial, setPartial] = useState(false);

  // เลือก EN → ขอฉบับแปลมาโชว์ให้เห็นก่อนส่ง
  useEffect(() => {
    setEnMessages(null);
    setTranslateFailed(false);
    setPartial(false);
  }, [messages]);
  useEffect(() => {
    if (lang !== "en" || enMessages || translating) return;
    setTranslating(true);
    fetch("/api/line/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages }),
    })
      .then((r) => r.json().catch(() => null))
      .then((d) => {
        if (Array.isArray(d?.messages)) {
          setEnMessages(d.messages);
          setPartial(typeof d.translated === "number" && d.translated < d.total);
        } else setTranslateFailed(true);
      })
      .catch(() => setTranslateFailed(true))
      .finally(() => setTranslating(false));
  }, [lang, messages, enMessages, translating]);

  const shown = lang === "en" && enMessages ? enMessages : messages;

  // ก๊อปข้อความเต็ม — สำรองไว้วางส่งเองในแชท LINE (เช่นโควตาข้อความ LINE เต็ม)
  // ร้านเปิดเองที่ /admin/cards › ข้อความก๊อปส่งเอง (ค่าเริ่มต้น ปิด) + ตั้งหัว/ท้ายข้อความได้
  const { config } = useConfig();
  const copyStyle = config.cards?.copyText;
  const copyOn = forceCopy === true || copyStyle?.show?.enabled === true;
  const copyLang: "th" | "en" = lang === "en" && enMessages ? "en" : "th";
  const plainText = useMemo(
    () => (copyOn ? messagesToPlainText(shown, copyTextOptions(copyStyle, copyLang)) : ""),
    [copyOn, shown, copyStyle, copyLang]
  );
  const imageCount = countImages(shown);
  const [showText, setShowText] = useState(false);
  const copyAll = async () => {
    const ok = await copyToClipboard(plainText);
    if (ok) toast("ก๊อปข้อความแล้ว — วางในแชท LINE ของลูกค้าได้เลย");
    else {
      setShowText(true);
      toast("ก๊อปอัตโนมัติไม่ได้ — กดค้างที่ข้อความด้านล่างเพื่อก๊อปเองนะคะ");
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/50 sm:items-center sm:p-3"
      onClick={onCancel}
    >
      <div
        className="max-h-[90vh] w-full max-w-sm overflow-y-auto rounded-t-[28px] bg-paper px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3 shadow-petflow sm:rounded-petflow sm:pb-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-petflow-line sm:hidden" />
        <div className="mb-3 text-center">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">Preview</p>
          <p className="flex items-center justify-center gap-1.5 text-sm font-extrabold text-petflow-chocolate">
            <Icon name="eye" size={16} />
            ตัวอย่างที่ลูกค้าจะเห็นใน LINE
          </p>
        </div>

        {langEnabled && (
          <div className="mb-3">
            <p className="mb-1 text-center text-[11px] font-bold text-brown-soft">ภาษาการ์ด</p>
            <div className="flex gap-1 rounded-full bg-card p-1 shadow-petflow-sm" role="radiogroup" aria-label="ภาษาการ์ด">
              {(
                [
                  ["auto", "ตามภาษาลูกค้า"],
                  ["th", "ไทย"],
                  ["en", "English"],
                ] as const
              ).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={lang === v}
                  onClick={() => setLang(v)}
                  disabled={sending}
                  className={`min-h-[36px] flex-1 rounded-full text-xs font-bold transition ${
                    lang === v ? "bg-latte-deep text-card" : "text-brown-soft"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="mt-1 text-center text-[10px] text-brown-faint">
              {lang === "auto"
                ? "ลูกค้าที่ร้านตั้งภาษาอังกฤษไว้ (หน้าลูกค้า) ได้การ์ดอังกฤษ คนอื่นได้ภาษาไทย"
                : lang === "en"
                  ? translating
                    ? "กำลังเตรียมการ์ดภาษาอังกฤษ…"
                    : translateFailed
                      ? "⚠️ เตรียมตัวอย่างไม่สำเร็จ — ถ้าส่ง ระบบจะสลับเป็นอังกฤษให้ตอนส่ง"
                      : partial
                        ? "เป็นอังกฤษเกือบหมด ข้อความที่ร้านพิมพ์เอง (เช่น ชื่อโปร) ยังเป็นไทย"
                        : "ส่งการ์ดภาษาอังกฤษครั้งนี้ครั้งเดียว (ตั้งถาวรได้ที่หน้าลูกค้า)"
                  : recipients
                    ? "ส่งการ์ดภาษาไทย ทุกคน"
                    : "ส่งการ์ดภาษาไทยครั้งนี้"}
            </p>
          </div>
        )}

        <FlexPreviewStack messages={shown} />

        {recipients && (
          <div className="mt-3 rounded-petflow-sm bg-card px-3 py-2 text-[11px] shadow-petflow-sm">
            <p className="flex items-center gap-1.5 font-extrabold text-petflow-chocolate">
              <Icon name="users" size={14} />
              ส่งหา {recipients.length} คน
            </p>
            <p className="mt-0.5 line-clamp-3 text-brown-soft">{recipients.join(", ")}</p>
          </div>
        )}

        {skipped && skipped.length > 0 && (
          <p className="mt-3 flex items-start gap-2 rounded-petflow-sm bg-wait/10 px-3 py-2 text-[11px] font-bold text-wait">
            <Icon name="alert" size={16} />
            ข้ามให้: {skipped.join(", ")}
          </p>
        )}

        {plainText && (
          <div className="mt-3 rounded-petflow-sm bg-card px-3 py-2 shadow-petflow-sm">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={copyAll}
                className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-petflow-sm bg-latte-deep text-xs font-extrabold text-card"
              >
                📋 ก๊อปข้อความเต็ม
              </button>
              <button
                type="button"
                onClick={() => setShowText((v) => !v)}
                className="min-h-[40px] rounded-petflow-sm px-3 text-xs font-bold text-brown-soft"
              >
                {showText ? "ซ่อน" : "ดูข้อความ"}
              </button>
            </div>
            <p className="mt-1 text-[10px] text-brown-faint">
              ส่งการ์ดไม่ได้ (เช่นโควตาข้อความ LINE เต็ม) ก๊อปไปวางในแชทลูกค้าเองได้
              {lang === "en" && enMessages ? " · ฉบับภาษาอังกฤษ" : lang === "auto" && langEnabled ? " · ลูกค้าภาษาอังกฤษ กด English ก่อนก๊อป" : ""}
              {imageCount > 0 ? ` · มีรูป ${imageCount} รูป ส่งรูปแยกเอง` : ""}
            </p>
            {showText && (
              <textarea
                readOnly
                value={plainText}
                rows={Math.min(14, plainText.split("\n").length + 1)}
                className="mt-2 w-full rounded-petflow-sm bg-paper p-2 text-[11px] leading-relaxed text-brown"
                onFocus={(e) => e.currentTarget.select()}
              />
            )}
          </div>
        )}

        <div className="sticky bottom-0 -mx-4 mt-4 flex gap-2 bg-paper px-4 pt-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={sending}
            className="min-h-[44px] flex-1 rounded-petflow-sm bg-card py-3 text-sm font-bold text-brown shadow-petflow-sm disabled:opacity-50"
          >
            ยกเลิก
          </button>
          <button
            type="button"
            onClick={() => runWithCardLang(lang, onConfirm)}
            disabled={sending || (lang === "en" && translating)}
            className="flex min-h-[44px] flex-[1.4] items-center justify-center gap-2 rounded-petflow-sm bg-[#06C755] py-3 text-sm font-extrabold text-white disabled:opacity-50"
          >
            {!sending && <Icon name="send" size={16} />}
            {sending ? "กำลังส่ง…" : recipients ? `ยืนยันส่ง ${recipients.length} คน` : "ยืนยันส่งจริง"}
          </button>
        </div>
      </div>
    </div>
  );
}
