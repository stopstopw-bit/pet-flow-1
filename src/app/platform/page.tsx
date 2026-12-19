"use client";

import { copyText } from "@/lib/copy-text";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import MigrateOldDb from "./MigrateOldDb";
import ShopQuestions from "./ShopQuestions";
import Subscriptions from "./Subscriptions";
import Income from "./Income";
import ShopDocs from "./ShopDocs";

type Tenant = {
  id: string;
  slug: string;
  name: string;
  status: "trial" | "active" | "suspended" | "cancelled";
  template: string | null;
  trialEndsAt: string | null;
  /** วันครบกำหนดจ่ายค่าบริการ — ถึงวันนี้ยังไม่จ่าย ร้านปิดเองอัตโนมัติ */
  dueDate: string | null;
  branchLimit?: number;
  /** โดเมนของร้านเอง (เช่น catcha.com) — ว่าง = ใช้ลิงก์ /s/<slug> อย่างเดียว */
  customDomain: string | null;
  createdAt: string;
  ownerUsername: string | null;
  /** แบบร้าน — null = ร้านเก่าที่ยังไม่ได้ตั้ง (ระบบถือเป็นร้านแมว) */
  petKind: "cat" | "dog" | "both" | null;
};

const PET_KINDS = [
  ["cat", "🐱 ร้านแมว"],
  ["dog", "🐶 ร้านหมา"],
  ["both", "🐾 ร้านหมาและแมว"],
] as const;

const STATUS_LABEL: Record<Tenant["status"], string> = {
  trial: "ทดลองใช้",
  active: "ใช้งานอยู่",
  suspended: "ระงับใช้งาน",
  cancelled: "ยกเลิกแล้ว",
};

const STATUS_COLOR: Record<Tenant["status"], string> = {
  trial: "bg-honey/30 text-latte-deep",
  active: "bg-sage/25 text-ok",
  suspended: "bg-wait/20 text-wait",
  cancelled: "bg-white/10 text-white/50",
};

export default function PlatformDashboard() {
  const router = useRouter();
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState("");
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  /** แบบร้าน — ต้องเลือกก่อนสร้าง ระบบทั้งร้าน (คำ/สายพันธุ์/ห้อง/ราคาอาบน้ำ) ตั้งตามแบบนี้ */
  const [petKind, setPetKind] = useState<"" | "cat" | "dog" | "both">("");
  const [creating, setCreating] = useState(false);
  const [msg, setMsg] = useState("");
  const [busyId, setBusyId] = useState("");
  const [ownerLogin, setOwnerLogin] = useState<{
    tenantName: string;
    slug: string;
    username: string;
    password: string;
  } | null>(null);
  const [copiedLinkFor, setCopiedLinkFor] = useState("");
  const [linksOpenFor, setLinksOpenFor] = useState("");
  /** การ์ดร้านที่เปิดแผงเปลี่ยนแบบร้านอยู่ + ติ๊ก "ใส่ห้อง/ราคาตามแบบด้วย" */
  const [kindOpenFor, setKindOpenFor] = useState("");
  const [kindWithDefaults, setKindWithDefaults] = useState(false);
  /** ค่า LINE ของแต่ละร้าน (LIFF ID + มี Token ไหม) — ไว้เช็คว่า LINE อยู่ถูกร้าน */
  const [lineInfo, setLineInfo] = useState<Record<string, { liffId: string; hasToken: boolean }>>({});
  type Tab = "shops" | "billing" | "income" | "questions" | "tools";
  const [tab, setTab] = useState<Tab>("shops");
  const [pendingSlips, setPendingSlips] = useState(0);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "active" | "trial" | "due" | "closed">("all");
  const [sort, setSort] = useState<"new" | "due" | "name">("new");
  const [showCreate, setShowCreate] = useState(false);
  /** การ์ดร้านที่กางอยู่ (ทีละร้าน) */
  const [openId, setOpenId] = useState("");
  /** ทะเบียนร้าน: ข้อมูลออกเอกสาร/LINE รับบิล/ผู้ติดต่อ/บันทึกภายใน */
  type Reg = {
    buyer: { name?: string; taxId?: string; branch?: string; address?: string } | null;
    lineLinked: boolean;
    lineName: string;
    ownerContact: string;
    note: string;
  };
  const [registry, setRegistry] = useState<Record<string, Reg>>({});
  const [noteDraft, setNoteDraft] = useState<Record<string, { contact?: string; note?: string }>>({});

  // จำแท็บไว้ใน # ของลิงก์ — รีเฟรชแล้วอยู่แท็บเดิม
  useEffect(() => {
    const h = window.location.hash.slice(1);
    if (h === "billing" || h === "income" || h === "questions" || h === "tools") setTab(h);
  }, []);
  const pickTab = (k: Tab) => {
    setTab(k);
    window.history.replaceState(null, "", k === "shops" ? window.location.pathname : `#${k}`);
  };

  const loadRegistry = useCallback(async () => {
    const res = await fetch("/api/platform/registry").catch(() => null);
    if (!res?.ok) return;
    const d = (await res.json()) as { entries?: (Reg & { tenantId: string })[] };
    setRegistry(Object.fromEntries((d.entries || []).map((e) => [e.tenantId, e])));
  }, []);

  useEffect(() => {
    loadRegistry();
  }, [loadRegistry]);

  const saveNote = async (t: Tenant) => {
    const draft = noteDraft[t.id];
    if (!draft) return;
    setBusyId(t.id);
    const res = await fetch("/api/platform/registry", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tenantId: t.id,
        ownerContact: draft.contact ?? registry[t.id]?.ownerContact ?? "",
        note: draft.note ?? registry[t.id]?.note ?? "",
      }),
    }).catch(() => null);
    setBusyId("");
    if (!res?.ok) return alert("บันทึกไม่สำเร็จ");
    const next = { ...noteDraft };
    delete next[t.id];
    setNoteDraft(next);
    loadRegistry();
  };

  const linkFor = (slugValue: string, path: string) =>
    `${typeof window !== "undefined" ? window.location.origin : ""}/s/${slugValue}${path}`;
  /** ลิงก์ล็อกอินหลังบ้านของร้านนี้ — ต้องมี /s/<slug> นำหน้าเสมอ ไม่งั้นระบบไม่รู้ว่าเป็นร้านไหน */
  const loginLinkFor = (slugValue: string) => linkFor(slugValue, "/admin/login");
  /** ลิงก์หน้าลูกค้าของร้านนี้ (จองคิว/ดูประวัติ) — เอาไปใส่ LINE OA / Facebook ของร้าน */
  const customerLinkFor = (slugValue: string) => linkFor(slugValue, "/app");

  /** คัดลอกให้ได้ทั้งในเบราว์เซอร์ปกติและในเบราว์เซอร์ของ LINE (ที่มักไม่ให้ใช้ navigator.clipboard) */
  const copyLink = async (text: string, key: string) => {
    let ok = false;
    try {
      await copyText(text);
      ok = true;
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      try {
        ok = document.execCommand("copy");
      } catch {
        ok = false;
      }
      document.body.removeChild(ta);
    }
    if (!ok) {
      window.prompt("คัดลอกไม่ได้อัตโนมัติ — กดค้างที่ลิงก์นี้แล้วคัดลอกเอง", text);
      return;
    }
    setCopiedLinkFor(key);
    setTimeout(() => setCopiedLinkFor(""), 1500);
  };

  /** session ผู้ดูแลระบบหมดอายุ (อยู่ได้ 1 วัน) ระหว่างเปิดหน้าค้างไว้ — พากลับไปล็อกอินใหม่ แทนที่จะโชว์ "unauthorized" เฉยๆ */
  const expired = useCallback(
    (res: Response | null) => {
      if (res?.status !== 401) return false;
      router.replace("/platform/login?expired=1");
      return true;
    },
    [router]
  );

  const load = useCallback(async () => {
    const res = await fetch("/api/platform/tenants").catch(() => null);
    if (expired(res)) return;
    if (res?.ok) {
      const d = await res.json();
      setTenants(d.tenants || []);
      setLoadErr("");
      const lr = await fetch("/api/platform/line").catch(() => null);
      if (lr?.ok) {
        const ld = (await lr.json()) as { shops?: { id: string; liffId: string; hasToken: boolean }[] };
        setLineInfo(Object.fromEntries((ld.shops || []).map((x) => [x.id, x])));
      }
    } else {
      // อย่าโชว์ "ยังไม่มีร้าน" ตอนโหลดพลาด — ทำให้เข้าใจผิดว่าข้อมูลหาย
      const d = await res?.json().catch(() => null);
      setLoadErr(d?.error || (res ? `HTTP ${res.status}` : "เชื่อมต่อไม่ได้"));
    }
    setLoading(false);
  }, [expired]);

  useEffect(() => {
    load();
  }, [load]);

  /** ย้ายค่า LINE ของร้านนี้ไปร้าน PetFlow / ลบทิ้ง — ร้านแรกเคยถือ LINE PetFlow ไว้ก่อนสลับลิงก์เป็น Back Home */
  const lineAction = async (t: Tenant, mode: "move" | "clear") => {
    const petflow = tenants.find((x) => x.slug === "petflow");
    if (mode === "move" && !petflow) return;
    const ask =
      mode === "move"
        ? `ย้ายค่า LINE ของ "${t.name}" ไปร้าน PetFlow?\nหลังย้าย ${t.name} จะไม่มีค่า LINE (ต้องตั้ง LINE ของตัวเองใหม่)`
        : `ลบค่า LINE ของ "${t.name}"?`;
    if (!window.confirm(ask)) return;
    setBusyId(t.id);
    const res = await fetch("/api/platform/line", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(mode === "move" ? { fromId: t.id, toId: petflow!.id } : { clearId: t.id }),
    }).catch(() => null);
    const d = await res?.json().catch(() => null);
    setMsg(d?.message || (res?.ok ? "เรียบร้อย" : "ทำไม่สำเร็จ"));
    setBusyId("");
    await load();
  };

  const createTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !petKind) return;
    setCreating(true);
    setMsg("");
    try {
      const res = await fetch("/api/platform/tenants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, slug, petKind }),
      });
      if (expired(res)) return;
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        setMsg("");
        setOwnerLogin({
          tenantName: d.tenant.name,
          slug: d.tenant.slug,
          username: d.tenant.ownerUsername,
          password: d.ownerPassword,
        });
        setName("");
        setSlug("");
        setPetKind("");
        load();
      } else {
        setMsg(`❌ ${d.error || "สร้างไม่สำเร็จ"}`);
      }
    } finally {
      setCreating(false);
    }
  };

  const setStatus = async (id: string, status: Tenant["status"]) => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/platform/tenants/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_status", status }),
      });
      if (expired(res)) return;
      load();
    } finally {
      setBusyId("");
    }
  };

  /** วันนี้ตามเวลาไทย — เทียบกับวันครบกำหนดจ่าย */
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

  const billing = async (t: Tenant, body: Record<string, unknown>) => {
    setBusyId(t.id);
    try {
      const res = await fetch(`/api/platform/tenants/${t.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (expired(res)) return;
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        alert(d.error || "บันทึกไม่สำเร็จ");
      }
      load();
    } finally {
      setBusyId("");
    }
  };

  const rename = async (t: Tenant) => {
    const name = prompt("ชื่อร้านใหม่", t.name)?.trim();
    if (!name || name === t.name) return;
    setBusyId(t.id);
    try {
      const res = await fetch(`/api/platform/tenants/${t.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "rename", name }),
      });
      if (expired(res)) return;
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        alert(d.error || "แก้ชื่อไม่สำเร็จ");
      }
      load();
    } finally {
      setBusyId("");
    }
  };

  /** ผูก/เลิกผูกโดเมนของร้านเอง — ต้องเพิ่มโดเมนเดียวกันใน Vercel ด้วย (ดู CUSTOM_DOMAIN.md) */
  const setDomain = async (t: Tenant) => {
    const input = prompt(
      "โดเมนของร้าน (เช่น catcha.com)\nต้องเพิ่มโดเมนนี้ใน Vercel → Settings → Domains ด้วย\nเว้นว่าง = เลิกใช้โดเมน (ลิงก์ /s/ เดิมใช้ได้ตลอด)",
      t.customDomain || ""
    );
    if (input === null) return;
    const domain = input.trim();
    if (domain === (t.customDomain || "")) return;
    setBusyId(t.id);
    try {
      const res = await fetch(`/api/platform/tenants/${t.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_domain", domain }),
      });
      if (expired(res)) return;
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        alert(d.error || "บันทึกโดเมนไม่สำเร็จ");
      }
      load();
    } finally {
      setBusyId("");
    }
  };

  const resetOwnerLogin = async (t: Tenant) => {
    if (
      !confirm(
        `ตั้ง/รีเซ็ต username+password ของ "${t.name}" ใหม่? password เก่า (ถ้ามี) จะใช้ไม่ได้อีก`
      )
    )
      return;
    setBusyId(t.id);
    try {
      const res = await fetch(`/api/platform/tenants/${t.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset_owner_login" }),
      });
      if (expired(res)) return;
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        setOwnerLogin({
          tenantName: t.name,
          slug: t.slug,
          username: d.ownerUsername,
          password: d.ownerPassword,
        });
        load();
      } else {
        setMsg(`❌ ${d.error || "ตั้งไม่สำเร็จ"}`);
      }
    } finally {
      setBusyId("");
    }
  };

  const changePetKind = async (t: Tenant, petKind: "cat" | "dog" | "both") => {
    const label = PET_KINDS.find(([k]) => k === petKind)?.[1] || petKind;
    const what = kindWithDefaults
      ? `\n\nห้องพัก ราคาอาบน้ำ ของแถม และบริการเสริมของร้านนี้ จะถูกแทนด้วยค่าเริ่มต้นของ${label} (ของที่ร้านตั้งไว้เองจะหาย)`
      : "\n\nเปลี่ยนแค่คำในหน้าจอและรายชื่อสายพันธุ์ ห้อง/ราคาเดิมของร้านไม่เปลี่ยน";
    if (!confirm(`เปลี่ยน "${t.name}" เป็น${label}?${what}`)) return;
    setBusyId(t.id);
    try {
      const res = await fetch(`/api/platform/tenants/${t.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_pet_kind", petKind, withDefaults: kindWithDefaults }),
      });
      if (expired(res)) return;
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        alert(d.error || "เปลี่ยนไม่สำเร็จ");
      } else {
        setKindOpenFor("");
        setKindWithDefaults(false);
      }
      load();
    } finally {
      setBusyId("");
    }
  };

  /** ลบร้านถาวร — ต้องพิมพ์ slug ให้ตรง (ฝั่ง API ตรวจซ้ำ และลบเฉพาะข้อมูลของร้านนี้) */
  const deleteTenant = async (t: Tenant) => {
    const typed = prompt(
      `ลบร้าน "${t.name}" ถาวร?\nลูกค้า นัด บิล แต้ม รูป และการตั้งค่าทั้งหมดของร้านนี้จะหายและกู้คืนไม่ได้ (ร้านอื่นไม่โดน)\n\nพิมพ์ ${t.slug} เพื่อยืนยัน`
    );
    if (typed === null) return;
    if (typed.trim() !== t.slug) {
      alert("พิมพ์ไม่ตรง — ยังไม่ได้ลบ");
      return;
    }
    setBusyId(t.id);
    try {
      const res = await fetch(`/api/platform/tenants/${t.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmSlug: typed.trim() }),
      });
      if (expired(res)) return;
      const d = await res.json().catch(() => ({}));
      setMsg(res.ok ? `🗑️ ลบร้าน "${t.name}" แล้ว` : `❌ ${d.error || "ลบไม่สำเร็จ"}`);
      load();
    } finally {
      setBusyId("");
    }
  };

  const impersonate = async (id: string) => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/platform/tenants/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "impersonate" }),
      });
      if (expired(res)) return;
      const d = await res.json().catch(() => ({}));
      if (res.ok) router.push(d.redirect || "/admin");
    } finally {
      setBusyId("");
    }
  };

  const q = query.trim().toLowerCase();
  const daysLeft = (d: string | null) =>
    d
      ? Math.round(
          (Date.parse(`${d}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) /
            86_400_000,
        )
      : null;
  const isOverdue = (t: Tenant) => !!t.dueDate && today >= t.dueDate;
  const counts = {
    all: tenants.length,
    active: tenants.filter((t) => t.status === "active" && !isOverdue(t))
      .length,
    trial: tenants.filter((t) => t.status === "trial" && !isOverdue(t)).length,
    due: tenants.filter((t) => {
      const d = daysLeft(t.dueDate);
      return (
        d !== null &&
        d >= 0 &&
        d <= 7 &&
        t.status !== "suspended" &&
        t.status !== "cancelled"
      );
    }).length,
    closed: tenants.filter(
      (t) =>
        isOverdue(t) || t.status === "suspended" || t.status === "cancelled",
    ).length,
  };
  const shown = tenants
    .filter((t) => {
      if (filter === "active") return t.status === "active" && !isOverdue(t);
      if (filter === "trial") return t.status === "trial" && !isOverdue(t);
      if (filter === "due") {
        const d = daysLeft(t.dueDate);
        return (
          d !== null &&
          d >= 0 &&
          d <= 7 &&
          t.status !== "suspended" &&
          t.status !== "cancelled"
        );
      }
      if (filter === "closed")
        return (
          isOverdue(t) || t.status === "suspended" || t.status === "cancelled"
        );
      return true;
    })
    .filter((t) => {
      if (!q) return true;
      const r = registry[t.id];
      return [
        t.name,
        t.slug,
        t.ownerUsername,
        t.customDomain,
        r?.buyer?.name,
        r?.buyer?.taxId,
        r?.ownerContact,
        r?.note,
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    })
    .sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name, "th");
      if (sort === "due")
        return (a.dueDate || "9999").localeCompare(b.dueDate || "9999");
      return b.createdAt.localeCompare(a.createdAt);
    });

  const dueChip = (t: Tenant) => {
    const d = daysLeft(t.dueDate);
    if (d === null)
      return (
        <span className="rounded-full bg-white/10 px-2 py-0.5 text-white/50">
          ยังไม่ตั้งวันจ่าย
        </span>
      );
    const cls =
      d < 0 || d === 0
        ? "bg-red-500/25 text-red-200"
        : d <= 7
          ? "bg-honey/25 text-honey"
          : "bg-white/10 text-white/70";
    const txt =
      d < 0
        ? `ค้างจ่าย ${-d} วัน`
        : d === 0
          ? "ครบกำหนดวันนี้"
          : `ครบกำหนด ${t.dueDate} (อีก ${d} วัน)`;
    return (
      <span className={`rounded-full px-2 py-0.5 font-bold ${cls}`}>
        📅 {txt}
      </span>
    );
  };

  const TABS = [
    ["shops", "🏪 ทะเบียนร้าน"],
    ["billing", "💳 ค่าบริการ"],
    ["income", "💰 รายรับ"],
    ["questions", "📝 แบบสอบถามร้านใหม่"],
    ["tools", "🛠️ เครื่องมือ"],
  ] as const;

  return (
    <div>
      <h1 className="mb-1 text-lg font-extrabold">📊 ผู้ดูแลระบบ</h1>
      <p className="mb-4 text-xs text-white/50">
        ทะเบียนร้านทั้งหมด ค่าบริการ และแบบสอบถามร้านใหม่ แยกเป็นแท็บ
      </p>

      <nav className="sticky top-[57px] z-10 -mx-1 mb-5 flex gap-1 overflow-x-auto bg-[#1a1d29]/95 px-1 py-2 backdrop-blur">
        {TABS.map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => pickTab(k)}
            className={`shrink-0 rounded-full px-4 py-2 text-xs font-extrabold transition ${
              tab === k
                ? "bg-latte-deep text-white"
                : "bg-[#232637] text-white/60"
            }`}
          >
            {label}
            {k === "billing" && pendingSlips > 0 && (
              <span className="ml-1.5 rounded-full bg-red-500 px-1.5 text-[10px] text-white">
                {pendingSlips}
              </span>
            )}
          </button>
        ))}
      </nav>

      {/* ค่าบริการโหลดไว้ตลอด (นับสลิปรออนุมัติบนแท็บ) แต่โชว์เฉพาะแท็บของมัน */}
      <div className={tab === "billing" ? "" : "hidden"}>
        <Subscriptions
          tenants={tenants}
          onChanged={load}
          onPendingCount={setPendingSlips}
        />
      </div>
      {tab === "income" && <Income tenants={tenants} />}
      {tab === "questions" && <ShopQuestions tenants={tenants} />}
      {tab === "tools" && (
        <MigrateOldDb
          explainMissing={!loading && !loadErr && tenants.length === 0}
        />
      )}

      {tab === "shops" && (
        <>
          {!loading && !loadErr && tenants.length === 0 && (
            <MigrateOldDb explainMissing />
          )}

          {/* สรุปจำนวนร้าน — กดเพื่อกรอง */}
          <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {(
              [
                ["all", "ทั้งหมด", counts.all, "text-white"],
                ["active", "ใช้งานอยู่", counts.active, "text-ok"],
                ["trial", "ทดลองใช้", counts.trial, "text-honey"],
                ["due", "ครบกำหนดใน 7 วัน", counts.due, "text-honey"],
                ["closed", "ค้างจ่าย/ระงับ", counts.closed, "text-red-300"],
              ] as const
            ).map(([k, label, n, color]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className={`rounded-petflow-sm border p-2.5 text-left ${
                  filter === k
                    ? "border-latte-deep bg-latte-deep/15"
                    : "border-white/10 bg-[#232637]"
                }`}
              >
                <p className={`text-xl font-extrabold ${color}`}>{n}</p>
                <p className="text-[11px] text-white/60">{label}</p>
              </button>
            ))}
          </div>

          <div className="mb-3 flex flex-wrap items-center gap-2">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="🔍 ค้นหาชื่อร้าน slug เลขผู้เสียภาษี เบอร์ บันทึก…"
              className="min-w-0 flex-1 rounded-petflow-sm border border-white/10 bg-[#232637] px-3 py-2 text-sm text-white outline-none focus:border-latte-deep"
            />
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as typeof sort)}
              className="rounded-petflow-sm border border-white/10 bg-[#232637] px-2 py-2 text-xs text-white"
            >
              <option value="new">ใหม่สุดก่อน</option>
              <option value="due">ครบกำหนดใกล้สุดก่อน</option>
              <option value="name">ชื่อ ก-ฮ</option>
            </select>
            <button
              type="button"
              onClick={() => setShowCreate(!showCreate)}
              className="rounded-petflow-sm bg-latte-deep px-4 py-2 text-xs font-extrabold text-white"
            >
              {showCreate ? "ปิด" : "➕ สร้างร้านใหม่"}
            </button>
          </div>

          {showCreate && (
            <form
              onSubmit={createTenant}
              className="mb-6 rounded-petflow border border-white/10 bg-[#232637] p-4"
            >
              <p className="mb-3 text-sm font-extrabold">➕ สร้างร้านใหม่</p>
              <div className="mb-2 grid gap-2 sm:grid-cols-2">
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="ชื่อร้าน"
                  className="rounded-petflow-sm border border-white/10 bg-[#1a1d29] px-3 py-2 text-sm text-white outline-none focus:border-latte-deep"
                />
                <input
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="slug (เว้นว่าง = สร้างจากชื่อ) — ใช้เป็น username เจ้าของด้วย"
                  className="rounded-petflow-sm border border-white/10 bg-[#1a1d29] px-3 py-2 text-sm text-white outline-none focus:border-latte-deep"
                />
              </div>
              <p className="mb-1.5 mt-3 text-xs font-bold text-white/70">
                แบบร้าน (เลือก 1 อย่าง)
              </p>
              <div className="mb-1 grid grid-cols-3 gap-2">
                {(
                  [
                    ["cat", "🐱 ร้านแมว"],
                    ["dog", "🐶 ร้านหมา"],
                    ["both", "🐾 ร้านหมาและแมว"],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={petKind === k}
                    onClick={() => setPetKind(k)}
                    className={`min-h-[44px] rounded-petflow-sm border px-2 text-xs font-extrabold transition ${
                      petKind === k
                        ? "border-latte-deep bg-latte-deep text-white"
                        : "border-white/10 bg-[#1a1d29] text-white/70"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="mb-3 text-[11px] text-white/50">
                ระบบของร้านจะตั้งตามแบบนี้: คำในหน้าลูกค้า สายพันธุ์ ห้องพัก
                ไซส์และราคาอาบน้ำ ของแถม (แก้ต่อเองได้ในหน้าตั้งค่า)
              </p>
              <button
                type="submit"
                disabled={creating || !name.trim() || !petKind}
                className="w-full rounded-petflow-sm bg-latte-deep py-2.5 text-xs font-extrabold text-white disabled:opacity-40 sm:w-auto sm:px-6"
              >
                {creating ? "กำลังสร้าง…" : "สร้างร้าน"}
              </button>
              {msg && (
                <p className="mt-2 text-xs font-bold text-white/70">{msg}</p>
              )}
            </form>
          )}

          {ownerLogin && (
            <div className="mb-6 rounded-petflow border-2 border-honey/50 bg-honey/10 p-4">
              <p className="mb-1 text-sm font-extrabold text-honey">
                ✅ &quot;{ownerLogin.tenantName}&quot; — username/password
                ของเจ้าของร้าน
              </p>
              <p className="mb-2 text-xs text-white/60">
                ก็อปไปให้เจ้าของร้านนี้เลย{" "}
                <b className="text-white">password เห็นได้ครั้งนี้ครั้งเดียว</b>{" "}
                (ระบบเก็บแค่แฮชไว้ ดึงกลับมาดูอีกไม่ได้)
              </p>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="w-20 shrink-0 text-xs text-white/50">
                    ลิงก์
                  </span>
                  <code className="flex-1 truncate rounded-petflow-sm bg-[#1a1d29] px-3 py-2 text-xs font-extrabold text-honey">
                    {loginLinkFor(ownerLogin.slug)}
                  </code>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-20 shrink-0 text-xs text-white/50">
                    Username
                  </span>
                  <code className="flex-1 rounded-petflow-sm bg-[#1a1d29] px-3 py-2 text-sm font-extrabold text-honey">
                    {ownerLogin.username}
                  </code>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-20 shrink-0 text-xs text-white/50">
                    Password
                  </span>
                  <code className="flex-1 rounded-petflow-sm bg-[#1a1d29] px-3 py-2 text-lg font-extrabold tracking-widest text-honey">
                    {ownerLogin.password}
                  </code>
                </div>
              </div>
              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    copyText(
                      `ลิงก์: ${loginLinkFor(ownerLogin.slug)}\nusername: ${ownerLogin.username}\npassword: ${ownerLogin.password}`,
                    )
                  }
                  className="rounded-petflow-sm bg-honey/25 px-3 py-2 text-xs font-bold text-latte-deep"
                >
                  📋 ก็อปทั้งหมด
                </button>
                <button
                  type="button"
                  onClick={() => setOwnerLogin(null)}
                  className="rounded-petflow-sm bg-white/10 px-3 py-2 text-xs font-bold text-white/60"
                >
                  ปิด
                </button>
              </div>
            </div>
          )}

          {loading ? (
            <p className="text-center text-sm text-white/40">กำลังโหลด…</p>
          ) : loadErr ? (
            <p className="rounded-petflow border border-white/10 bg-[#232637] p-6 text-center text-sm text-white/70">
              ❌ โหลดรายชื่อร้านไม่ได้: {loadErr}
            </p>
          ) : shown.length === 0 ? (
            <p className="rounded-petflow border border-white/10 bg-[#232637] p-6 text-center text-sm text-white/40">
              {tenants.length === 0
                ? "ยังไม่มีร้านบนแพลตฟอร์ม"
                : "ไม่พบร้านตามที่ค้นหา"}
            </p>
          ) : (
            <div className="space-y-2">
              <p className="text-[11px] text-white/40">
                แสดง {shown.length} จาก {tenants.length} ร้าน
              </p>
              {shown.map((t) => {
                const r = registry[t.id];
                const open = openId === t.id;
                return (
                  <div
                    key={t.id}
                    className={`rounded-petflow-sm border bg-[#232637] ${open ? "border-latte-deep/60" : "border-white/10"}`}
                  >
                    <button
                      type="button"
                      onClick={() => setOpenId(open ? "" : t.id)}
                      className="flex w-full flex-wrap items-center justify-between gap-2 p-3.5 text-left"
                    >
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 text-sm font-extrabold">
                          {t.name}
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_COLOR[t.status]}`}
                          >
                            {STATUS_LABEL[t.status]}
                          </span>
                          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold text-white/70">
                            {
                              PET_KINDS.find(
                                ([k]) => k === (t.petKind || "cat"),
                              )?.[1]
                            }
                          </span>
                          {(t.branchLimit || 1) >= 2 && (
                            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold text-white/70">
                              🏬 {t.branchLimit} สาขา
                            </span>
                          )}
                        </p>
                        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-white/50">
                          {dueChip(t)}
                          <span
                            className={`rounded-full px-2 py-0.5 ${r?.lineLinked ? "bg-[#06C755]/20 text-[#7ee0a3]" : "bg-white/5 text-white/40"}`}
                          >
                            {r?.lineLinked
                              ? "💬 ผูก LINE รับบิลแล้ว"
                              : "💬 ยังไม่ผูก LINE รับบิล"}
                          </span>
                          <span>
                            /{t.slug}
                            {r?.buyer?.taxId
                              ? ` · เลขภาษี ${r.buyer.taxId}`
                              : ""}
                            {r?.ownerContact ? ` · ${r.ownerContact}` : ""}
                          </span>
                        </p>
                      </div>
                      <span className="text-xs font-bold text-white/50">
                        {open ? "ปิด ▴" : "จัดการ ▾"}
                      </span>
                    </button>

                    {open && (
                      <div className="space-y-3 border-t border-white/10 p-3.5">
                        {/* 📇 ข้อมูลร้าน — บันทึกร้านค้า */}
                        <section className="rounded-petflow-sm bg-black/20 p-3">
                          <p className="mb-2 text-xs font-extrabold text-white/80">
                            📇 ข้อมูลร้าน
                          </p>
                          <dl className="grid grid-cols-[110px_1fr] gap-x-2 gap-y-1 text-[11px]">
                            <dt className="text-white/50">ชื่อออกเอกสาร</dt>
                            <dd>
                              {r?.buyer?.name || (
                                <span className="text-white/40">
                                  ร้านยังไม่ได้กรอก
                                </span>
                              )}
                              {r?.buyer?.branch ? ` (${r.buyer.branch})` : ""}
                            </dd>
                            <dt className="text-white/50">เลขผู้เสียภาษี</dt>
                            <dd>{r?.buyer?.taxId || "-"}</dd>
                            <dt className="text-white/50">ที่อยู่</dt>
                            <dd className="whitespace-pre-line">
                              {r?.buyer?.address || "-"}
                            </dd>
                            <dt className="text-white/50">LINE รับบิล</dt>
                            <dd>
                              {r?.lineLinked
                                ? r.lineName || "ผูกแล้ว"
                                : "ยังไม่ผูก"}
                            </dd>
                            <dt className="text-white/50">Login เจ้าของ</dt>
                            <dd>{t.ownerUsername || "ยังไม่ได้ตั้ง"}</dd>
                            <dt className="text-white/50">สร้างเมื่อ</dt>
                            <dd>{t.createdAt.slice(0, 10)}</dd>
                            {t.customDomain && (
                              <>
                                <dt className="text-white/50">โดเมนร้าน</dt>
                                <dd>{t.customDomain}</dd>
                              </>
                            )}
                          </dl>
                          <div className="mt-2 grid gap-2">
                            <input
                              value={
                                (
                                  noteDraft[t.id] ?? {
                                    contact: r?.ownerContact || "",
                                  }
                                ).contact ??
                                r?.ownerContact ??
                                ""
                              }
                              onChange={(e) =>
                                setNoteDraft({
                                  ...noteDraft,
                                  [t.id]: {
                                    note:
                                      noteDraft[t.id]?.note ?? r?.note ?? "",
                                    contact: e.target.value,
                                  },
                                })
                              }
                              placeholder="ผู้ติดต่อ เช่น ชื่อเจ้าของ เบอร์ LINE"
                              className="rounded border border-white/15 bg-black/30 px-2 py-1.5 text-[11px] text-white"
                            />
                            <textarea
                              rows={2}
                              value={noteDraft[t.id]?.note ?? r?.note ?? ""}
                              onChange={(e) =>
                                setNoteDraft({
                                  ...noteDraft,
                                  [t.id]: {
                                    contact:
                                      noteDraft[t.id]?.contact ??
                                      r?.ownerContact ??
                                      "",
                                    note: e.target.value,
                                  },
                                })
                              }
                              placeholder="บันทึกภายใน (ร้านไม่เห็น) เช่น ตกลงราคาพิเศษ นัดสอนใช้งาน"
                              className="rounded border border-white/15 bg-black/30 px-2 py-1.5 text-[11px] text-white"
                            />
                            {noteDraft[t.id] && (
                              <button
                                type="button"
                                disabled={busyId === t.id}
                                onClick={() => saveNote(t)}
                                className="justify-self-start rounded-full bg-latte-deep px-4 py-1 text-[11px] font-extrabold text-white disabled:opacity-40"
                              >
                                บันทึกข้อมูลร้าน
                              </button>
                            )}
                          </div>
                        </section>

                        {/* 💳 ค่าบริการ */}
                        <section className="rounded-petflow-sm bg-black/20 p-3">
                          <p className="mb-2 text-xs font-extrabold text-white/80">
                            💳 ค่าบริการ
                          </p>
                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            <label className="flex items-center gap-1 text-white/60">
                              📅 ครบกำหนดจ่าย
                              <DueDateInput
                                key={t.dueDate || ""}
                                value={t.dueDate || ""}
                                busy={busyId === t.id}
                                onSave={(dueDate) =>
                                  billing(t, {
                                    action: "set_due_date",
                                    dueDate,
                                  })
                                }
                              />
                            </label>
                            <label
                              className="flex items-center gap-1 text-white/60"
                              title="หลายสาขาเป็นฟังก์ชันจ่ายเพิ่ม · 1 = ใช้ฟังก์ชันสาขาไม่ได้"
                            >
                              🏬 สาขาที่ใช้ได้
                              <select
                                value={t.branchLimit || 1}
                                disabled={busyId === t.id}
                                onChange={(e) =>
                                  billing(t, {
                                    action: "set_branch_limit",
                                    limit: Number(e.target.value),
                                  })
                                }
                                className="rounded border border-white/15 bg-black/30 px-1.5 py-0.5 text-white"
                              >
                                {[1, 2, 3, 4, 5].map((n) => (
                                  <option key={n} value={n}>
                                    {n}
                                  </option>
                                ))}
                              </select>
                            </label>
                            {t.dueDate && today >= t.dueDate && (
                              <span className="rounded-full bg-red-500/25 px-2 py-0.5 font-bold text-red-200">
                                ⛔ ค้างจ่าย ระงับอัตโนมัติ
                              </span>
                            )}
                            <button
                              type="button"
                              disabled={busyId === t.id}
                              onClick={() => {
                                if (
                                  confirm(
                                    `รับเงิน "${t.name}" แล้ว ต่ออายุอีก 1 เดือน?`,
                                  )
                                )
                                  billing(t, { action: "paid_month" });
                              }}
                              className="rounded-full bg-sage/20 px-2.5 py-0.5 font-bold text-ok disabled:opacity-40"
                            >
                              💰 รับเงินแล้ว +1 เดือน
                            </button>
                          </div>
                        </section>

                        <ShopDocs tenantId={t.id} />

                        {/* ⚙️ จัดการร้าน */}
                        <section className="rounded-petflow-sm bg-black/20 p-3">
                          <p className="mb-2 text-xs font-extrabold text-white/80">
                            ⚙️ จัดการร้าน
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setLinksOpenFor(
                                  linksOpenFor === t.id ? "" : t.id,
                                )
                              }
                              className="rounded-full bg-latte/20 px-3 py-1.5 text-[11px] font-extrabold text-latte-deep"
                            >
                              🔗 ลิงก์ร้าน
                            </button>
                            <button
                              type="button"
                              disabled={busyId === t.id}
                              onClick={() => rename(t)}
                              className="rounded-full bg-latte/20 px-3 py-1.5 text-[11px] font-extrabold text-latte-deep disabled:opacity-40"
                            >
                              ✏️ แก้ชื่อ
                            </button>
                            <button
                              type="button"
                              disabled={busyId === t.id}
                              onClick={() => setDomain(t)}
                              className="rounded-full bg-latte/20 px-3 py-1.5 text-[11px] font-extrabold text-latte-deep disabled:opacity-40"
                            >
                              🌐 โดเมนร้าน
                            </button>
                            <button
                              type="button"
                              disabled={busyId === t.id}
                              onClick={() => resetOwnerLogin(t)}
                              className="rounded-full bg-honey/20 px-3 py-1.5 text-[11px] font-extrabold text-latte-deep disabled:opacity-40"
                            >
                              🔐 {t.ownerUsername ? "รีเซ็ต" : "ตั้ง"} login
                            </button>
                            <button
                              type="button"
                              disabled={busyId === t.id}
                              onClick={() => impersonate(t.id)}
                              className="rounded-full bg-latte-deep px-3 py-1.5 text-[11px] font-extrabold text-white disabled:opacity-40"
                            >
                              🔑 เข้าดูแทน
                            </button>
                            {t.status === "trial" && (
                              <button
                                type="button"
                                disabled={busyId === t.id}
                                onClick={() => {
                                  if (
                                    confirm(
                                      `เปลี่ยน "${t.name}" จากทดลองใช้เป็นลูกค้าจริง?`,
                                    )
                                  )
                                    setStatus(t.id, "active");
                                }}
                                className="rounded-full bg-sage/20 px-3 py-1.5 text-[11px] font-bold text-ok disabled:opacity-40"
                              >
                                ✅ ใช้งานจริง
                              </button>
                            )}
                            {t.status !== "suspended" ? (
                              <button
                                type="button"
                                disabled={busyId === t.id}
                                onClick={() => setStatus(t.id, "suspended")}
                                className="rounded-full bg-wait/20 px-3 py-1.5 text-[11px] font-bold text-wait disabled:opacity-40"
                              >
                                ⏸️ ระงับ
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busyId === t.id}
                                onClick={() => setStatus(t.id, "active")}
                                className="rounded-full bg-sage/20 px-3 py-1.5 text-[11px] font-bold text-ok disabled:opacity-40"
                              >
                                ▶️ เปิดใช้งาน
                              </button>
                            )}
                            {t.slug !== "petflow" && (
                              <button
                                type="button"
                                disabled={busyId === t.id}
                                onClick={() => deleteTenant(t)}
                                className="rounded-full bg-red-500/15 px-3 py-1.5 text-[11px] font-bold text-red-300 disabled:opacity-40"
                              >
                                🗑️ ลบร้าน
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setKindOpenFor(
                                  kindOpenFor === t.id ? "" : t.id,
                                );
                                setKindWithDefaults(false);
                              }}
                              className="rounded-full bg-white/10 px-3 py-1.5 text-[11px] font-extrabold text-white/80"
                            >
                              🐾 แบบร้าน
                            </button>
                          </div>
                        </section>
                        {kindOpenFor === t.id && (
                          <div className="mt-3 space-y-2 rounded-petflow-sm bg-black/25 p-2.5">
                            <p className="text-[11px] font-bold text-white/70">
                              แบบร้าน
                            </p>
                            <div className="grid grid-cols-3 gap-2">
                              {PET_KINDS.map(([k, label]) => (
                                <button
                                  key={k}
                                  type="button"
                                  disabled={busyId === t.id}
                                  aria-pressed={(t.petKind || "cat") === k}
                                  onClick={() => changePetKind(t, k)}
                                  className={`min-h-[40px] rounded-petflow-sm border px-2 text-xs font-extrabold disabled:opacity-40 ${
                                    (t.petKind || "cat") === k
                                      ? "border-latte-deep bg-latte-deep text-white"
                                      : "border-white/10 bg-[#1a1d29] text-white/70"
                                  }`}
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                            <label className="flex items-start gap-2 text-[11px] text-white/70">
                              <input
                                type="checkbox"
                                checked={kindWithDefaults}
                                onChange={(e) =>
                                  setKindWithDefaults(e.target.checked)
                                }
                                className="mt-0.5"
                              />
                              ใส่ห้องพัก ราคาอาบน้ำ ของแถม ตามแบบร้านด้วย
                              (ทับของเดิม เหมาะกับร้านที่ยังไม่ได้ตั้งเอง)
                            </label>
                          </div>
                        )}
                        {linksOpenFor === t.id && (
                          <div className="mt-3 space-y-2 rounded-petflow-sm bg-black/25 p-2.5">
                            {[
                              {
                                key: `${t.id}:customer`,
                                label:
                                  "🛍️ หน้าลูกค้า (จองคิว) — ใส่ใน LINE OA / Facebook ร้าน",
                                url: customerLinkFor(t.slug),
                              },
                              {
                                key: `${t.id}:admin`,
                                label:
                                  "🔐 หน้าล็อกอินหลังบ้าน (เจ้าของร้าน/พนักงาน)",
                                url: loginLinkFor(t.slug),
                              },
                              ...(t.customDomain
                                ? [
                                    {
                                      key: `${t.id}:dcustomer`,
                                      label:
                                        "🌐 หน้าลูกค้า ผ่านโดเมนร้าน (ใช้ได้หลังตั้งใน Vercel แล้ว)",
                                      url: `https://${t.customDomain}/app`,
                                    },
                                    {
                                      key: `${t.id}:dadmin`,
                                      label:
                                        "🌐 หน้าล็อกอินหลังบ้าน ผ่านโดเมนร้าน",
                                      url: `https://${t.customDomain}/admin/login`,
                                    },
                                  ]
                                : []),
                            ].map((l) => (
                              <div key={l.key}>
                                <p className="mb-1 text-[11px] font-bold text-white/70">
                                  {l.label}
                                </p>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <input
                                    readOnly
                                    value={l.url}
                                    onFocus={(e) => e.currentTarget.select()}
                                    className="min-w-0 flex-1 rounded border border-white/15 bg-black/30 px-2 py-1 text-[11px] text-white"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => copyLink(l.url, l.key)}
                                    className="rounded-full bg-latte/20 px-3 py-1 text-[11px] font-extrabold text-latte-deep"
                                  >
                                    {copiedLinkFor === l.key
                                      ? "✅ ก็อปแล้ว"
                                      : "📋 ก็อป"}
                                  </button>
                                  <a
                                    href={l.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-extrabold text-white"
                                  >
                                    ↗️ เปิด
                                  </a>
                                </div>
                              </div>
                            ))}
                            <div className="border-t border-white/10 pt-2">
                              <p className="mb-1 text-[11px] font-bold text-white/70">
                                💬 LINE ของร้านนี้
                              </p>
                              {lineInfo[t.id]?.liffId ||
                              lineInfo[t.id]?.hasToken ? (
                                <>
                                  <p className="text-[11px] text-white">
                                    LIFF: {lineInfo[t.id]?.liffId || "—"} ·
                                    Token:{" "}
                                    {lineInfo[t.id]?.hasToken ? "มี" : "ไม่มี"}
                                  </p>
                                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                                    {t.slug !== "petflow" &&
                                      tenants.some(
                                        (x) => x.slug === "petflow",
                                      ) && (
                                        <button
                                          type="button"
                                          disabled={busyId === t.id}
                                          onClick={() => lineAction(t, "move")}
                                          className="rounded-full bg-latte/20 px-3 py-1 text-[11px] font-extrabold text-latte-deep disabled:opacity-50"
                                        >
                                          ➡️ ย้าย LINE นี้ไปร้าน PetFlow
                                        </button>
                                      )}
                                    <button
                                      type="button"
                                      disabled={busyId === t.id}
                                      onClick={() => lineAction(t, "clear")}
                                      className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-extrabold text-white disabled:opacity-50"
                                    >
                                      🗑️ ลบ LINE ร้านนี้
                                    </button>
                                  </div>
                                </>
                              ) : (
                                <p className="text-[11px] text-white/60">
                                  ยังไม่ได้ตั้ง
                                </p>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/**
 * ช่องวันครบกำหนดจ่าย — พิมพ์ปีทีละตัวได้ (เดิมบันทึกทุกครั้งที่กด ปีเลยค้างเป็น 0020)
 * บันทึกตอนออกจากช่อง/กด Enter/เลือกจากปฏิทิน และรับเฉพาะปี 2000–2100 หรือช่องว่าง
 */
function DueDateInput({ value, busy, onSave }: { value: string; busy: boolean; onSave: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  const ok = (v: string) => v === "" || (/^\d{4}-\d{2}-\d{2}$/.test(v) && +v.slice(0, 4) >= 2000 && +v.slice(0, 4) <= 2100);
  const commit = (v: string) => {
    if (v === value) return;
    if (!ok(v)) {
      alert("วันที่ไม่ถูกต้อง — ปีต้องเป็น ค.ศ. เช่น 2026");
      setDraft(value);
      return;
    }
    onSave(v);
  };
  return (
    <input
      type="date"
      value={draft}
      min="2000-01-01"
      max="2100-12-31"
      disabled={busy}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={(e) => commit(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit(e.currentTarget.value);
      }}
      className="rounded border border-white/15 bg-black/30 px-1.5 py-0.5 text-white [color-scheme:dark]"
    />
  );
}
