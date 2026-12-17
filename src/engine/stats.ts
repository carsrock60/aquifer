import type { GameMode } from "./types";

export interface ModeStats {
  played: number;
  wins: number;
  bestMs: number | null;
  winTimeMs: number;
  bestB3bvPerSec: number;
  totalB3bv: number;
  totalActions: number;
}

export interface DailyRecord {
  won: boolean;
  timeMs: number;
  b3bv: number;
  rate: number;
  actions: number;
  recordedAt: number;
}

export interface Stats {
  played: number;
  wins: number;
  losses: number;
  totalTimeMs: number;
  winTimeMs: number;
  totalB3bv: number;
  totalActions: number;
  bestB3bvPerSec: number;
  modes: Record<GameMode, ModeStats>;
  daily: Record<string, DailyRecord>;
}

export const ALL_MODES: GameMode[] = [
  "beginner",
  "intermediate",
  "expert",
  "daily",
  "custom",
];

export function createModeStats(): ModeStats {
  return {
    played: 0,
    wins: 0,
    bestMs: null,
    winTimeMs: 0,
    bestB3bvPerSec: 0,
    totalB3bv: 0,
    totalActions: 0,
  };
}

export function createDefaultStats(): Stats {
  return {
    played: 0,
    wins: 0,
    losses: 0,
    totalTimeMs: 0,
    winTimeMs: 0,
    totalB3bv: 0,
    totalActions: 0,
    bestB3bvPerSec: 0,
    modes: {
      beginner: createModeStats(),
      intermediate: createModeStats(),
      expert: createModeStats(),
      daily: createModeStats(),
      custom: createModeStats(),
    },
    daily: {},
  };
}

export interface FinishedResult {
  mode: GameMode;
  won: boolean;
  timeMs: number;
  b3bv: number;
  actions: number;
  dailyDate?: string | null;
  timestamp?: number;
}

export function recordFinished(previous: Stats, result: FinishedResult): Stats {
  const stats: Stats = {
    ...previous,
    modes: { ...previous.modes, [result.mode]: { ...previous.modes[result.mode] } },
    daily: { ...previous.daily },
  };
  const mode = stats.modes[result.mode];
  const rate = result.timeMs > 0 ? result.b3bv / (result.timeMs / 1000) : 0;

  stats.played += 1;
  stats.totalTimeMs += result.timeMs;
  mode.played += 1;
  mode.totalB3bv += result.b3bv;
  mode.totalActions += result.actions;

  if (result.won) {
    stats.wins += 1;
    stats.winTimeMs += result.timeMs;
    stats.totalB3bv += result.b3bv;
    stats.totalActions += result.actions;
    stats.bestB3bvPerSec = Math.max(stats.bestB3bvPerSec, rate);

    mode.wins += 1;
    mode.winTimeMs += result.timeMs;
    mode.bestMs = mode.bestMs === null ? result.timeMs : Math.min(mode.bestMs, result.timeMs);
    mode.bestB3bvPerSec = Math.max(mode.bestB3bvPerSec, rate);
  } else {
    stats.losses += 1;
  }

  if (result.mode === "daily" && result.dailyDate) {
    const existing = stats.daily[result.dailyDate];
    const timestamp = result.timestamp ?? Date.now();
    if (result.won) {
      if (!existing || !existing.won || result.timeMs <= existing.timeMs) {
        stats.daily[result.dailyDate] = {
          won: true,
          timeMs: result.timeMs,
          b3bv: result.b3bv,
          rate,
          actions: result.actions,
          recordedAt: timestamp,
        };
      }
    } else if (!existing) {
      stats.daily[result.dailyDate] = {
        won: false,
        timeMs: result.timeMs,
        b3bv: 0,
        rate: 0,
        actions: result.actions,
        recordedAt: timestamp,
      };
    }
  }

  return stats;
}

export function winRate(stats: Pick<Stats, "played" | "wins">): number {
  return stats.played > 0 ? (stats.wins / stats.played) * 100 : 0;
}

export function averageWinTime(stats: Pick<ModeStats, "wins" | "winTimeMs">): number | null {
  return stats.wins > 0 ? stats.winTimeMs / stats.wins : null;
}

export function shiftUtcDate(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + days));
  return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}-${String(value.getUTCDate()).padStart(2, "0")}`;
}

/** Consecutive won days ending today (or yesterday, if today is still open). */
export function currentDailyStreak(daily: Record<string, DailyRecord>, today: string): number {
  const todayRecord = daily[today];
  if (todayRecord && !todayRecord.won) return 0;

  let cursor = todayRecord?.won ? today : shiftUtcDate(today, -1);
  let streak = 0;
  while (daily[cursor]?.won) {
    streak += 1;
    cursor = shiftUtcDate(cursor, -1);
    if (streak > 3660) break;
  }
  return streak;
}

export function bestDailyStreak(daily: Record<string, DailyRecord>): number {
  const wonDates = Object.keys(daily)
    .filter((date) => daily[date]?.won)
    .sort();
  let best = 0;
  let run = 0;
  let previous: string | null = null;
  for (const date of wonDates) {
    run = previous !== null && shiftUtcDate(previous, 1) === date ? run + 1 : 1;
    best = Math.max(best, run);
    previous = date;
  }
  return best;
}
