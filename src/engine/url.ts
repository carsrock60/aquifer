import type { BoardConfig, EngineKind, GameMode } from "./types";
import { DAILY_CONFIG, PRESETS, cellCount, sanitizeConfig } from "./presets";
import { dailySeedLabel, normalizeSeedLabel, randomSeedLabel, utcDateString } from "./prng";

export interface BootSpec {
  mode: GameMode;
  config: BoardConfig;
  seedLabel: string;
  engine: EngineKind;
  /** Present when the URL pins an exact opening (and therefore an exact board). */
  firstClick: number | null;
  fromUrl: boolean;
}

export interface ShareUrlInput {
  mode: GameMode;
  config: BoardConfig;
  seedLabel: string;
  engine: EngineKind;
  firstClick: number | null;
  origin: string;
  pathname: string;
}

function parseMode(raw: string | null): GameMode {
  if (raw === "beginner" || raw === "intermediate" || raw === "expert" || raw === "daily" || raw === "custom") {
    return raw;
  }
  // Unknown modes boot as the default (Intermediate).
  return "intermediate";
}

function parseIntParam(raw: string | null, fallback: number): number {
  if (raw === null) return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) ? value : fallback;
}

export function parseBootFromUrl(search: string, todayUtc = utcDateString()): BootSpec | null {
  const params = new URLSearchParams(search);
  const hasSpec = params.has("m") || params.has("s") || params.has("logic") || params.has("w");
  if (!hasSpec) return null;

  const mode = parseMode(params.get("m"));
  let config: BoardConfig;
  let seedLabel: string;
  let engine: EngineKind;

  if (mode === "daily") {
    config = { ...DAILY_CONFIG };
    seedLabel = dailySeedLabel(todayUtc);
    engine = "logic";
  } else {
    if (mode === "custom") {
      config = sanitizeConfig({
        width: parseIntParam(params.get("w"), 16),
        height: parseIntParam(params.get("h"), 16),
        mines: parseIntParam(params.get("mines"), 40),
      });
    } else {
      const preset = PRESETS[mode];
      config = { width: preset.width, height: preset.height, mines: preset.mines };
    }
    // A mode-only link (for example ?m=beginner) still boots that mode, drawing a fresh
    // random seed for the new field. Links created by the app always carry ?s=<seed>.
    const rawSeed = params.get("s");
    seedLabel = rawSeed ? normalizeSeedLabel(rawSeed) : randomSeedLabel();
    engine = params.get("logic") === "0" ? "rng" : "logic";
  }

  // Every field is generated on the player's first click. A shared link may still pin
  // the opening it was created from so the exact same board can be replayed.
  let firstClick: number | null = null;
  if (mode !== "daily" && params.has("f")) {
    const raw = parseIntParam(params.get("f"), -1);
    if (raw >= 0 && raw < cellCount(config)) firstClick = raw;
  }

  return { mode, config, seedLabel, engine, firstClick, fromUrl: true };
}

export function buildShareUrl(input: ShareUrlInput): string {
  const params = new URLSearchParams();
  params.set("m", input.mode);
  if (input.mode === "custom") {
    params.set("w", String(input.config.width));
    params.set("h", String(input.config.height));
    params.set("mines", String(input.config.mines));
  }
  if (input.mode !== "daily") params.set("s", input.seedLabel);
  params.set("logic", input.engine === "logic" ? "1" : "0");
  if (input.firstClick !== null && input.mode !== "daily") params.set("f", String(input.firstClick));
  return `${input.origin}${input.pathname}?${params.toString()}`;
}
