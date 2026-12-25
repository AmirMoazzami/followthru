import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { BetScreen } from "@/components/screens/bet";

export default function BetPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full rounded-2xl" />}>
      <BetScreen />
    </Suspense>
  );
}
