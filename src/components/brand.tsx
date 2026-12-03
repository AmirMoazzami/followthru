import { cn } from "cn";

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-8", className)}>
      <rect width="32" height="32" rx="9" fill="#c6f135" />
      <path
        d="M8.5 16.5l4.5 4.5 10.5-11"
        fill="none"
        stroke="#0a0a0b"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M21 10h3.5v3.5" fill="none" stroke="#0a0a0b" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Logo({ className, size = "md" }: { className?: string; size?: "sm" | "md" | "lg" }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-semibold tracking-tight", className)}>
      <LogoMark className={size === "lg" ? "size-10" : size === "sm" ? "size-6" : "size-8"} />
      <span className={size === "lg" ? "text-2xl" : size === "sm" ? "text-base" : "text-lg"}>
        Follow<span className="text-primary">Thru</span>
      </span>
    </span>
  );
}
