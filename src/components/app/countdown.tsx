"use client";

import { useEffect, useState } from "react";
import { formatCountdown } from "@/lib/format";

/** Counts down to `target` on the bet's own clock (demo bets can run ahead of real time). */
export function Countdown({ target, offsetMinutes = 0, className }: { target: string; offsetMinutes?: number; className?: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now() + offsetMinutes * 60_000);
    tick();
    const timer = setInterval(tick, 15_000);
    return () => clearInterval(timer);
  }, [offsetMinutes]);
  if (now === null) return <span className={className}>&nbsp;</span>;
  return (
    <span className={className} suppressHydrationWarning>
      {formatCountdown(Date.parse(target) - now)}
    </span>
  );
}
