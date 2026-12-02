import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // รุ่นของโค้ดฝังไว้ในหน้าเว็บ — AppHealth เทียบกับ /api/version เพื่อรู้ว่ามีอัปเดตใหม่หลังเปิดหน้าค้างไว้
  env: {
    NEXT_PUBLIC_APP_VERSION: process.env.VERCEL_GIT_COMMIT_SHA || "dev",
  },
  // schema.sql ถูกอ่านตอนรัน (ปุ่ม "สร้างตารางอัตโนมัติ" / "Copy SQL" ในหน้าติดตั้ง)
  // ถ้าไม่บอกไว้ตรงนี้ ไฟล์จะไม่ถูก deploy ไปด้วย แล้วปุ่มจะพังบนเครื่องจริง
  outputFileTracingIncludes: {
    "/api/setup": ["./supabase/schema.sql", "./supabase/full-setup.sql"],
    "/admin/setup": ["./supabase/schema.sql", "./supabase/full-setup.sql"],
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "profile.line-scdn.net",
      },
      // รูปที่ร้านอัปในตั้งค่า (ห้องพัก โลโก้ โปสเตอร์) ถูกย้ายไปเก็บที่ Supabase storage
      // ไม่ใส่ไว้ตรงนี้ next/image ตอบ 400 → รูปห้องไม่ขึ้นในหน้าลูกค้า
      {
        protocol: "https",
        hostname: "*.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
    ],
  },
  // หน้าแรก (/) ให้เสิร์ฟหน้าขาย PetFlow (public/petflow.html) แทนหน้า demo โรงแรมแมว
  // ใช้ beforeFiles เพื่อให้ทำงานก่อน route page.tsx — URL ยังเป็น "/" สะอาดๆ
  // หน้า SEO เดิมยังเข้าได้ที่ /petflow.html ไม่ได้ถูกลบ
  // หน้าทัวร์ฟีเจอร์แบบภาพหน้าจอ (/product) ถูกเอาออก 2026-12-02 — ไม่โชว์หน้าจอระบบให้คู่แข่งเห็น
  async redirects() {
    return [
      { source: "/product", destination: "/#features", permanent: true },
      { source: "/product.html", destination: "/#features", permanent: true },
    ];
  },
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/", destination: "/petflow.html" },
        // แบบสอบถามเจ้าของร้านใหม่ (ส่งลิงก์ให้ตอบก่อนตั้งค่าร้าน) — คำตอบเข้า /api/shop-questions
        { source: "/shop-questions", destination: "/shop-questions.html" },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
};

export default nextConfig;
