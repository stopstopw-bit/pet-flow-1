"use client";

import { Suspense } from "react";
import { LoadingScreen } from "@/components/LoadingScreen";
import { PetIntakeForm } from "@/components/PetIntakeForm";

export default function GroomInfoPage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <PetIntakeForm />
    </Suspense>
  );
}
