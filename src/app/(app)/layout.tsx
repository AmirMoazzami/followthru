import { Suspense, type ReactNode } from "react";
import { AppShell, ShellFallback } from "@/components/app/app-shell";

// These routes all read the signed-in user, so they stream instead of prerendering.
export const instant = false;

export default function AppLayout({ children }: { children: ReactNode }) {
  // The shell reads the pathname, which isn't known when /goals/[id] is prerendered.
  return (
    <Suspense fallback={<ShellFallback />}>
      <AppShell>{children}</AppShell>
    </Suspense>
  );
}
