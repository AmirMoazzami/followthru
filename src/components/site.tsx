import Link from "next/link";
import { Logo } from "@/components/brand";
import { APP_NAME, SUPPORT_EMAIL } from "@/lib/catalog";

const LINKS = [
  { href: "/#how", label: "How it works" },
  { href: "/#inside", label: "What's inside" },
  { href: "/#questions", label: "Questions" },
];

/** The top of every page you can open without an account. */
export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-border/60 bg-background/85 pt-safe backdrop-blur-xl">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-6 px-5">
        <Link href="/" aria-label={`${APP_NAME} home`}>
          <Logo />
        </Link>
        <nav className="flex items-center gap-5 text-sm font-medium text-muted-foreground lg:gap-7" aria-label="Main">
          {LINKS.map((link) => (
            <Link key={link.href} href={link.href} className="hidden py-2 hover:text-foreground md:block">
              {link.label}
            </Link>
          ))}
          <Link href="/affirm" className="py-2 hover:text-foreground">
            Affirmations
          </Link>
          <Link
            href="/#sign-in"
            className="py-2 hover:text-foreground md:rounded-lg md:bg-primary md:px-4 md:font-semibold md:text-primary-foreground md:hover:bg-primary/90 md:hover:text-primary-foreground"
          >
            Sign in
          </Link>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-border/60">
      <div className="mx-auto grid w-full max-w-6xl gap-8 px-5 py-12 pb-safe text-sm text-muted-foreground sm:grid-cols-[1.6fr_1fr_1fr]">
        <div className="space-y-3">
          <Logo size="sm" className="text-foreground" />
          <p className="max-w-sm">
            Made by Advizion. This is a commitment contract, not a prize draw: you only ever get your own money back.
          </p>
        </div>
        <nav aria-label={APP_NAME}>
          <ul className="space-y-1">
            {[...LINKS, { href: "/affirm", label: "Affirmation counter" }].map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="inline-block py-1 hover:text-foreground">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label="Rules and help">
          <ul className="space-y-1">
            <li>
              <Link href="/terms" className="inline-block py-1 hover:text-foreground">
                Terms
              </Link>
            </li>
            <li>
              <Link href="/privacy" className="inline-block py-1 hover:text-foreground">
                Privacy and deleting your account
              </Link>
            </li>
            {SUPPORT_EMAIL && (
              <li>
                <a href={`mailto:${SUPPORT_EMAIL}`} className="inline-block py-1 hover:text-foreground">
                  Contact
                </a>
              </li>
            )}
          </ul>
        </nav>
      </div>
    </footer>
  );
}

/** A plain page of text: privacy and terms. */
export function TextPage({ title, sections, children }: { title: string; sections: { title: string; body: string[] }[]; children?: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-2xl flex-1 space-y-8 px-5 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        {sections.map((section) => (
          <section key={section.title} className="space-y-2">
            <h2 className="text-lg font-semibold">{section.title}</h2>
            {section.body.map((text) => (
              <p key={text} className="text-sm leading-relaxed text-muted-foreground">
                {text}
              </p>
            ))}
          </section>
        ))}
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
