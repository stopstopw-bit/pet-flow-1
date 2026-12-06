"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Icon } from "@/components/Icon";
import { toast } from "@/components/Toast";
import { FlexPreviewStack } from "@/components/FlexPreview";
import { toJpegDataUrl } from "@/lib/image-convert";
import { BROADCAST_ACTIONS, broadcastActionLabel, type BroadcastActionId } from "@/lib/broadcast-constants";
import {
  CUSTOM_CARD_BUTTON_MAX,
  CUSTOM_CARD_DEFAULT_COLORS,
  CUSTOM_CARD_MAX,
  CUSTOM_CARD_VARS,
  buildCustomCardFlex,
  customCardButtons,
  customCardProblem,
  describeSchedule,
  newCustomCard,
  readCustomCards,
  type CustomCard,
  type CustomCardButton,
  type CustomCardSchedule,
} from "@/lib/custom-cards";

const FIELD =
  "w-full rounded-petflow-sm border border-petflow-line bg-paper px-3 py-2.5 text-sm text-petflow-chocolate focus:border-latte-deep";
const LABEL = "mb-1 block text-[11px] font-bold text-brown-soft";
const SWATCHES = ["#6e2f48", "#bd3a6a", "#5C4033", "#C77D4A", "#E2A93B", "#D46A6A", "#6E8FC7", "#8A6FB5", "#2F2F2F", "#FFFFFF"];
const HOURS = Array.from({ length: 24 }, (_, h) => h);
/** ปุ่มลัดในแอปที่ใช้ได้ (คูปองตั้งที่หน้าโปรโมชั่นแทน) */
const APP_ACTIONS = BROADCAST_ACTIONS.filter((a) => a.id !== "coupons");

/** ตัวอย่างคำแทนในพรีวิว */
const SAMPLE_VARS = { customer: "คุณมาย", cat: "น้องส้ม", date: "12 ธ.ค. 2026", checkout: "15 ธ.ค. 2026", shop: "ร้านของเรา" };

function ColorPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {SWATCHES.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={c}
          onClick={() => onChange(c)}
          className={`h-8 w-8 rounded-full border ${value.toLowerCase() === c.toLowerCase() ? "ring-2 ring-latte-deep ring-offset-2" : "border-petflow-line"}`}
          style={{ backgroundColor: c }}
        />
      ))}
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 w-10 cursor-pointer rounded border border-petflow-line bg-paper"
        aria-label="เลือกสีเอง"
      />
    </div>
  );
}

export default function CustomCardsPage() {
  const [cards, setCards] = useState<CustomCard[]>([]);
  const [shopName, setShopName] = useState("");
  // เปิด/ปิดทั้งร้าน (automation.customCards) — ไม่มีค่า = ปิด
  const [enabled, setEnabled] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    fetch("/api/config")
      .then((r) => r.json())
      .then((d) => {
        setCards(readCustomCards(d.config?.customCards));
        setShopName(d.config?.business?.name || "");
        setEnabled(d.config?.automation?.customCards === true);
        const want = new URLSearchParams(window.location.search).get("id");
        if (want) setActiveId(want);
      })
      .finally(() => setLoaded(true));
  }, []);

  const card = cards.find((c) => c.id === activeId) || null;
  const patch = (p: Partial<CustomCard>) => {
    if (!card) return;
    setCards((prev) => prev.map((c) => (c.id === card.id ? { ...c, ...p } : c)));
    setDirty(true);
  };
  const patchSchedule = (p: Partial<CustomCardSchedule>) =>
    patch({ schedule: { ...(card?.schedule || newCustomCard().schedule!), ...p } });
  const patchButton = (i: number, p: Partial<CustomCardButton>) =>
    patch({ buttons: (card?.buttons || []).map((b, j) => (j === i ? { ...b, ...p } : b)) });

  const addCard = () => {
    if (cards.length >= CUSTOM_CARD_MAX) {
      toast(`สร้างได้สูงสุด ${CUSTOM_CARD_MAX} ใบ`, "error");
      return;
    }
    const c = newCustomCard();
    setCards((prev) => [...prev, c]);
    setActiveId(c.id);
    setDirty(true);
  };
  const duplicate = () => {
    if (!card || cards.length >= CUSTOM_CARD_MAX) return;
    const c = { ...card, id: newCustomCard().id, name: `${card.name} (สำเนา)`, schedule: { ...card.schedule!, enabled: false } };
    setCards((prev) => [...prev, c]);
    setActiveId(c.id);
    setDirty(true);
  };
  const remove = () => {
    if (!card || !confirm(`ลบการ์ด "${card.name}"? (กดบันทึกถึงจะลบจริง)`)) return;
    setCards((prev) => prev.filter((c) => c.id !== card.id));
    setActiveId(null);
    setDirty(true);
  };

  const save = async () => {
    const bad = cards.find((c) => c.active && customCardProblem(c));
    if (bad) {
      setActiveId(bad.id);
      toast(`การ์ด "${bad.name}": ${customCardProblem(bad)}`, "error");
      return;
    }
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const res = await fetch("/api/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patch: { customCards: cards.map((c) => ({ ...c, updatedAt: now })) } }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        // รูปที่อัปโหลดถูกย้ายขึ้นที่เก็บไฟล์แล้ว — ใช้ลิงก์ใหม่จากเซิร์ฟเวอร์
        setCards(readCustomCards(d.config?.customCards));
        setDirty(false);
        toast("✅ บันทึกแล้ว", "success");
      } else {
        toast("บันทึกไม่สำเร็จ — ลองใหม่อีกครั้ง", "error");
      }
    } finally {
      setSaving(false);
    }
  };

  const toggleEnabled = async (v: boolean) => {
    setToggling(true);
    try {
      const res = await fetch("/api/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patch: { automation: { customCards: v } } }),
      });
      if (res.ok) {
        setEnabled(v);
        toast(v ? "เปิดใช้การ์ดที่สร้างเองแล้ว" : "ปิดการ์ดที่สร้างเองแล้ว — ไม่ส่งอะไรเพิ่ม", "success");
      } else {
        toast("บันทึกไม่สำเร็จ — ลองใหม่อีกครั้ง", "error");
      }
    } finally {
      setToggling(false);
    }
  };

  const onImage = async (file: File) => {
    try {
      patch({ imageUrl: await toJpegDataUrl(file, 1200) });
    } catch {
      toast("อ่านรูปไม่ได้ — ลองรูปอื่น", "error");
    }
  };

  const preview = useMemo(() => {
    if (!card) return null;
    return buildCustomCardFlex(
      card,
      { ...SAMPLE_VARS, shop: shopName || SAMPLE_VARS.shop },
      customCardButtons(card, () => "https://example.com")
    );
  }, [card, shopName]);

  if (!loaded) return <p className="py-10 text-center text-sm text-brown-soft">กำลังโหลด…</p>;

  const saveBtn = (
    <button
      type="button"
      disabled={saving || !dirty}
      onClick={save}
      className="sticky top-2 z-20 flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-petflow-chocolate px-4 text-sm font-bold text-card shadow-petflow-sm disabled:bg-card disabled:text-brown-soft"
    >
      <Icon name="check" size={18} strokeWidth={2.2} />
      {saving ? "กำลังบันทึก…" : dirty ? "บันทึก" : "บันทึกแล้ว"}
    </button>
  );

  return (
    <div>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href="/admin/cards" className="mb-1 inline-flex items-center gap-1 text-xs font-bold text-brown-soft">
            <Icon name="back" size={14} /> ปรับแต่งการ์ด LINE
          </Link>
          <h1 className="text-xl font-extrabold text-petflow-chocolate">การ์ดที่สร้างเอง</h1>
          <p className="mt-0.5 text-xs text-brown-soft">
            ออกแบบการ์ดใบใหม่เอง แล้วเลือกว่าจะกดส่งเอง ส่งหาหลายคน หรือให้ระบบส่งเองก่อน/หลังวันนัด
          </p>
        </div>
        {saveBtn}
      </div>

      {/* ── เปิด/ปิดทั้งร้าน ── */}
      <label
        className={`mb-4 flex items-start gap-3 rounded-petflow px-4 py-3 shadow-petflow-sm ${enabled ? "bg-card" : "bg-honey/20"}`}
      >
        <input
          type="checkbox"
          className="mt-1 h-4 w-4"
          checked={enabled}
          disabled={toggling}
          onChange={(e) => void toggleEnabled(e.target.checked)}
        />
        <span>
          <span className="block text-sm font-extrabold text-petflow-chocolate">เปิดใช้การ์ดที่สร้างเอง</span>
          <span className="block text-[11px] text-brown-soft">
            {enabled
              ? "การ์ดที่เปิดไว้โผล่ในปุ่มส่ง LINE / ส่งหลายคน และการ์ดที่ตั้งเวลาไว้ระบบส่งให้เอง"
              : "ตอนนี้ปิดอยู่ — สร้าง/แก้การ์ดเตรียมไว้ได้ แต่ยังไม่โผล่ให้ส่ง และระบบไม่ส่งอัตโนมัติ (เปิดที่นี่ หรือ ตั้งค่า › อัตโนมัติ)"}
          </span>
        </span>
      </label>

      {/* ── รายการการ์ด ── */}
      <div className="mb-4 rounded-petflow bg-card p-3 shadow-petflow-sm">
        {cards.length === 0 ? (
          <p className="px-2 py-4 text-center text-xs text-brown-soft">ยังไม่มีการ์ด — กด &quot;สร้างการ์ดใหม่&quot; เพื่อเริ่ม</p>
        ) : (
          <ul className="divide-y divide-petflow-line">
            {cards.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => setActiveId(c.id === activeId ? null : c.id)}
                  className={`flex min-h-[52px] w-full items-center gap-3 rounded-petflow-sm px-2 py-2 text-left ${c.id === activeId ? "bg-honey/20" : ""}`}
                >
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white"
                    style={{ backgroundColor: c.headerColor || CUSTOM_CARD_DEFAULT_COLORS.headerColor }}
                  >
                    <Icon name="card" size={18} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-extrabold text-petflow-chocolate">
                      {c.name}
                      {!c.active && <span className="ml-1.5 text-[11px] font-bold text-wait">· ปิดอยู่</span>}
                    </span>
                    <span className="block truncate text-[11px] text-brown-soft">
                      {[c.manual ? "กดส่งเองได้" : "", describeSchedule(c.schedule)].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <Icon name="chevron" size={16} className={`text-brown-faint transition ${c.id === activeId ? "rotate-90" : ""}`} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          onClick={addCard}
          className="mt-2 flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-petflow-sm border border-dashed border-petflow-line text-sm font-bold text-brown"
        >
          <Icon name="plus" size={16} /> สร้างการ์ดใหม่
        </button>
      </div>

      {card && (
        <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
          <div className="space-y-5 rounded-petflow bg-card p-4 shadow-petflow-sm">
            {/* ชื่อ + เปิด/ปิด */}
            <div>
              <label className={LABEL}>ชื่อการ์ด (ร้านเห็นคนเดียว)</label>
              <input value={card.name} onChange={(e) => patch({ name: e.target.value })} className={FIELD} maxLength={60} />
              <label className="mt-2 flex items-center gap-2 text-sm font-bold text-petflow-chocolate">
                <input type="checkbox" checked={card.active} onChange={(e) => patch({ active: e.target.checked })} />
                เปิดใช้การ์ดนี้
              </label>
            </div>

            {/* หัวการ์ด */}
            <div className="rounded-petflow-sm border border-petflow-line p-3">
              <p className="mb-2 text-sm font-extrabold text-petflow-chocolate">แถบหัวการ์ด</p>
              <input
                value={card.header || ""}
                onChange={(e) => patch({ header: e.target.value })}
                placeholder="เช่น ✨ ข่าวจากร้าน (ว่าง = ไม่มีแถบหัว)"
                className={FIELD}
                maxLength={60}
              />
              {(card.header || "").trim() && (
                <div className="mt-3 space-y-3">
                  <div>
                    <span className={LABEL}>สีแถบหัว</span>
                    <ColorPicker value={card.headerColor || CUSTOM_CARD_DEFAULT_COLORS.headerColor} onChange={(v) => patch({ headerColor: v })} />
                  </div>
                  <div>
                    <span className={LABEL}>สีตัวหนังสือบนแถบ</span>
                    <ColorPicker value={card.headerTextColor || CUSTOM_CARD_DEFAULT_COLORS.headerTextColor} onChange={(v) => patch({ headerTextColor: v })} />
                  </div>
                </div>
              )}
            </div>

            {/* รูป */}
            <div className="rounded-petflow-sm border border-petflow-line p-3">
              <p className="mb-2 text-sm font-extrabold text-petflow-chocolate">รูปบนการ์ด (ไม่บังคับ)</p>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex h-10 cursor-pointer items-center gap-1.5 rounded-full border border-petflow-line px-4 text-xs font-bold text-brown">
                  <Icon name="image" size={16} />
                  {card.imageUrl ? "เปลี่ยนรูป" : "ใส่รูป"}
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && onImage(e.target.files[0])} />
                </label>
                {card.imageUrl && (
                  <>
                    <select
                      value={card.imageRatio || "20:13"}
                      onChange={(e) => patch({ imageRatio: e.target.value as CustomCard["imageRatio"] })}
                      className="h-10 rounded-full border border-petflow-line bg-paper px-3 text-xs font-bold text-brown"
                      aria-label="สัดส่วนรูป"
                    >
                      <option value="20:13">แนวนอน</option>
                      <option value="4:3">แนวนอน 4:3</option>
                      <option value="1:1">สี่เหลี่ยมจัตุรัส</option>
                      <option value="3:4">แนวตั้ง</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => patch({ imageUrl: undefined })}
                      className="flex h-10 items-center gap-1 rounded-full bg-paper px-3 text-xs font-bold text-wait"
                    >
                      <Icon name="trash" size={14} /> ลบรูป
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* ข้อความ */}
            <div className="rounded-petflow-sm border border-petflow-line p-3">
              <p className="mb-2 text-sm font-extrabold text-petflow-chocolate">ข้อความ</p>
              <label className={LABEL}>หัวข้อ</label>
              <input value={card.title} onChange={(e) => patch({ title: e.target.value })} className={FIELD} maxLength={120} placeholder="เช่น สวัสดีค่ะ {customer}" />
              <label className={`${LABEL} mt-3`}>ข้อความ</label>
              <textarea value={card.body} onChange={(e) => patch({ body: e.target.value })} rows={5} className={FIELD} maxLength={1500} placeholder="พิมพ์ข้อความที่อยากบอกลูกค้า ขึ้นบรรทัดใหม่ได้" />
              <p className="mt-1.5 text-[11px] leading-relaxed text-brown-soft">
                คำที่ระบบเติมให้: {CUSTOM_CARD_VARS.map((v) => `${v.key} = ${v.label}`).join(" · ")}
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <span className={LABEL}>สีหัวข้อ</span>
                  <ColorPicker value={card.titleColor || CUSTOM_CARD_DEFAULT_COLORS.titleColor} onChange={(v) => patch({ titleColor: v })} />
                </div>
                <div>
                  <span className={LABEL}>สีปุ่ม</span>
                  <ColorPicker value={card.buttonColor || CUSTOM_CARD_DEFAULT_COLORS.buttonColor} onChange={(v) => patch({ buttonColor: v })} />
                </div>
              </div>
            </div>

            {/* ปุ่ม */}
            <div className="rounded-petflow-sm border border-petflow-line p-3">
              <p className="text-sm font-extrabold text-petflow-chocolate">ปุ่มในการ์ด (สูงสุด {CUSTOM_CARD_BUTTON_MAX})</p>
              <p className="mb-2 text-[11px] text-brown-soft">ลิงก์ = เปิดเว็บ/ฟอร์ม/โทร · ปุ่มลัด = เปิดหน้าในแอปของร้าน แชท หรือแผนที่</p>
              <div className="space-y-2">
                {card.buttons.map((b, i) => (
                  <div key={i} className="space-y-2 rounded-petflow-sm bg-paper p-2.5">
                    <div className="flex gap-2">
                      <select
                        value={b.kind}
                        onChange={(e) =>
                          patchButton(i, e.target.value === "action" ? { kind: "action", action: APP_ACTIONS[0].id } : { kind: "link" })
                        }
                        className="h-10 rounded-full border border-petflow-line bg-card px-3 text-xs font-bold text-brown"
                        aria-label="ชนิดปุ่ม"
                      >
                        <option value="link">ลิงก์</option>
                        <option value="action">ปุ่มลัดในแอป</option>
                      </select>
                      <input
                        value={b.label}
                        onChange={(e) => patchButton(i, { label: e.target.value })}
                        placeholder={b.kind === "action" && b.action ? broadcastActionLabel(b.action) : "ชื่อปุ่ม"}
                        maxLength={20}
                        className={`${FIELD} bg-card`}
                      />
                      <button
                        type="button"
                        aria-label="ลบปุ่ม"
                        onClick={() => patch({ buttons: card.buttons.filter((_, j) => j !== i) })}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-card text-wait"
                      >
                        <Icon name="trash" size={16} />
                      </button>
                    </div>
                    {b.kind === "link" ? (
                      <input
                        value={b.url || ""}
                        onChange={(e) => patchButton(i, { url: e.target.value })}
                        placeholder="https://… หรือ tel:0812345678"
                        inputMode="url"
                        className={`${FIELD} bg-card`}
                      />
                    ) : (
                      <select
                        value={b.action || ""}
                        onChange={(e) => patchButton(i, { action: e.target.value as BroadcastActionId })}
                        className={`${FIELD} bg-card`}
                      >
                        {APP_ACTIONS.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.label} — {a.description}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                ))}
              </div>
              {card.buttons.length < CUSTOM_CARD_BUTTON_MAX && (
                <button
                  type="button"
                  onClick={() => patch({ buttons: [...card.buttons, { kind: "link", label: "", url: "" }] })}
                  className="mt-2 flex h-10 items-center gap-1.5 rounded-full border border-dashed border-petflow-line px-4 text-xs font-bold text-brown"
                >
                  <Icon name="plus" size={14} /> เพิ่มปุ่ม
                </button>
              )}
            </div>

            {/* ส่งเมื่อไหร่ */}
            <div className="rounded-petflow-sm border border-petflow-line p-3">
              <p className="mb-2 text-sm font-extrabold text-petflow-chocolate">ส่งเมื่อไหร่</p>
              <label className="flex items-start gap-2 text-sm font-bold text-petflow-chocolate">
                <input type="checkbox" className="mt-1" checked={card.manual} onChange={(e) => patch({ manual: e.target.checked })} />
                <span>
                  กดส่งเองได้
                  <span className="block text-[11px] font-normal text-brown-soft">โผล่ในปุ่ม &quot;ส่ง LINE&quot; ที่หน้าลูกค้า / ตารางนัด / บิล (แท็บ ทีละใบ)</span>
                </span>
              </label>
              <Link
                href={`/admin/promos?customCard=${encodeURIComponent(card.id)}`}
                className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold text-latte-deep underline"
              >
                <Icon name="send" size={14} /> ส่งหาลูกค้าหลายคน (โปรโมชั่น › ส่งทาง LINE)
              </Link>

              <label className="mt-4 flex items-start gap-2 text-sm font-bold text-petflow-chocolate">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={!!card.schedule?.enabled}
                  onChange={(e) => patchSchedule({ enabled: e.target.checked })}
                />
                <span>
                  ให้ระบบส่งเองตามวันนัด
                  <span className="block text-[11px] font-normal text-brown-soft">ส่งครั้งเดียวต่อนัด · ปิดเฉพาะบางนัดได้ที่ ส่ง LINE › อัตโนมัติ</span>
                </span>
              </label>
              {card.schedule?.enabled && (
                <div className="mt-3 space-y-3 rounded-petflow-sm bg-paper p-3">
                  <div className="flex flex-wrap items-center gap-2 text-sm text-petflow-chocolate">
                    <input
                      type="number"
                      min={0}
                      max={60}
                      value={Math.abs(card.schedule.offsetDays)}
                      onChange={(e) => {
                        const n = Math.max(0, Math.min(60, Math.round(Number(e.target.value) || 0)));
                        patchSchedule({ offsetDays: card.schedule!.offsetDays > 0 ? n : -n });
                      }}
                      className="h-10 w-16 rounded-petflow-sm border border-petflow-line bg-card px-2 text-center text-sm"
                      aria-label="จำนวนวัน"
                    />
                    <span>วัน</span>
                    <select
                      value={card.schedule.offsetDays > 0 ? "after" : "before"}
                      onChange={(e) => {
                        const n = Math.abs(card.schedule!.offsetDays);
                        patchSchedule({ offsetDays: e.target.value === "after" ? n : -n });
                      }}
                      className="h-10 rounded-petflow-sm border border-petflow-line bg-card px-2 text-sm"
                      aria-label="ก่อนหรือหลัง"
                    >
                      <option value="before">ก่อน</option>
                      <option value="after">หลัง</option>
                    </select>
                    <select
                      value={card.schedule.anchor}
                      onChange={(e) => patchSchedule({ anchor: e.target.value as "start" | "end" })}
                      className="h-10 rounded-petflow-sm border border-petflow-line bg-card px-2 text-sm"
                      aria-label="นับจากวันไหน"
                    >
                      <option value="start">วันเข้าพัก / วันนัดอาบน้ำ</option>
                      <option value="end">วันกลับบ้าน (เช็คเอาท์)</option>
                    </select>
                  </div>
                  <p className="text-[11px] text-brown-soft">ใส่ 0 วัน = ส่งวันนั้นเลย · นัดอาบน้ำ วันเข้าและวันกลับคือวันเดียวกัน</p>
                  <div className="flex flex-wrap items-center gap-2 text-sm text-petflow-chocolate">
                    <span>เวลา</span>
                    <select
                      value={card.schedule.hour}
                      onChange={(e) => patchSchedule({ hour: Number(e.target.value) })}
                      className="h-10 rounded-petflow-sm border border-petflow-line bg-card px-2 text-sm"
                      aria-label="เวลาส่ง"
                    >
                      {HOURS.map((h) => (
                        <option key={h} value={h}>
                          {String(h).padStart(2, "0")}:00 น.
                        </option>
                      ))}
                    </select>
                    <span>นัดแบบ</span>
                    <select
                      value={card.schedule.service}
                      onChange={(e) => patchSchedule({ service: e.target.value as CustomCardSchedule["service"] })}
                      className="h-10 rounded-petflow-sm border border-petflow-line bg-card px-2 text-sm"
                      aria-label="นัดแบบไหน"
                    >
                      <option value="all">ทุกนัด</option>
                      <option value="room">เข้าพัก</option>
                      <option value="groom">อาบน้ำ</option>
                    </select>
                  </div>
                  <p className="rounded-petflow-sm bg-card px-3 py-2 text-xs font-bold text-petflow-chocolate">
                    ส่ง: {describeSchedule(card.schedule)}
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={duplicate} className="flex h-10 items-center gap-1.5 rounded-full bg-paper px-4 text-xs font-bold text-brown">
                <Icon name="copy" size={14} /> ทำสำเนา
              </button>
              <button type="button" onClick={remove} className="flex h-10 items-center gap-1.5 rounded-full bg-paper px-4 text-xs font-bold text-wait">
                <Icon name="trash" size={14} /> ลบการ์ดนี้
              </button>
            </div>
          </div>

          {/* ── พรีวิว ── */}
          <div className="lg:sticky lg:top-4 lg:self-start">
            <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.12em] text-brown-soft">ตัวอย่างที่ลูกค้าเห็น</p>
            {preview && <FlexPreviewStack messages={[preview as Record<string, unknown>]} />}
            {customCardProblem(card) && (
              <p className="mt-2 rounded-petflow-sm bg-wait/10 px-3 py-2 text-[11px] font-bold text-wait">{customCardProblem(card)}</p>
            )}
            <p className="mt-2 text-[11px] text-brown-soft">ตัวอย่างใช้ชื่อสมมติ — ตอนส่งจริงระบบเติมชื่อลูกค้า น้อง และวันนัดให้</p>
          </div>
        </div>
      )}
    </div>
  );
}
