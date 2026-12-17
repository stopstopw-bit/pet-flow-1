"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { LoadingScreen } from "@/components/LoadingScreen";
import { PetIntakeForm } from "@/components/PetIntakeForm";

/**
 * พนักงานกรอกฟอร์มดูแลน้องแทนลูกค้า — ?customer=<id>&cats=<catId,…>&kind=stay|groom&back=<หน้าที่กดมา>
 * คำถามชุดเดียวกับที่ลูกค้าเห็นใน LINE
 */
function FillForm() {
  const params = useSearchParams();
  const customerId = params.get("customer") || "";
  const back = params.get("back") || "";
  // กลับได้เฉพาะหน้าในหลังร้าน
  const backHref = back.startsWith("/admin") ? back : `/admin/customers?id=${encodeURIComponent(customerId)}`;
  return (
    <div className="mx-auto max-w-lg">
      <PetIntakeForm staff={{ customerId, backHref }} />
    </div>
  );
}

export default function StaffFillFormPage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <FillForm />
    </Suspense>
  );
}
