import type { ReactNode } from "react";
import { AppShell } from "@/components/app/app-shell";

// These routes all read the signed-in user, so they stream instead of prerendering.
export const instant = false;

export default function AppLayout({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
