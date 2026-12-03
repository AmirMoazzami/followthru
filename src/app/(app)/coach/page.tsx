import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { CoachScreen } from "@/components/screens/coach";

export const metadata: Metadata = { title: "Coach" };

export default function CoachPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full rounded-2xl" />}>
      <CoachScreen />
    </Suspense>
  );
}
