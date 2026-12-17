"use client";

import { useCallback, useMemo } from "react";
import { addNameVariants, withEnNames } from "@/lib/names-en";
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
  // ไทย→อังกฤษ (เฉพาะที่ร้านกรอกไว้) + คีย์ไม่มีวงเล็บ ไว้หาชื่อที่อยู่กลางข้อความ เช่น ป้ายส่วนลดในบิล
  const flat = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [th, v] of Object.entries(map || {})) if (v?.en?.trim()) out[th] = v.en.trim();
    return addNameVariants(out);
  }, [map]);
  return useCallback(
    (s: string | undefined | null, fallback?: string): string => {
      const v = s || "";
      if (locale !== "en" || !v) return v;
      const exact = map?.[v.trim()]?.en?.trim();
      if (exact) return exact;
      if (fallback) return fallback;
      return withEnNames(v, flat);
    },
    [locale, map, flat]
  );
}
