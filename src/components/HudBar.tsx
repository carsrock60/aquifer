import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { AquiferController } from "../hooks/useAquifer";
import type { GameStatus } from "../engine/types";
import { countFlags } from "../engine/board";
import { b3bvProgress } from "../engine/b3bv";
import { modeLabel } from "../engine/presets";
import { formatClock } from "../engine/formats";
import {
  IconAnalyze,
  IconFlag,
  IconInfo,
  IconPauseClock,
  IconRestart,
  IconReveal,
} from "./Icons";

interface LiveClockProps {
  status: GameStatus;
  paused: boolean;
  clockBaseMs: number;
  clockStartedAt: number | null;
}

function LiveClock({ status, paused, clockBaseMs, clockStartedAt }: LiveClockProps) {
  const [now, setNow] = useState(() => (typeof performance !== "undefined" ? performance.now() : 0));

  useEffect(() => {
    if (status !== "playing" || paused || clockStartedAt === null) return;
    setNow(performance.now());
    const interval = window.setInterval(() => setNow(performance.now()), 50);
    return () => window.clearInterval(interval);
  }, [status, paused, clockStartedAt]);

  let value = clockBaseMs;
  if (status === "playing" && !paused && clockStartedAt !== null) {
    value = clockBaseMs + Math.max(0, now - clockStartedAt);
  }

  return <span className="telemetry-value">{formatClock(value)}</span>;
}

interface B3bvInfoProps {
  status: GameStatus;
  hasBoard: boolean;
}

/** Hover / focus / tap info card for the 3BV readout, including what to do next. */
function B3bvInfo({ status, hasBoard }: B3bvInfoProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const pointerToggleRef = useRef<boolean | null>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [open]);

  const next = !hasBoard
    ? "Click any square to start. Your first click grows a wide, organic clearing and generates the field around it."
    : status === "playing"
      ? "Reveal safe squares, flag mines with right-click, click a satisfied number to chord it, or press H for a hint."
      : status === "won"
        ? "Copy your result, or start a new field for a brand-new seed and puzzle."
        : status === "lost"
          ? "Start a new field (R) for a fresh seed and a clean board."
          : "Generating a no-guess field around your click…";

  return (
    <span
      className="info-wrap"
      ref={wrapRef}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        className="info-trigger"
        aria-label="About 3BV and what to do next"
        aria-expanded={open}
        onPointerDown={() => {
          // Remember whether the card was open before focus/click so a tap toggles cleanly
          // instead of opening on focus and immediately closing on click.
          pointerToggleRef.current = open;
        }}
        onClick={() => {
          const wasOpen = pointerToggleRef.current;
          pointerToggleRef.current = null;
          setOpen((value) => (wasOpen === null ? !value : !wasOpen));
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
        }}
        onBlur={(event) => {
          if (!wrapRef.current?.contains(event.relatedTarget as Node | null)) setOpen(false);
        }}
      >
        <IconInfo size={12} />
      </button>
      <AnimatePresence>
        {open ? (
          <motion.div
            className="info-popover"
            role="tooltip"
            initial={{ opacity: 0, y: 6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.97 }}
            transition={{ type: "spring", stiffness: 480, damping: 34 }}
          >
            <span className="hud-kicker">3BV · BOARD BENCHMARK</span>
            <p>
              3BV is the minimum number of clicks a perfect solve needs. The meter shows how much of the
              safe field you have cleared, and 3BV/s is your pace.
            </p>
            <p className="info-next">
              <span className="info-next-label">NEXT</span>
              {next}
            </p>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </span>
  );
}

export function HudBar({ controller }: { controller: AquiferController }) {
  const {
    game,
    prefs,
    hintLoading,
    restartGame,
    toggleInputMode,
    requestHint,
  } = controller;

  const board = game.board;
  const remaining = (board?.mines ?? game.config.mines) - countFlags(game.flags);
  const progress = board ? b3bvProgress(board, game.revealed) : 0;
  const b3bvTotal = board?.b3bv ?? 0;
  const pauseVisible = game.status === "playing" && game.paused;
  const remainingText = remaining < 0 ? `-${String(Math.abs(remaining)).padStart(2, "0")}` : String(remaining).padStart(3, "0");

  return (
    <section className="hud-bar" aria-label="Field telemetry and controls">
      <div className="hud-field">
        <span className="hud-field-name">{modeLabel(game.mode)}</span>
        <span className="hud-field-dims">
          {game.config.width} × {game.config.height} <span className="sep">·</span> {game.config.mines} mines
        </span>
      </div>

      <div className="hud-telemetry">
        <div className="hud-cell hud-mines">
          <span className="hud-kicker">MINES</span>
          <span className="telemetry-value">
            <IconFlag size={14} className="telemetry-icon accent" />
            {remainingText}
          </span>
        </div>

        <div className={`hud-cell hud-timer ${pauseVisible ? "is-paused" : ""}`}>
          <span className="hud-kicker">
            TIME
            {pauseVisible ? (
              <span className="pause-flag">
                <IconPauseClock size={11} /> PAUSED
              </span>
            ) : null}
          </span>
          <LiveClock
            status={game.status}
            paused={game.paused}
            clockBaseMs={game.clockBaseMs}
            clockStartedAt={game.clockStartedAt}
          />
        </div>

        <div className="hud-cell hud-b3bv">
          <span className="hud-kicker">
            3BV <B3bvInfo status={game.status} hasBoard={board !== null} />
          </span>
          <div className="b3bv-readout">
            <span className="telemetry-value">{board ? b3bvTotal : "—"}</span>
            <span className="b3bv-side">
              <span className="b3bv-percent">{board ? `${progress}% cleared` : "click to start"}</span>
              <span className="b3bv-meter" aria-hidden="true">
                <motion.span
                  className="b3bv-meter-fill"
                  initial={false}
                  animate={{ width: `${progress}%` }}
                  transition={{ type: "spring", stiffness: 180, damping: 28 }}
                />
              </span>
            </span>
          </div>
        </div>
      </div>

      <div className="hud-tools">
        <motion.button
          type="button"
          className={`input-mode-toggle ${prefs.inputMode}`}
          onClick={toggleInputMode}
          whileTap={{ scale: 0.95 }}
          aria-label={`Input mode: ${prefs.inputMode}. Switch input mode. Shortcut Q.`}
          title="Toggle Reveal / Flag input mode (Q)"
        >
          <span className="input-mode-value">
            {prefs.inputMode === "reveal" ? <IconReveal size={15} /> : <IconFlag size={15} />}
            <span>{prefs.inputMode === "reveal" ? "Reveal" : "Flag"}</span>
          </span>
          <span className="input-mode-switch" aria-hidden="true">
            <span />
          </span>
        </motion.button>

        <motion.button
          type="button"
          className="hud-action analyze-button"
          onClick={requestHint}
          disabled={hintLoading}
          whileTap={{ scale: 0.95 }}
          aria-label={hintLoading ? "Analyzing frontier" : "Get a hint for the next forced move. Shortcut H."}
          title="Hint — explain the next forced move (H)"
        >
          <IconAnalyze size={16} className={hintLoading ? "spin-slow" : ""} />
          <span>{hintLoading ? "Thinking" : "Hint"}</span>
        </motion.button>

        <motion.button
          type="button"
          className="hud-action restart-button"
          onClick={restartGame}
          whileTap={{ scale: 0.95 }}
          aria-label="New field. Shortcut R."
          title="New field — new seed, click any square (R)"
        >
          <IconRestart size={16} />
          <span>New</span>
        </motion.button>
      </div>
    </section>
  );
}
