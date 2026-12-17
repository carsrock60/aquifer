import type {
  BoardConfig,
  BoardData,
  EngineKind,
  GameMode,
  GameStatus,
  HintHighlight,
  InputMode,
  LastReveal,
  ReplayFrame,
} from "./types";
import {
  ALL_MODES,
  createDefaultStats,
  createModeStats,
  type DailyRecord,
  type ModeStats,
  type Stats,
} from "./stats";
import { sanitizeConfig } from "./presets";

export const STORAGE_KEY = "aquifer.v1";
export const STORAGE_VERSION = 1;
export const MAX_HISTORY = 420;

export interface Preferences {
  sound: boolean;
  singleClickChord: boolean;
  reducedMotion: boolean;
  inputMode: InputMode;
}

export const DEFAULT_PREFERENCES: Preferences = {
  sound: true,
  singleClickChord: false,
  reducedMotion: false,
  inputMode: "reveal",
};

export interface GameState {
  id: string;
  mode: GameMode;
  config: BoardConfig;
  seedLabel: string;
  engine: EngineKind;
  board: BoardData | null;
  status: GameStatus;
  revealed: Uint8Array;
  flags: Uint8Array;
  exploded: number | null;
  /** Elapsed time banked before the current running segment. */
  clockBaseMs: number;
  /** performance.now() at the start of the running segment; null while ready, paused, or finished. */
  clockStartedAt: number | null;
  paused: boolean;
  actions: number;
  history: ReplayFrame[];
  viewIndex: number;
  recorded: boolean;
  hint: HintHighlight | null;
  lastReveal: LastReveal | null;
  dailyDate: string | null;
  generationError: string | null;
}

export interface PersistedData {
  version: number;
  savedAt: number;
  stats: Stats;
  prefs: Preferences;
  active: GameState | null;
}

interface SerializedBoard extends Omit<BoardData, "adjacency" | "minesMask"> {
  adjacency: string;
  minesMask: string;
}

interface SerializedFrame extends Omit<ReplayFrame, "revealed" | "flags"> {
  revealed: string;
  flags: string;
}

interface SerializedGame extends Omit<GameState, "board" | "revealed" | "flags" | "history" | "clockStartedAt" | "lastReveal"> {
  board: SerializedBoard | null;
  revealed: string;
  flags: string;
  history: SerializedFrame[];
}

// ---------- binary helpers ----------

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    const slice = bytes.subarray(offset, Math.min(bytes.length, offset + chunk));
    let piece = "";
    for (let i = 0; i < slice.length; i += 1) piece += String.fromCharCode(slice[i]);
    binary += piece;
  }
  return btoa(binary);
}

export function base64ToBytes(encoded: string): Uint8Array {
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// ---------- serialization ----------

function serializeFrame(frame: ReplayFrame): SerializedFrame {
  return {
    kind: frame.kind,
    target: frame.target,
    status: frame.status,
    exploded: frame.exploded,
    elapsedMs: frame.elapsedMs,
    actions: frame.actions,
    b3bv: frame.b3bv,
    revealed: bytesToBase64(frame.revealed),
    flags: bytesToBase64(frame.flags),
  };
}

function deserializeFrame(raw: SerializedFrame, size: number): ReplayFrame | null {
  try {
    const revealed = base64ToBytes(raw.revealed);
    const flags = base64ToBytes(raw.flags);
    if (revealed.length !== size || flags.length !== size) return null;
    return {
      kind: raw.kind,
      target: raw.target,
      status: raw.status,
      exploded: raw.exploded,
      elapsedMs: Number(raw.elapsedMs) || 0,
      actions: Number(raw.actions) || 0,
      b3bv: Number(raw.b3bv) || 0,
      revealed,
      flags,
    };
  } catch {
    return null;
  }
}

function serializeBoard(board: BoardData): SerializedBoard {
  return {
    ...board,
    openingCells: board.openingCells.slice(),
    adjacency: bytesToBase64(board.adjacency),
    minesMask: bytesToBase64(board.minesMask),
  };
}

function deserializeBoard(raw: SerializedBoard): BoardData | null {
  try {
    const size = raw.width * raw.height;
    const adjacency = base64ToBytes(raw.adjacency);
    const minesMask = base64ToBytes(raw.minesMask);
    if (adjacency.length !== size || minesMask.length !== size) return null;
    return {
      width: raw.width,
      height: raw.height,
      mines: raw.mines,
      seedLabel: raw.seedLabel,
      seedHash: raw.seedHash,
      engine: raw.engine,
      verified: raw.verified,
      logicFallback: raw.logicFallback,
      firstClick: raw.firstClick,
      attempts: raw.attempts,
      generationMs: raw.generationMs,
      b3bv: raw.b3bv,
      openingCells: Array.isArray(raw.openingCells) ? raw.openingCells : [],
      adjacency,
      minesMask,
    };
  } catch {
    return null;
  }
}

export function serializeGame(game: GameState): SerializedGame {
  const runningMs = game.clockStartedAt !== null ? Math.max(0, performance.now() - game.clockStartedAt) : 0;
  return {
    id: game.id,
    mode: game.mode,
    config: game.config,
    seedLabel: game.seedLabel,
    engine: game.engine,
    board: game.board ? serializeBoard(game.board) : null,
    status: game.status === "generating" ? "idle" : game.status,
    revealed: bytesToBase64(game.revealed),
    flags: bytesToBase64(game.flags),
    exploded: game.exploded,
    clockBaseMs: game.clockBaseMs + runningMs,
    paused: game.paused,
    actions: game.actions,
    history: game.history.map(serializeFrame),
    viewIndex: game.viewIndex,
    recorded: game.recorded,
    hint: game.hint,
    dailyDate: game.dailyDate,
    generationError: game.generationError,
  };
}

const STORED_MODES = new Set<string>(["beginner", "intermediate", "expert", "daily", "custom"]);

export function deserializeGame(raw: SerializedGame, hidden = false): GameState | null {
  try {
    // Fields saved by older builds with a pinned-entry "ready" board or an unknown mode
    // are discarded so the app opens on a fresh field instead.
    if (!STORED_MODES.has(raw.mode)) return null;
    const status = raw.status === "generating" ? "idle" : raw.status;
    if (status !== "idle" && status !== "playing" && status !== "won" && status !== "lost") return null;

    const board = raw.board ? deserializeBoard(raw.board) : null;
    if (raw.board && !board) return null;
    if (status !== "idle" && !board) return null;
    const size = board ? board.width * board.height : 0;
    const revealed = base64ToBytes(raw.revealed ?? "");
    const flags = base64ToBytes(raw.flags ?? "");
    if (revealed.length !== size || flags.length !== size) return null;

    const history: ReplayFrame[] = [];
    for (const item of raw.history ?? []) {
      const frame = deserializeFrame(item, size);
      if (!frame) return null;
      history.push(frame);
    }
    if (history.length === 0) {
      history.push({
        kind: "initial",
        target: null,
        revealed: new Uint8Array(size),
        flags: new Uint8Array(size),
        status: "playing",
        exploded: null,
        elapsedMs: 0,
        actions: 0,
        b3bv: 0,
      });
    }

    const resumedPlaying = status === "playing";
    const viewIndex = Math.min(history.length - 1, Math.max(0, Number(raw.viewIndex) || 0));
    return {
      id: raw.id,
      mode: raw.mode,
      config: sanitizeConfig(raw.config),
      seedLabel: raw.seedLabel,
      engine: raw.engine === "rng" ? "rng" : "logic",
      board,
      status,
      revealed: revealed.slice(),
      flags: flags.slice(),
      exploded: raw.exploded ?? null,
      clockBaseMs: Math.max(0, Number(raw.clockBaseMs) || 0),
      clockStartedAt: resumedPlaying && !hidden ? performance.now() : null,
      paused: resumedPlaying ? hidden : false,
      actions: Math.max(0, Number(raw.actions) || 0),
      history,
      viewIndex,
      recorded: Boolean(raw.recorded),
      hint: raw.hint ?? null,
      lastReveal: null,
      dailyDate: raw.dailyDate ?? null,
      generationError: null,
    };
  } catch {
    return null;
  }
}

// ---------- normalization ----------

function finiteNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function normalizeStats(raw: unknown): Stats {
  const base = createDefaultStats();
  if (!raw || typeof raw !== "object") return base;
  const candidate = raw as Partial<Stats>;
  const daily: Record<string, DailyRecord> = {};
  if (candidate.daily && typeof candidate.daily === "object") {
    for (const [date, value] of Object.entries(candidate.daily)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !value || typeof value !== "object") continue;
      const record = value as Partial<DailyRecord>;
      daily[date] = {
        won: Boolean(record.won),
        timeMs: Math.max(0, finiteNumber(record.timeMs)),
        b3bv: Math.max(0, finiteNumber(record.b3bv)),
        rate: Math.max(0, finiteNumber(record.rate)),
        actions: Math.max(0, finiteNumber(record.actions)),
        recordedAt: finiteNumber(record.recordedAt),
      };
    }
  }
  const modes = { ...base.modes };
  if (candidate.modes && typeof candidate.modes === "object") {
    for (const mode of ALL_MODES) {
      const value = (candidate.modes as Record<string, Partial<ModeStats>>)[mode];
      if (!value || typeof value !== "object") continue;
      const defaults = createModeStats();
      modes[mode] = {
        played: Math.max(0, finiteNumber(value.played)),
        wins: Math.max(0, finiteNumber(value.wins)),
        bestMs: value.bestMs === null || value.bestMs === undefined ? null : Math.max(0, finiteNumber(value.bestMs)),
        winTimeMs: Math.max(0, finiteNumber(value.winTimeMs)),
        bestB3bvPerSec: Math.max(0, finiteNumber(value.bestB3bvPerSec, defaults.bestB3bvPerSec)),
        totalB3bv: Math.max(0, finiteNumber(value.totalB3bv)),
        totalActions: Math.max(0, finiteNumber(value.totalActions)),
      };
    }
  }
  return {
    played: Math.max(0, finiteNumber(candidate.played)),
    wins: Math.max(0, finiteNumber(candidate.wins)),
    losses: Math.max(0, finiteNumber(candidate.losses)),
    totalTimeMs: Math.max(0, finiteNumber(candidate.totalTimeMs)),
    winTimeMs: Math.max(0, finiteNumber(candidate.winTimeMs)),
    totalB3bv: Math.max(0, finiteNumber(candidate.totalB3bv)),
    totalActions: Math.max(0, finiteNumber(candidate.totalActions)),
    bestB3bvPerSec: Math.max(0, finiteNumber(candidate.bestB3bvPerSec)),
    modes,
    daily,
  };
}

function normalizePreferences(raw: unknown): Preferences {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_PREFERENCES };
  const value = raw as Partial<Preferences>;
  return {
    sound: value.sound !== false,
    singleClickChord: Boolean(value.singleClickChord),
    // Older backups may carry `autoFlag`; it is ignored — flags are always manual.
    reducedMotion: Boolean(value.reducedMotion),
    inputMode: value.inputMode === "flag" ? "flag" : "reveal",
  };
}

export function createDefaultPersisted(): PersistedData {
  return {
    version: STORAGE_VERSION,
    savedAt: Date.now(),
    stats: createDefaultStats(),
    prefs: { ...DEFAULT_PREFERENCES },
    active: null,
  };
}

export function serializeEnvelope(data: PersistedData, pretty = false): string {
  const payload = {
    version: STORAGE_VERSION,
    savedAt: Date.now(),
    stats: data.stats,
    prefs: data.prefs,
    active: data.active ? serializeGame(data.active) : null,
  };
  return JSON.stringify(payload, null, pretty ? 2 : 0);
}

export function decodeEnvelope(raw: string, hidden = false): PersistedData | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return null;
    if (parsed.version !== STORAGE_VERSION) return null;
    const activeRaw = parsed.active as SerializedGame | null;
    const active = activeRaw ? deserializeGame(activeRaw, hidden) : null;
    return {
      version: STORAGE_VERSION,
      savedAt: finiteNumber(parsed.savedAt, Date.now()),
      stats: normalizeStats(parsed.stats),
      prefs: normalizePreferences(parsed.prefs),
      active,
    };
  } catch {
    return null;
  }
}
