import type { BoardConfig, GameMode, PresetMode } from "./types";

export interface PresetDefinition extends BoardConfig {
  mode: PresetMode;
  label: string;
  code: string;
  short: string;
}

/**
 * Balanced preset densities (Easy / Medium / Hard), keeping the Beginner / Intermediate /
 * Expert mode names used across the UI, URLs, and stats:
 * - Beginner = Easy:   10 × 8,  10 mines (~12.5%)
 * - Intermediate = Medium: 18 × 14, 40 mines (~15.9%) — default field
 * - Expert = Hard:     24 × 20, 99 mines (~20.6%)
 */
export const PRESETS: Record<PresetMode, PresetDefinition> = {
  beginner: {
    mode: "beginner",
    label: "Beginner",
    code: "00",
    short: "10 × 8",
    width: 10,
    height: 8,
    mines: 10,
  },
  intermediate: {
    mode: "intermediate",
    label: "Intermediate",
    code: "01",
    short: "18 × 14",
    width: 18,
    height: 14,
    mines: 40,
  },
  expert: {
    mode: "expert",
    label: "Expert",
    code: "02",
    short: "24 × 20",
    width: 24,
    height: 20,
    mines: 99,
  },
};

/** The Daily field shares the Medium preset's balanced dimensions and density. */
export const DAILY_CONFIG: BoardConfig = { width: 18, height: 14, mines: 40 };

export const CUSTOM_LIMITS = {
  minWidth: 8,
  maxWidth: 40,
  minHeight: 8,
  maxHeight: 24,
  minMines: 1,
  minDensity: 8,
  maxDensity: 42,
} as const;

export function cellCount(config: BoardConfig): number {
  return config.width * config.height;
}

/**
 * Highest mine count that still leaves the clicked cell's 3×3 block mine-free (even in the
 * middle of the board). On very dense custom fields the organic random walk is capped to
 * that minimum block so enough mine candidates always remain.
 */
export function maxMinesFor(width: number, height: number): number {
  return Math.max(1, width * height - 9);
}

export function sanitizeConfig(config: BoardConfig): BoardConfig {
  const width = Math.round(Math.min(40, Math.max(8, Number.isFinite(config.width) ? config.width : 16)));
  const height = Math.round(Math.min(24, Math.max(8, Number.isFinite(config.height) ? config.height : 16)));
  const ceiling = maxMinesFor(width, height);
  const mines = Math.round(Math.min(ceiling, Math.max(1, Number.isFinite(config.mines) ? config.mines : 40)));
  return { width, height, mines };
}

export function densityPercent(config: BoardConfig): number {
  const total = cellCount(config);
  return total > 0 ? (config.mines / total) * 100 : 0;
}

export function modeLabel(mode: GameMode): string {
  if (mode === "daily") return "Daily Protocol";
  if (mode === "custom") return "Custom Field";
  return PRESETS[mode].label;
}

export function modeCode(mode: GameMode): string {
  if (mode === "daily") return "D";
  if (mode === "custom") return "C";
  return PRESETS[mode].code;
}
