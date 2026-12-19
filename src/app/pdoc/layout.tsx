import type { Metadata } from "next";

// เอกสารค่าบริการของร้าน — ห้าม search engine เก็บ
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function PlatformDocLayout({ children }: { children: React.ReactNode }) {
  return children;
}
