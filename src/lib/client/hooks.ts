"use client";

import useSWR from "swr";
import type {
  CalendarConnectionView,
  ChallengeView,
  CheckInView,
  CoachMessageView,
  DayView,
  FocusView,
  JournalEntryView,
  LedgerEntryView,
  MemoryView,
  NotificationView,
  ProfileView,
  PublicConfig,
  TodoView,
  UserStats,
  UserView,
} from "@/lib/types";
import type { ThemeId } from "@/lib/reputation";
import { ApiError, fetcher } from "./api";

const noRetryOn401 = {
  onErrorRetry: (error: unknown, _key: string, _config: unknown, revalidate: (opts: { retryCount: number }) => void, { retryCount }: { retryCount: number }) => {
    if (error instanceof ApiError && error.status < 500) return;
    if (retryCount >= 3) return;
    setTimeout(() => revalidate({ retryCount }), 2000 * (retryCount + 1));
  },
};

export function useConfig() {
  return useSWR<PublicConfig>("/api/config", fetcher, { revalidateOnFocus: false });
}

export function useMe() {
  return useSWR<{ user: UserView; stats: UserStats; theme: ThemeId }>("/api/me", fetcher, noRetryOn401);
}

export function useProfile() {
  return useSWR<ProfileView>("/api/profile", fetcher, noRetryOn401);
}

export function useChallenges() {
  return useSWR<{ live: ChallengeView[]; history: ChallengeView[] }>("/api/challenges", fetcher, {
    ...noRetryOn401,
    refreshInterval: 60_000,
  });
}

export function useChallenge(id: string | undefined) {
  return useSWR<{ challenge: ChallengeView; ledger: LedgerEntryView[] }>(
    id ? `/api/challenges/${id}` : null,
    fetcher,
    { ...noRetryOn401, refreshInterval: 60_000 },
  );
}

export function useNotifications() {
  return useSWR<{ notifications: NotificationView[]; unread: number }>("/api/notifications", fetcher, {
    ...noRetryOn401,
    refreshInterval: 30_000,
  });
}

export function useTodos() {
  return useSWR<{ todos: TodoView[] }>("/api/todos", fetcher, { ...noRetryOn401, refreshInterval: 60_000 });
}

export function useDay() {
  return useSWR<DayView>("/api/day", fetcher, { ...noRetryOn401, refreshInterval: 60_000 });
}

export function useCheckIns() {
  return useSWR<{ checkIns: CheckInView[] }>("/api/day/check-ins", fetcher, { ...noRetryOn401, refreshInterval: 60_000 });
}

export function useFocus() {
  return useSWR<FocusView>("/api/focus", fetcher, { ...noRetryOn401, refreshInterval: 60_000 });
}

export function useMemories() {
  return useSWR<{ memories: MemoryView[] }>("/api/memories", fetcher, noRetryOn401);
}

export function useCalendarConnection() {
  return useSWR<CalendarConnectionView>("/api/connect/google", fetcher, noRetryOn401);
}

export function useJournal() {
  return useSWR<{ entries: JournalEntryView[] }>("/api/journal", fetcher, noRetryOn401);
}

export function useCoach() {
  return useSWR<{ messages: CoachMessageView[]; provider: PublicConfig["coachProvider"] }>("/api/coach", fetcher, noRetryOn401);
}

export function useWatches() {
  return useSWR<{ devices: { id: string; label: string; platform: string; pairedAt: string; lastSeenAt: string | null }[] }>(
    "/api/watch/devices",
    fetcher,
    noRetryOn401,
  );
}
