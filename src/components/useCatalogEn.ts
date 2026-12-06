"use client";

import { useCallback } from "react";
import { useConfig } from "@/components/ConfigProvider";
import { useLocale } from "@/components/LocaleProvider";

/**
 * ชื่อโปร/คอร์ส/แพ็กเกจที่ร้านพิมพ์เป็นไทย → ชื่ออังกฤษที่ร้านตั้งไว้ (ลูกค้าที่เลือก English) — ยกจาก Catcha #252
 * ใช้: const T = useCatalogEn(); T(offer.name) — ไม่มีชื่ออังกฤษ = คืน fallback (ถ้าให้) หรือข้อความเดิม
 */
export function useCatalogEn() {
  const { config } = useConfig();
  const { locale } = useLocale();
  const map = config.textEn;
  return useCallback(
    (s: string | undefined | null, fallback?: string): string => {
      const v = s || "";
      if (locale !== "en" || !v) return v;
      return map?.[v.trim()]?.en?.trim() || fallback || v;
    },
    [locale, map]
  );
}
