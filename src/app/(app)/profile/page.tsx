import type { Metadata } from "next";
import { Suspense } from "react";
import { ProfileScreen } from "@/components/screens/profile";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Profile" };

export default function ProfilePage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full rounded-3xl" />}>
      <ProfileScreen />
    </Suspense>
  );
}
