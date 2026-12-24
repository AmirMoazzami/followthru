import Link from "next/link";
import { SiteFooter, SiteHeader } from "@/components/site";
import { Button } from "@/components/ui/button";

export default function NoSuchProfile() {
  return (
    <div className="flex min-h-dvh flex-col bg-glow">
      <SiteHeader />
      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col items-center justify-center gap-4 px-5 py-16 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">This page isn&apos;t public</h1>
        <p className="text-muted-foreground">Its owner turned it off, or the link isn&apos;t complete.</p>
        <Button asChild variant="secondary">
          <Link href="/">Go to the start page</Link>
        </Button>
      </main>
      <SiteFooter />
    </div>
  );
}
