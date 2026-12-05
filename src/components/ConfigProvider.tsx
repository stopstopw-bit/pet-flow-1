"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { usePathname } from "next/navigation";
import type { SiteConfig } from "@/lib/config-types";
import { getDefaultSiteConfig } from "@/lib/defaults/site-config";
import { petWords } from "@/lib/pet-kind";

/** ค่าก่อนโหลดเสร็จ — ชื่อร้านว่างไว้ ไม่งั้นจะเห็นชื่อระบบ (PetFlow) แวบขึ้นมาก่อนชื่อร้านจริง */
function initialConfig(): SiteConfig {
  const c = getDefaultSiteConfig();
  c.business.name = "";
  return c;
}

type ConfigCtx = {
  config: SiteConfig;
  loading: boolean;
  refresh: () => Promise<void>;
};

const ConfigContext = createContext<ConfigCtx>({
  config: initialConfig(),
  loading: true,
  refresh: async () => {},
});

export function ConfigProvider({
  children,
  initialConfig: fromServer,
}: {
  children: React.ReactNode;
  /** config ที่เซิร์ฟเวอร์อ่านมาให้แล้ว (แอปลูกค้า) — ใช้ตั้งแต่เฟรมแรก แล้วค่อยโหลดใหม่ตามปกติ */
  initialConfig?: SiteConfig | null;
}) {
  const [config, setConfig] = useState<SiteConfig>(() => fromServer ?? initialConfig());
  const pathname = usePathname();
  const [loading, setLoading] = useState(true);

  /** ใช้หน้าตาร้าน (สี/โลโก้/ชื่อ) ที่จำไว้ครั้งล่าสุด — เฉพาะตอนยังไม่มี config จริงของร้าน */
  const applyRemembered = useCallback(
    (shop: string) => {
      if (fromServer) return;
      const look = readLook(shop);
      if (!look) return;
      setConfig((cur) => ({
        ...cur,
        branding: look.branding ?? cur.branding,
        business: { ...cur.business, name: look.name || cur.business.name },
      }));
    },
    [fromServer]
  );

  const refresh = useCallback(async () => {
    try {
      // บอกร้านตามลิงก์ที่เปิดอยู่ (/s/<slug>/...) ตรง ๆ — ไม่พึ่ง session/cookie ที่อาจเป็นของร้านอื่น
      const m = window.location.pathname.match(/^\/s\/([a-z0-9-]+)(?:\/|$)/i);
      const shop = m ? m[1].toLowerCase() : "";
      const res = await fetch(shop ? `/api/config?shop=${shop}` : "/api/config");
      const data = await res.json().catch(() => ({}));
      if (data.config) {
        setConfig(data.config);
        rememberLook(shop, data.config);
      } else {
        // โหลดไม่ได้ (เน็ตหลุด/เซิร์ฟเวอร์สะดุด) — ใช้สี/โลโก้ล่าสุดของร้านนี้ที่จำไว้ ไม่ใช่สีชมพูเริ่มต้นของ PetFlow
        applyRemembered(shop);
      }
    } catch {
      applyRemembered(window.location.pathname.match(/^\/s\/([a-z0-9-]+)(?:\/|$)/i)?.[1]?.toLowerCase() || "");
    } finally {
      setLoading(false);
    }
  }, [applyRemembered]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // ชื่อแท็บ/หัวหน้าต่าง LINE = ชื่อร้าน (ตั้งใหม่ทุกครั้งที่เปลี่ยนหน้า เพราะ Next จะคืนค่าเป็นชื่อเริ่มต้น)
  const shopName = config.business?.name?.trim();
  useEffect(() => {
    if (shopName) document.title = shopName;
  }, [shopName, pathname]);

  // ไอคอนแท็บ/หน้าจอโฮม (Add to Home Screen) = โลโก้ร้าน ผ่าน /api/shop-icon
  // (ร้านไม่ได้ตั้งโลโก้ = ไอคอน PetFlow เดิมจาก app/favicon.ico + app/apple-icon.png)
  // แก้ href ของ <link> ที่ Next ใส่ไว้ แทนการลบทิ้ง — ลบแล้ว React จะหา node ไม่เจอตอนเปลี่ยนหน้า
  const logo = config.branding?.logoUrl?.trim();
  useEffect(() => {
    if (!logo) return;
    const m = window.location.pathname.match(/^\/s\/([a-z0-9-]+)(?:\/|$)/i);
    const params = new URLSearchParams({ v: shortHash(logo) });
    if (m) params.set("shop", m[1].toLowerCase());
    const iconUrl = new URL(`/api/shop-icon?${params}`, window.location.origin).href;
    for (const rel of ["icon", "apple-touch-icon"]) {
      let links = Array.from(document.head.querySelectorAll<HTMLLinkElement>(`link[rel="${rel}"]`));
      if (links.length === 0) {
        const el = document.createElement("link");
        el.rel = rel;
        document.head.appendChild(el);
        links = [el];
      }
      for (const el of links) {
        // type="image/x-icon" ของ favicon.ico ทำให้เบราว์เซอร์ข้ามรูป jpg/png ของร้าน
        el.removeAttribute("type");
        el.removeAttribute("sizes");
        if (el.href !== iconUrl) el.href = iconUrl;
      }
    }
  }, [logo, pathname]);

  return (
    <ConfigContext.Provider value={{ config, loading, refresh }}>
      {children}
    </ConfigContext.Provider>
  );
}

/** สี/โลโก้/ชื่อร้านล่าสุดที่โหลดได้ เก็บในเครื่องแยกตามร้าน (ไม่มีข้อมูลลับ — เป็นค่าที่หน้าเว็บร้านแสดงอยู่แล้ว) */
type ShopLook = { branding?: SiteConfig["branding"]; name?: string };
const lookKey = (shop: string) => `pf_look:${shop || "_"}`;

function rememberLook(shop: string, config: SiteConfig) {
  try {
    const look: ShopLook = { branding: config.branding, name: config.business?.name };
    localStorage.setItem(lookKey(shop), JSON.stringify(look));
  } catch {
    /* โหมดส่วนตัว/พื้นที่เต็ม — ไม่จำก็ได้ */
  }
}

function readLook(shop: string): ShopLook | null {
  try {
    const raw = localStorage.getItem(lookKey(shop));
    return raw ? (JSON.parse(raw) as ShopLook) : null;
  } catch {
    return null;
  }
}

/** ตัวเลขสั้น ๆ ที่เปลี่ยนตามโลโก้ — ใส่ใน ?v= ให้เบราว์เซอร์/iPhone โหลดไอคอนใหม่เมื่อเปลี่ยนโลโก้ */
function shortHash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export function useConfig() {
  return useContext(ConfigContext);
}

/** คำเรียกน้องตามชนิดสัตว์ของร้าน (แมว/หมา/หมา·แมว) — ดู lib/pet-kind.ts */
export function usePetWords() {
  return petWords(useContext(ConfigContext).config);
}
