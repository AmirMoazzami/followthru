import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { NewBetWizard } from "@/components/screens/new-bet";

export const metadata: Metadata = { title: "New goal" };

export default function NewBetPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full rounded-2xl" />}>
      <NewBetWizard />
    </Suspense>
  );
}
