import { useCallback, useEffect, useRef, useState } from "react";
import type {
  BoardConfig,
  BoardData,
  EngineKind,
  GameMode,
  GameStatus,
  HintHighlight,
  InputMode,
  ReplayFrame,
} from "../engine/types";
import {
  DAILY_CONFIG,
  PRESETS,
  sanitizeConfig,
} from "../engine/presets";
import {
  applyChord,
  applyFlag,
  applyReveal,
  checkChord,
  type RevealOutcome,
} from "../engine/board";
import {
  dailySeedLabel,
  normalizeSeedLabel,
  randomSeedLabel,
  utcDateString,
} from "../engine/prng";
import { createInitialFrame } from "../engine/replay";
import {
  DEFAULT_PREFERENCES,
  MAX_HISTORY,
  STORAGE_KEY,
  STORAGE_VERSION,
  serializeEnvelope,
  decodeEnvelope,
  type GameState,
  type PersistedData,
  type Preferences,
} from "../engine/persistence";
import {
  bestDailyStreak,
  createDefaultStats,
  currentDailyStreak,
  recordFinished,
  type Stats,
} from "../engine/stats";
import { parseBootFromUrl, buildShareUrl, type BootSpec } from "../engine/url";
import { EngineBridge } from "../worker/bridge";
import { audio } from "../audio/synth";

export interface StartGameSpec {
  mode: GameMode;
  config?: BoardConfig;
  /** Leave undefined to draw a brand-new random seed. */
  seedLabel?: string;
  engine?: EngineKind;
}

export type ToastTone = "info" | "success" | "error";

export interface ToastMessage {
  id: number;
  message: string;
  tone: ToastTone;
}

interface InitialBundle {
  stats: Stats;
  prefs: Preferences;
  game: GameState;
  boot: BootSpec | null;
  today: string;
}

let idCounter = 0;
function nextGameId(): string {
  idCounter += 1;
  return `${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

function elapsedNow(game: GameState): number {
  return game.clockBaseMs + (game.clockStartedAt !== null ? Math.max(0, performance.now() - game.clockStartedAt) : 0);
}

function appendFrame(history: ReplayFrame[], frame: ReplayFrame): ReplayFrame[] {
  const combined = [...history, frame];
  if (combined.length <= MAX_HISTORY) return combined;
  return [combined[0], ...combined.slice(combined.length - (MAX_HISTORY - 1))];
}

function makeGame(input: {
  mode: GameMode;
  config: BoardConfig;
  seedLabel: string;
  engine: EngineKind;
  status: GameStatus;
  dailyDate: string | null;
}): GameState {
  return {
    id: nextGameId(),
    mode: input.mode,
    config: input.config,
    seedLabel: input.seedLabel,
    engine: input.engine,
    board: null,
    status: input.status,
    revealed: new Uint8Array(0),
    flags: new Uint8Array(0),
    exploded: null,
    clockBaseMs: 0,
    clockStartedAt: null,
    paused: false,
    actions: 0,
    history: [createInitialFrame(null)],
    viewIndex: 0,
    recorded: false,
    hint: null,
    lastReveal: null,
    dailyDate: input.dailyDate,
    generationError: null,
  };
}

/** A clean, empty field waiting for any first click. Every call draws a fresh seed. */
function makeIdleGame(): GameState {
  const preset = PRESETS.intermediate;
  return makeGame({
    mode: "intermediate",
    config: { width: preset.width, height: preset.height, mines: preset.mines },
    seedLabel: randomSeedLabel(),
    engine: "logic",
    status: "idle",
    dailyDate: null,
  });
}

function loadInitialBundle(): InitialBundle {
  const today = utcDateString();
  let stored: PersistedData | null = null;
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) stored = decodeEnvelope(raw, document.hidden);
    } catch {
      stored = null;
    }
  }

  const boot =
    typeof window !== "undefined" ? parseBootFromUrl(window.location.search, today) : null;

  let game: GameState;
  if (boot) {
    game = makeGame({
      mode: boot.mode,
      config: boot.config,
      seedLabel: boot.seedLabel,
      engine: boot.engine,
      status: "idle",
      dailyDate: boot.mode === "daily" ? today : null,
    });
  } else if (stored?.active) {
    game = stored.active;
  } else {
    game = makeIdleGame();
  }

  return {
    stats: stored?.stats ?? createDefaultStats(),
    prefs: stored?.prefs ?? { ...DEFAULT_PREFERENCES },
    game,
    boot,
    today,
  };
}

function outcomeAudio(outcome: RevealOutcome): void {
  if (outcome.exploded !== null) {
    audio.boom();
    return;
  }
  if (outcome.opened.length >= 4) audio.cascade(outcome.opened.length);
  else if (outcome.opened.length > 0) audio.reveal(outcome.opened[0] % 5);
  if (outcome.status === "won") {
    window.setTimeout(() => audio.clear(), outcome.opened.length >= 4 ? 260 : 60);
  }
}

export function useAquifer() {
  const initialRef = useRef<InitialBundle | null>(null);
  if (initialRef.current === null) initialRef.current = loadInitialBundle();
  const initial = initialRef.current;

  const [game, setGameState] = useState<GameState>(initial.game);
  const [stats, setStatsState] = useState<Stats>(initial.stats);
  const [prefs, setPrefsState] = useState<Preferences>(initial.prefs);
  const [today, setToday] = useState(initial.today);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [hintLoading, setHintLoading] = useState(false);
  const [chordFlash, setChordFlash] = useState<{ cells: number[]; seq: number } | null>(null);

  const gameRef = useRef(game);
  const statsRef = useRef(stats);
  const prefsRef = useRef(prefs);
  const bridgeRef = useRef<EngineBridge | null>(null);
  const generationTokenRef = useRef(0);
  const chordSeqRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);
  const hintLoadingRef = useRef(false);

  const commitGame = useCallback((next: GameState) => {
    gameRef.current = next;
    setGameState(next);
  }, []);

  const commitStats = useCallback((next: Stats) => {
    statsRef.current = next;
    setStatsState(next);
  }, []);

  const commitPrefs = useCallback((next: Preferences) => {
    prefsRef.current = next;
    setPrefsState(next);
  }, []);

  const getBridge = useCallback((): EngineBridge => {
    if (!bridgeRef.current) bridgeRef.current = new EngineBridge();
    return bridgeRef.current;
  }, []);

  const notify = useCallback((message: string, tone: ToastTone = "info") => {
    const id = Date.now() + Math.random();
    setToast({ id, message, tone });
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast((current) => (current?.id === id ? null : current));
    }, 3600);
  }, []);

  // ---------- persistence ----------

  const saveNow = useCallback(() => {
    if (typeof window === "undefined") return;
    try {
      const envelope = serializeEnvelope({
        version: STORAGE_VERSION,
        savedAt: Date.now(),
        stats: statsRef.current,
        prefs: prefsRef.current,
        active: gameRef.current,
      });
      window.localStorage.setItem(STORAGE_KEY, envelope);
    } catch {
      // Storage can be unavailable or full (private mode); gameplay still works in memory.
    }
  }, []);

  useEffect(() => {
    const timeout = window.setTimeout(saveNow, 160);
    return () => window.clearTimeout(timeout);
  }, [game, stats, prefs, saveNow]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      const current = gameRef.current;
      if (current.status === "playing" && current.clockStartedAt !== null) saveNow();
    }, 5000);
    return () => window.clearInterval(interval);
  }, [saveNow]);

  useEffect(() => audio.setEnabled(initial.prefs.sound), [initial.prefs.sound]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      const currentDate = utcDateString();
      setToday((previous) => (previous === currentDate ? previous : currentDate));
    }, 30000);
    return () => window.clearInterval(interval);
  }, []);

  // ---------- visibility pause ----------

  useEffect(() => {
    const onVisibility = () => {
      const current = gameRef.current;
      if (document.hidden) {
        if (current.status === "playing" && current.clockStartedAt !== null) {
          const banked = current.clockBaseMs + Math.max(0, performance.now() - current.clockStartedAt);
          commitGame({ ...current, clockBaseMs: banked, clockStartedAt: null, paused: true });
        }
        saveNow();
      } else if (current.status === "playing" && current.paused && current.clockStartedAt === null) {
        commitGame({ ...current, paused: false, clockStartedAt: performance.now() });
      }
    };
    const onBeforeUnload = () => saveNow();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [commitGame, saveNow]);

  useEffect(
    () => () => {
      bridgeRef.current?.dispose();
    },
    [],
  );

  // ---------- stats ----------

  const recordStatsFor = useCallback(
    (finalGame: GameState) => {
      if (!finalGame.board || finalGame.recorded !== true) return;
      if (finalGame.status !== "won" && finalGame.status !== "lost") return;
      const nextStats = recordFinished(statsRef.current, {
        mode: finalGame.mode,
        won: finalGame.status === "won",
        timeMs: finalGame.clockBaseMs,
        b3bv: finalGame.board.b3bv,
        actions: finalGame.actions,
        dailyDate: finalGame.dailyDate ?? (finalGame.mode === "daily" ? utcDateString() : null),
      });
      commitStats(nextStats);
    },
    [commitStats],
  );

  // ---------- board generation ----------

  const openPreparedBoard = useCallback(
    (prev: GameState, board: BoardData, target: number) => {
      const size = board.width * board.height;
      const initialFrame = createInitialFrame(board);
      const base: GameState = {
        ...prev,
        board,
        status: "playing",
        revealed: new Uint8Array(size),
        flags: new Uint8Array(size),
        exploded: null,
        clockBaseMs: 0,
        clockStartedAt: null,
        paused: false,
        actions: 0,
        history: [initialFrame],
        viewIndex: 0,
        recorded: false,
        hint: null,
        lastReveal: null,
        generationError: null,
      };

      const outcome = applyReveal(board, base.revealed, base.flags, target);
      const finished = outcome.status === "won" || outcome.status === "lost";
      const frame: ReplayFrame = {
        kind: "reveal",
        target,
        revealed: outcome.revealed,
        flags: outcome.flags,
        status: outcome.status,
        exploded: outcome.exploded,
        elapsedMs: 0,
        actions: 1,
        b3bv: board.b3bv,
      };
      const history = appendFrame(base.history, frame);
      const next: GameState = {
        ...base,
        revealed: outcome.revealed,
        flags: outcome.flags,
        exploded: outcome.exploded,
        status: outcome.status,
        actions: 1,
        history,
        viewIndex: history.length - 1,
        clockBaseMs: 0,
        clockStartedAt: finished ? null : performance.now(),
        recorded: finished,
        lastReveal: {
          origin: target,
          cells: outcome.opened,
          seq: 1,
          lethal: outcome.exploded !== null,
        },
      };
      commitGame(next);
      outcomeAudio(outcome);
      if (finished) recordStatsFor(next);
    },
    [commitGame, recordStatsFor],
  );

  /**
   * Generates the board around the square the player clicked. Works for every mode:
   * the field does not exist until a first click picks the guaranteed-safe opening.
   */
  const requestFirstBoard = useCallback(
    (prev: GameState, requestedTarget: number) => {
      const total = prev.config.width * prev.config.height;
      const target = Math.min(total - 1, Math.max(0, Math.round(requestedTarget)));
      const token = generationTokenRef.current + 1;
      generationTokenRef.current = token;
      const waiting: GameState = {
        ...prev,
        status: "generating",
        generationError: null,
        hint: null,
        lastReveal: null,
      };
      commitGame(waiting);

      getBridge()
        .generate({
          config: prev.config,
          seedLabel: prev.seedLabel,
          engine: prev.engine,
          firstClick: target,
        })
        .then((board) => {
          if (generationTokenRef.current !== token) return;
          const current = gameRef.current;
          if (current.id !== prev.id || current.board !== null) return;
          openPreparedBoard(current, board, board.firstClick);
        })
        .catch((error: unknown) => {
          if (generationTokenRef.current !== token) return;
          const current = gameRef.current;
          if (current.id !== prev.id) return;
          const message = error instanceof Error ? error.message : "Unknown engine error.";
          commitGame({ ...current, status: "idle", generationError: message });
          notify(`Engine error: ${message}`, "error");
        });
    },
    [commitGame, getBridge, notify, openPreparedBoard],
  );

  // Boot: consume a shared URL once and auto-open its pinned cell when the link carries one.
  useEffect(() => {
    const bundle = initialRef.current;
    if (!bundle) return;
    if (bundle.boot?.fromUrl && typeof window !== "undefined") {
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.hash}`);
    }
    const current = gameRef.current;
    // "generating" is included so a StrictMode remount (which disposes the worker mid-request)
    // re-issues generation with a fresh worker instead of leaving the overlay spinning.
    if (
      bundle.boot &&
      bundle.boot.firstClick !== null &&
      current.board === null &&
      (current.status === "idle" || current.status === "generating")
    ) {
      requestFirstBoard(current, bundle.boot.firstClick);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- game starts ----------

  const startGame = useCallback(
    (spec: StartGameSpec) => {
      generationTokenRef.current += 1;
      setChordFlash(null);
      if (hintLoadingRef.current) {
        hintLoadingRef.current = false;
        setHintLoading(false);
      }

      if (spec.mode === "daily") {
        const date = utcDateString();
        setToday(date);
        const next = makeGame({
          mode: "daily",
          config: { ...DAILY_CONFIG },
          seedLabel: dailySeedLabel(date),
          engine: "logic",
          status: "idle",
          dailyDate: date,
        });
        commitGame(next);
        return;
      }

      let config: BoardConfig;
      if (spec.mode === "custom") {
        config = sanitizeConfig(
          spec.config ?? { width: gameRef.current.config.width, height: gameRef.current.config.height, mines: gameRef.current.config.mines },
        );
      } else {
        const preset = PRESETS[spec.mode];
        config = { width: preset.width, height: preset.height, mines: preset.mines };
      }

      // Every fresh field draws a new random seed unless a shared link/custom seed pins one.
      const next = makeGame({
        mode: spec.mode,
        config,
        seedLabel: spec.seedLabel ? normalizeSeedLabel(spec.seedLabel) : randomSeedLabel(),
        engine: spec.engine ?? "logic",
        status: "idle",
        dailyDate: null,
      });
      commitGame(next);
    },
    [commitGame],
  );

  /** New field: brand-new random seed and an empty board; click any square to generate it. */
  const restartGame = useCallback(() => {
    const prev = gameRef.current;
    if (prev.mode === "daily") {
      startGame({ mode: "daily" });
    } else {
      startGame({ mode: prev.mode, config: prev.config, engine: prev.engine });
    }
  }, [startGame]);

  const switchEngine = useCallback(
    (engine: EngineKind) => {
      const prev = gameRef.current;
      if (prev.engine === engine) return;
      if (prev.mode === "daily") {
        notify("Daily is fixed to Verified Logic for a shared daily seed.", "info");
        return;
      }
      startGame({ mode: prev.mode, config: prev.config, engine });
    },
    [notify, startGame],
  );

  const deployCustom = useCallback(
    (config: BoardConfig, engine: EngineKind = "logic") => {
      startGame({ mode: "custom", config, engine });
    },
    [startGame],
  );

  // ---------- moves ----------

  const applyOutcome = useCallback(
    (prev: GameState, board: BoardData, kind: "reveal" | "chord", target: number, outcome: RevealOutcome) => {
      const elapsed = elapsedNow(prev);
      const actions = prev.actions + 1;
      const finished = outcome.status === "won" || outcome.status === "lost";
      const frame: ReplayFrame = {
        kind: outcome.exploded !== null ? "loss" : kind,
        target,
        revealed: outcome.revealed,
        flags: outcome.flags,
        status: outcome.status,
        exploded: outcome.exploded,
        elapsedMs: elapsed,
        actions,
        b3bv: board.b3bv,
      };
      const history = appendFrame(prev.history, frame);
      const next: GameState = {
        ...prev,
        revealed: outcome.revealed,
        flags: outcome.flags,
        exploded: outcome.exploded,
        status: outcome.status,
        actions,
        history,
        viewIndex: history.length - 1,
        hint: null,
        lastReveal: {
          origin: target,
          cells: outcome.opened,
          seq: (prev.lastReveal?.seq ?? 0) + 1,
          lethal: outcome.exploded !== null,
        },
        ...(finished
          ? { clockBaseMs: elapsed, clockStartedAt: null, paused: false, recorded: true }
          : {}),
      };
      commitGame(next);
      outcomeAudio(outcome);
      if (finished) recordStatsFor(next);
    },
    [commitGame, recordStatsFor],
  );

  const applyFlagOutcome = useCallback(
    (prev: GameState, outcome: RevealOutcome, target: number) => {
      if (!prev.board || !outcome.changed) return;
      const elapsed = elapsedNow(prev);
      const actions = prev.actions + 1;
      const frame: ReplayFrame = {
        kind: "flag",
        target,
        revealed: outcome.revealed,
        flags: outcome.flags,
        status: "playing",
        exploded: null,
        elapsedMs: elapsed,
        actions,
        b3bv: prev.board.b3bv,
      };
      const history = appendFrame(prev.history, frame);
      const next: GameState = {
        ...prev,
        revealed: outcome.revealed,
        flags: outcome.flags,
        actions,
        history,
        viewIndex: history.length - 1,
        hint: null,
        lastReveal: null,
      };
      commitGame(next);
      audio.flag(outcome.flags[target] === 1);
    },
    [commitGame],
  );

  const chordWithState = useCallback(
    (prev: GameState, target: number) => {
      const board = prev.board;
      if (!board || prev.status !== "playing") return;
      if (prev.revealed[target] !== 1 || board.adjacency[target] === 0) return;

      const check = checkChord(board, prev.revealed, prev.flags, target);
      if (!check.ready) {
        if (check.unknown.length > 0) {
          chordSeqRef.current += 1;
          setChordFlash({ cells: check.unknown, seq: chordSeqRef.current });
          audio.denied();
        }
        return;
      }
      const outcome = applyChord(board, prev.revealed, prev.flags, target);
      if (!outcome.changed) return;
      applyOutcome(prev, board, "chord", target, outcome);
    },
    [applyOutcome],
  );

  const primaryAction = useCallback(
    (target: number) => {
      if (prefsRef.current.sound) audio.unlock();
      const prev = gameRef.current;
      if (prev.status === "generating" || prev.status === "won" || prev.status === "lost") return;

      // First click anywhere: generate the field around this square and open it.
      if (!prev.board) {
        if (prev.status !== "idle") return;
        requestFirstBoard(prev, target);
        return;
      }

      if (prev.status !== "playing") return;
      const board = prev.board;
      const inputMode: InputMode = prefsRef.current.inputMode;

      if (inputMode === "flag") {
        if (prev.revealed[target] === 1) {
          chordWithState(prev, target);
          return;
        }
        const outcome = applyFlag(board, prev.revealed, prev.flags, target);
        applyFlagOutcome(prev, outcome, target);
        return;
      }

      if (prev.flags[target] === 1) return;
      if (prev.revealed[target] === 1) {
        if (prefsRef.current.singleClickChord) chordWithState(prev, target);
        return;
      }
      const outcome = applyReveal(board, prev.revealed, prev.flags, target);
      if (!outcome.changed) return;
      applyOutcome(prev, board, "reveal", target, outcome);
    },
    [applyFlagOutcome, applyOutcome, chordWithState, requestFirstBoard],
  );

  const flagAction = useCallback(
    (target: number) => {
      if (prefsRef.current.sound) audio.unlock();
      const prev = gameRef.current;
      if (prev.status !== "playing" || !prev.board) return;
      if (prev.revealed[target] === 1) return;
      const outcome = applyFlag(prev.board, prev.revealed, prev.flags, target);
      applyFlagOutcome(prev, outcome, target);
    },
    [applyFlagOutcome],
  );

  const chordAction = useCallback(
    (target: number) => {
      if (prefsRef.current.sound) audio.unlock();
      const prev = gameRef.current;
      if (prev.status !== "playing") return;
      chordWithState(prev, target);
    },
    [chordWithState],
  );

  // ---------- analyzer ----------

  const requestHint = useCallback(() => {
    if (hintLoadingRef.current) return;
    const prev = gameRef.current;
    if (!prev.board) {
      notify("Click any square first — hints need an open field.", "info");
      return;
    }
    if (prev.status === "won" || prev.status === "lost") {
      notify("Field closed. Start a new field to use hints.", "info");
      return;
    }

    hintLoadingRef.current = true;
    setHintLoading(true);
    const gameId = prev.id;
    const stamp = prev.history.length;
    getBridge()
      .analyzeHint({ board: prev.board, revealed: prev.revealed, flags: prev.flags })
      .then((result) => {
        const current = gameRef.current;
        if (current.id !== gameId || current.history.length !== stamp || current.status !== "playing") return;
        const highlight: HintHighlight = {
          cells: result.cells,
          clueCells: result.clueCells,
          kind: result.kind,
          explanation: result.explanation,
        };
        commitGame({ ...current, hint: highlight });
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : "Unknown analyzer error.";
        notify(`Analysis failed: ${message}`, "error");
      })
      .finally(() => {
        hintLoadingRef.current = false;
        setHintLoading(false);
      });
  }, [commitGame, getBridge, notify]);

  // ---------- preferences and backup ----------

  const setPreference = useCallback(
    <K extends keyof Preferences>(key: K, value: Preferences[K]) => {
      const next = { ...prefsRef.current, [key]: value };
      commitPrefs(next);
      if (key === "sound") audio.setEnabled(Boolean(value));
    },
    [commitPrefs],
  );

  const toggleInputMode = useCallback(() => {
    const nextMode: InputMode = prefsRef.current.inputMode === "reveal" ? "flag" : "reveal";
    commitPrefs({ ...prefsRef.current, inputMode: nextMode });
    notify(nextMode === "flag" ? "Flag mode: tap hidden cells to mark mines." : "Reveal mode: tap hidden cells to excavate.", "info");
  }, [commitPrefs, notify]);

  const exportBackup = useCallback((): string => {
    return serializeEnvelope(
      {
        version: STORAGE_VERSION,
        savedAt: Date.now(),
        stats: statsRef.current,
        prefs: prefsRef.current,
        active: gameRef.current,
      },
      true,
    );
  }, []);

  const importBackup = useCallback(
    (raw: string): boolean => {
      const decoded = decodeEnvelope(raw, typeof document !== "undefined" && document.hidden);
      if (!decoded) return false;
      generationTokenRef.current += 1;

      commitStats(decoded.stats);
      const nextPrefs = { ...decoded.prefs };
      commitPrefs(nextPrefs);
      audio.setEnabled(nextPrefs.sound);

      const restored = decoded.active ?? makeIdleGame();
      commitGame(restored);
      setChordFlash(null);
      return true;
    },
    [commitGame, commitPrefs, commitStats],
  );

  const shareUrl = useCallback((): string => {
    const current = gameRef.current;
    return buildShareUrl({
      mode: current.mode,
      config: current.config,
      seedLabel: current.seedLabel,
      engine: current.engine,
      firstClick: current.board?.firstClick ?? null,
      origin: window.location.origin,
      pathname: window.location.pathname,
    });
  }, []);

  // ---------- derived view ----------

  const dailyRecord = stats.daily[today] ?? null;
  const dailyStreak = currentDailyStreak(stats.daily, today);
  const bestStreak = bestDailyStreak(stats.daily);

  return {
    game,
    stats,
    prefs,
    today,
    toast,
    hintLoading,
    chordFlash,
    dailyRecord,
    dailyStreak,
    bestStreak,
    notify,
    startGame,
    restartGame,
    switchEngine,
    deployCustom,
    primaryAction,
    flagAction,
    chordAction,
    requestHint,
    setPreference,
    toggleInputMode,
    exportBackup,
    importBackup,
    shareUrl,
    elapsedNow: () => elapsedNow(gameRef.current),
  };
}

export type AquiferController = ReturnType<typeof useAquifer>;
