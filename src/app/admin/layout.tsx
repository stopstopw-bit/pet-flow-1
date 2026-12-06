"use client";

import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { LocaleProvider } from "@/components/LocaleProvider";
import { ConfigProvider, useConfig } from "@/components/ConfigProvider";
import { BrandingStyle } from "@/components/BrandingStyle";
import { Logo } from "@/components/Logo";
import { HeaderBand } from "@/components/HeaderBand";
import {
  AdminBottomBar,
  AdminNav,
  AdminSidebar,
  getAllowedMenus,
  isPathAllowed,
} from "@/components/AdminNav";
import { Toaster } from "@/components/Toast";
import { Icon } from "@/components/Icon";
import { TextSizeScope, TextSizeSwitch } from "@/components/TextSizeSwitch";
import { WhatsNewBell, WhatsNewStrip } from "@/components/WhatsNewBell";
import { disabledFeatureForAdminPath } from "@/lib/features";
import { STAFF_BRANCHES_KEY, isMultiBranch, knownBranchId, readBranchCookie, shopBranches, staffBranchIds, writeBranchCookie } from "@/lib/branches";
import type { SiteConfig } from "@/lib/config-types";

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

function LogoutButton({ onClick, subtle }: { onClick: () => void; subtle?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="ออกจากระบบ"
      className={`flex h-10 w-10 items-center justify-center rounded-full text-petflow-chocolate ${
        subtle ? "bg-paper" : "bg-card/70 shadow-petflow-sm backdrop-blur"
      }`}
    >
      <Icon name="logout" size={19} />
    </button>
  );
}

/** เตือนก่อนถึงวันครบกำหนดจ่ายค่าบริการ 7 วัน และตอนเลยกำหนดแล้ว */
function DueBanner({ dueDate, pathname }: { dueDate: string | null; pathname: string }) {
  if (!dueDate) return null;
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const days = Math.round((Date.parse(dueDate) - Date.parse(today)) / 86400_000);
  if (days > 7) return null;
  const when = new Date(`${dueDate}T00:00:00+07:00`).toLocaleDateString("th-TH", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Bangkok",
  });
  const text =
    days <= 0
      ? "ร้านถูกระงับชั่วคราวเพราะเลยวันครบกำหนดชำระค่าบริการ ชำระแล้วอัปสลิปเพื่อเปิดใช้ต่อ"
      : `ครบกำหนดชำระค่าบริการ PetFlow วันที่ ${when} (อีก ${days} วัน) ไม่ชำระร้านจะถูกระงับอัตโนมัติ`;
  return (
    <div className={`px-4 py-2 text-center text-xs font-bold text-white print:hidden ${days <= 0 ? "bg-red-600" : "bg-amber-600"}`}>
      {text}
      {pathname !== "/admin/subscription" && (
        <a href="/admin/subscription" className="ml-2 underline">
          ชำระค่าบริการ
        </a>
      )}
    </div>
  );
}

/**
 * ร้านหลายสาขา: เลือกว่าจะดูสาขาไหน — คิว ห้อง บิล ขายหน้าร้าน รายรับรายจ่าย กรองตามนี้ทั้งหลังบ้าน
 * ร้านสาขาเดียวไม่เห็นแถบนี้เลย
 */
/** หน้าที่สร้างบิล/รายการเงินโดยไม่มีช่องเลือกสาขาในตัว */
const CREATE_PAGES = ["/admin/billing", "/admin/pos", "/admin/finance", "/admin/packages"];

function BranchBar({
  config,
  inHeader,
  staffBranches,
  pathname,
}: {
  config: SiteConfig;
  inHeader?: boolean;
  pathname?: string;
  /** สาขาที่พนักงานคนนี้เห็นได้ (จากเจ้าของตั้งไว้) — ว่าง = ทุกสาขา */
  staffBranches?: string[];
}) {
  const [current, setCurrent] = useState("");
  // พนักงานที่ถูกจำกัดสาขา: ไม่มี "ทุกสาขา" และเห็นเฉพาะสาขาของตัวเอง
  const allowed = staffBranchIds(config, staffBranches);
  const allowedKey = allowed ? allowed.join("|") : "";
  useEffect(() => {
    const picked = knownBranchId(config, readBranchCookie()) || "";
    const mine = allowedKey ? allowedKey.split("|") : null;
    if (mine && !mine.includes(picked)) {
      // เซิร์ฟเวอร์กรองเป็นสาขาแรกที่ได้รับอยู่แล้ว — ตั้งคุกกี้ให้ตรงกัน หน้าจอ (ผังห้อง/ฟอร์ม) จะได้ตรงด้วย
      writeBranchCookie(mine[0]);
      window.location.reload();
      return;
    }
    setCurrent(picked);
  }, [config, allowedKey]);
  if (!isMultiBranch(config)) return null;
  const pick = (id: string) => {
    if (id === current) return;
    writeBranchCookie(id);
    window.location.reload();
  };
  const pill = (id: string, label: string) => (
    <button
      key={id || "all"}
      type="button"
      onClick={() => pick(id)}
      className={`h-9 shrink-0 rounded-full px-3.5 text-xs font-bold ${
        current === id ? "bg-petflow-chocolate text-card" : "bg-card text-petflow-chocolate shadow-petflow-sm"
      }`}
    >
      {label}
    </button>
  );
  return (
    <div className={inHeader ? "print:hidden" : "border-b border-petflow-line/70 bg-cream/85 print:hidden"}>
      <div
        className={`mx-auto flex items-center gap-2 overflow-x-auto px-4 py-2 lg:px-6 ${
          inHeader ? "max-w-3xl lg:max-w-6xl" : "max-w-[1600px]"
        }`}
      >
        <span className="shrink-0 text-[11px] font-bold text-brown-soft">สาขา</span>
        {!allowed && pill("", "ทุกสาขา")}
        {shopBranches(config)
          .filter((b) => !allowed || allowed.includes(b.id))
          .map((b) => pill(b.id, b.name))}
      </div>
      {/* หน้าที่สร้างรายการเงิน: ดู "ทุกสาขา" อยู่ ระบบไม่รู้ว่าเป็นของสาขาไหน เลยลงเป็นของสาขาแรก */}
      {!current && !allowed && pathname && CREATE_PAGES.some((p) => pathname.startsWith(p)) && (
        <p className={`mx-auto px-4 pb-2 text-[11px] font-bold text-wait lg:px-6 ${inHeader ? "max-w-3xl lg:max-w-6xl" : "max-w-[1600px]"}`}>
          กำลังดูทุกสาขา รายการที่สร้างตอนนี้จะลงเป็นของ “{shopBranches(config)[0]?.name}” เลือกสาขาก่อนถ้าเป็นของสาขาอื่น
        </p>
      )}
    </div>
  );
}

/** อยู่ในลิงก์ร้าน /s/<slug>/... → ออกจากระบบ/หมดเวลาแล้วต้องกลับหน้าล็อกอินของร้านเดิม */
function shopPrefix() {
  const m = window.location.pathname.match(/^\/s\/([a-z0-9-]+)\//i);
  return m ? `/s/${m[1].toLowerCase()}` : "";
}

function AdminShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  // ลิงก์ร้าน /s/<slug>/admin/... → เทียบหน้าด้วย path ที่ตัด /s/<slug> ออก
  // (ไม่งั้นหน้าล็อกอินของลิงก์ร้านไม่ถูกนับเป็นหน้าล็อกอิน เมนูหลังร้านเลยโผล่ทับ)
  const fullPath = usePathname();
  const pathname = fullPath.replace(/^\/s\/[a-z0-9-]+(?=\/)/i, "");
  const [ok, setOk] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [impersonating, setImpersonating] = useState(false);
  const [staffBranches, setStaffBranches] = useState<string[]>([]);
  const [dueDate, setDueDate] = useState<string | null>(null);
  const [connFail, setConnFail] = useState(false);
  // ชื่อร้านมาจาก config ของแต่ละร้าน (multi-tenant) — ไม่ hardcode
  const { config, loading: configLoading } = useConfig();
  const shopName = config.business?.name || "";
  // ร้านปิดฟีเจอร์นี้ในตั้งค่า (เปิด/ปิดฟีเจอร์) — เปิดลิงก์ตรงมาก็เด้งกลับหน้าหลัก
  const featureBlocked = !configLoading && Boolean(disabledFeatureForAdminPath(config, pathname));
  useEffect(() => {
    if (featureBlocked) router.replace("/admin");
  }, [featureBlocked, router]);

  // เปลี่ยนเมนู → เริ่มหน้าใหม่ที่บนสุด (เมื่อก่อนค้างตำแหน่งเลื่อนของหน้าเดิม)
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  useEffect(() => {
    if (pathname === "/admin/login") {
      setOk(true);
      return;
    }
    // สิทธิ์จริงถูกตรวจที่ middleware แล้ว (คุกกี้เซ็นชื่อ) — ตรงนี้แค่ยืนยันกับเซิร์ฟเวอร์
    // ว่ายังล็อกอินอยู่ไหม แล้วซิงก์บทบาท/เมนูให้ตรงกับของจริง
    let alive = true;
    (async () => {
      // เน็ตกระตุก/เซิร์ฟเวอร์ตอบช้า ≠ หมดเวลาล็อกอิน — ลองใหม่ก่อน (เมื่อก่อนเด้งไปหน้าล็อกอิน
      // หรือค้างจอว่างจนต้องรีเฟรช) เด้งออกเฉพาะเมื่อเซิร์ฟเวอร์ตอบชัด ๆ ว่า 401
      let res: Response | null = null;
      for (let attempt = 0; attempt < 3 && alive; attempt++) {
        if (attempt) await new Promise((r) => setTimeout(r, 1500 * attempt));
        res = await fetch("/api/auth/login", { cache: "no-store" }).catch(() => null);
        if (res && (res.ok || res.status === 401)) break;
      }
      if (!alive) return;
      if (res?.status === 401) {
        sessionStorage.removeItem("petflow-role");
        sessionStorage.removeItem("petflow-menus");
        router.replace(`${shopPrefix()}/admin/login?next=${encodeURIComponent(fullPath)}`);
        return;
      }
      const me = res?.ok ? await res.json().catch(() => null) : null;
      if (!alive) return;
      if (!me?.ok) {
        // เช็คกับเซิร์ฟเวอร์ไม่ได้ แต่ด่าน middleware ตรวจคุกกี้ให้แล้วตอนเปิดหน้า — แสดงหน้าไปก่อน
        // ด้วยสิทธิ์ที่จำไว้ ดีกว่าค้างจอว่าง (คำขอข้อมูลของหน้ายังถูกตรวจสิทธิ์ที่เซิร์ฟเวอร์ทุกครั้ง)
        if (sessionStorage.getItem("petflow-role") && isPathAllowed(pathname, getAllowedMenus())) setOk(true);
        else setConnFail(true);
        return;
      }
      sessionStorage.setItem("petflow-role", me.role);
      sessionStorage.setItem("petflow-staff-name", me.name || "พนักงาน");
      setImpersonating(Boolean(me.impersonating));
      setStaffBranches(me.role === "staff" && Array.isArray(me.branches) ? me.branches : []);
      sessionStorage.setItem(
        STAFF_BRANCHES_KEY,
        JSON.stringify(me.role === "staff" && Array.isArray(me.branches) ? me.branches : [])
      );
      setDueDate(me.dueDate || null);
      // เลยวันครบกำหนดจ่ายค่าบริการ — ร้านถูกปิด เหลือหน้าค่าบริการไว้อัปสลิปหน้าเดียว
      if (me.overdue) {
        if (pathname !== "/admin/subscription") {
          router.replace("/admin/subscription");
          return;
        }
        setOk(true);
        return;
      }
      if (me.role === "staff") {
        sessionStorage.setItem("petflow-menus", JSON.stringify(me.menus || []));
      } else {
        sessionStorage.removeItem("petflow-menus");
      }
      // พนักงาน — เข้าได้เฉพาะเมนูที่เจ้าของอนุญาต ถ้าหลุดมาหน้าอื่นเด้งกลับเมนูแรกที่มีสิทธิ์
      const allowed = getAllowedMenus();
      if (!isPathAllowed(pathname, allowed)) {
        router.replace(allowed && allowed[0] ? allowed[0] : "/admin/login");
        return;
      }
      setOk(true);
      // อัปเดตฐานข้อมูลอัตโนมัติครั้งเดียวต่อ session (idempotent, ไม่บล็อก UI)
      if (!sessionStorage.getItem("petflow-migrated")) {
        sessionStorage.setItem("petflow-migrated", "1");
        fetch("/api/admin/migrate", { method: "POST" }).catch(() => {});
      }
    })();
    return () => {
      alive = false;
    };
  }, [pathname, fullPath, router]);

  if (connFail && !ok) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="w-full max-w-sm rounded-petflow bg-card p-6 text-center shadow-petflow">
          <p className="text-sm font-bold text-petflow-chocolate">เชื่อมต่อระบบไม่ได้ชั่วคราว — ตรวจสอบเน็ตแล้วลองใหม่</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 w-full rounded-petflow-sm bg-latte-deep py-2.5 text-sm font-extrabold text-white"
          >
            🔄 โหลดใหม่
          </button>
        </div>
      </div>
    );
  }
  if (!ok || featureBlocked) return null;

  if (pathname === "/admin/login") {
    return <>{children}</>;
  }

  const logout = async () => {
    // ต้องล้างคุกกี้ที่เซิร์ฟเวอร์ด้วย ไม่ใช่แค่ล้างใน sessionStorage
    await fetch("/api/auth/login", { method: "DELETE" }).catch(() => {});
    sessionStorage.clear();
    router.push(`${shopPrefix()}/admin/login`);
  };

  // แดชบอร์ด: แถบหัวสูง ให้การ์ดสรุปเกยขึ้นไป · หน้าอื่นมีหัวข้อของตัวเองอยู่แล้ว ใช้แถบหัวแบบเตี้ย
  const isDashboard = pathname === "/admin";
  // หน้าปฏิทิน/บอร์ดคิว/เช็คลิสต์ — ใช้จอกว้างเต็มที่ เห็นทั้งเดือนในหน้าเดียว
  const isWide = ["/admin/schedule", "/admin/queue", "/admin/care"].includes(pathname);
  const maxW = isWide ? "max-w-[1600px]" : "max-w-3xl lg:max-w-6xl";

  return (
    <div className="min-h-screen bg-petflow-gradient pb-[calc(7.5rem+env(safe-area-inset-bottom))] lg:pb-0">
      <Toaster />
      {impersonating && (
        <div className="relative z-[60] flex items-center justify-between gap-2 bg-[#1a1d29] px-4 py-2 text-xs font-bold text-white print:hidden">
          <span>🛡️ กำลังเข้าดูแทนร้านนี้ในฐานะผู้ดูแลระบบ</span>
          <button
            type="button"
            onClick={async () => {
              await fetch("/api/auth/login", { method: "DELETE" }).catch(() => {});
              sessionStorage.clear();
              router.push("/platform");
            }}
            className="shrink-0 rounded-full bg-white/15 px-3 py-1 hover:bg-white/25"
          >
            ออกจากโหมดเข้าดูแทน
          </button>
        </div>
      )}
      {isDashboard ? (
        <header className="print:hidden">
          <HeaderBand className="pb-12 lg:pb-14">
            <div className={`mx-auto flex ${maxW} items-center gap-3 px-4 pb-1 pt-5 lg:px-6 lg:pt-6`}>
              <Logo size={46} />
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-petflow-chocolate/60">
                  {greeting()}
                </p>
                <p className="truncate text-xl font-extrabold text-petflow-chocolate lg:text-2xl">
                  {shopName}
                </p>
                <p className="truncate text-[11px] font-bold text-petflow-chocolate/70">
                  {new Date().toLocaleDateString("th-TH", {
                    weekday: "long",
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                  })}
                </p>
              </div>
              <WhatsNewBell />
              <TextSizeSwitch />
              <LogoutButton onClick={logout} />
            </div>
            {/* แดชบอร์ด: การ์ดสรุปเกยขึ้นมาทับใต้แถบหัว จึงวางแถบสาขาไว้ในแถบหัวเลย */}
            <BranchBar config={config} inHeader staffBranches={staffBranches} />
          </HeaderBand>
        </header>
      ) : (
        <header className="sticky top-0 z-30 border-b border-petflow-line/70 bg-cream/85 backdrop-blur-md print:hidden">
          <div className={`mx-auto flex ${maxW} items-center gap-3 px-4 py-2.5 lg:px-6`}>
            <Logo size={34} />
            <div className="min-w-0 flex-1 leading-tight">
              {/* ชื่อหน้าอยู่ที่หัวของแต่ละหน้าแล้ว แถบนี้จึงแสดงแค่ชื่อร้าน ไม่ให้หัวซ้ำสองชั้น */}
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-latte-deep">Back office</p>
              <p className="truncate text-sm font-extrabold text-petflow-chocolate">{shopName}</p>
            </div>
            <WhatsNewBell subtle />
            <TextSizeSwitch />
            <LogoutButton onClick={logout} subtle />
          </div>
        </header>
      )}
      <DueBanner dueDate={dueDate} pathname={pathname} />
      <WhatsNewStrip />
      {!isDashboard && <BranchBar config={config} staffBranches={staffBranches} pathname={pathname} />}
      <AdminNav menuOpen={menuOpen} setMenuOpen={setMenuOpen} />
      <div className={`mx-auto ${maxW} ${isDashboard ? "-mt-8" : "mt-4 lg:mt-6"} px-4 lg:grid lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-6 lg:px-6`}>
        <aside className="print:hidden">
          <AdminSidebar />
        </aside>
        <main className="relative min-w-0 rounded-t-petflow pb-5 lg:pb-8">{children}</main>
      </div>
      <AdminBottomBar menuOpen={menuOpen} onMenu={() => setMenuOpen(!menuOpen)} />
    </div>
  );
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <LocaleProvider locked>
      <ConfigProvider>
        <BrandingStyle />
        <TextSizeScope />
        <AdminShell>{children}</AdminShell>
      </ConfigProvider>
    </LocaleProvider>
  );
}
