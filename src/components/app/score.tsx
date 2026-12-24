import { Crown, Flag, Mountain, ShieldCheck, Swords, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { Stat } from "@/components/app/bits";
import { plural } from "@/lib/format";
import { keptPercent, nextRank, rankFor, type RankId, type Score } from "@/lib/reputation";

export const RANK_ICONS: Record<RankId, LucideIcon> = {
  starter: Flag,
  contender: Swords,
  word_keeper: ShieldCheck,
  unshaken: Mountain,
  living_proof: Crown,
};

/** Wins against losses, the rank, and what is behind it. The same on your own screen and on a public page. */
export function Scoreboard({ score, you, oldYou, showNext }: { score: Score; you: string; oldYou: string; showNext?: boolean }) {
  const rank = rankFor(score);
  const next = showNext ? nextRank(score) : null;
  const Icon = RANK_ICONS[rank.id];
  const percent = keptPercent(score);
  const toGo = next && next.keptDays - score.keptDays;
  const side = "min-w-0 text-sm font-medium break-words text-muted-foreground";
  return (
    <section className="space-y-5 rounded-3xl bg-gradient-to-br from-primary/20 via-card to-card p-5 ring-1 ring-primary/25 sm:p-6" data-testid="scoreboard">
      <div className="flex items-center gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary">
          <Icon className="size-6" aria-hidden />
        </span>
        <div>
          <p className="text-xs text-muted-foreground">Rank</p>
          <p className="text-lg leading-tight font-semibold" data-testid="rank">{rank.name}</p>
        </div>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-4" role="group" aria-label={`${you} ${score.won}, ${oldYou} ${score.lost}`}>
        <p className={cn(side, "text-right")} dir="auto">{you}</p>
        <p className="font-mono text-5xl font-semibold tabular sm:text-6xl" data-testid="score">
          <span className="text-primary">{score.won}</span>
          <span className="px-2 text-muted-foreground/50">:</span>
          <span>{score.lost}</span>
        </p>
        <p className={side} dir="auto">{oldYou}</p>
      </div>

      {next && (
        <div className="space-y-2">
          <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className="h-full rounded-full bg-primary" style={{ width: `${next.keptDays === 0 ? 0 : Math.min((score.keptDays / next.keptDays) * 100, 100)}%` }} />
          </div>
          <p className="text-sm text-muted-foreground">
            {score.won === 0 ? `Win your first goal to become a ${next.name}.` : `${plural(toGo ?? 0, "more kept day")} to ${next.name}.`}
          </p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Stat
          label="Promises kept"
          value={
            <>
              {percent === null ? "None yet" : `${percent}%`}
              {percent !== null && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{score.onTime} of {score.due}</span>}
            </>
          }
        />
        <Stat label="Longest streak" value={plural(score.longestStreak, "day")} />
        <Stat label="Kept days" value={score.keptDays} />
        <Stat label="Comebacks" value={score.comebacks} />
      </div>
    </section>
  );
}

/** Someone's own words from day 1, back when they won. */
export function DayOneQuote({ why, title, by = "You", className }: { why: string; title: string; by?: string; className?: string }) {
  return (
    <figure className={cn("space-y-2", className)}>
      <blockquote dir="auto" className="text-lg leading-snug font-semibold text-balance break-words">
        &ldquo;{why || title}&rdquo;
      </blockquote>
      <figcaption className="text-sm font-medium text-primary">{by}, day 1</figcaption>
    </figure>
  );
}
