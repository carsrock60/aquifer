import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type WheelEvent as ReactWheelEvent,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import type { AquiferController } from "../hooks/useAquifer";
import type { BoardData } from "../engine/types";
import { formatCoordinate } from "../engine/formats";
import { IconMinus, IconPlus, IconFit } from "./Icons";

const BASE_CELL = 36;
const MIN_CELL = 6;
const MAX_CELL = 46;
const BOARD_BORDER = 2;
const REVEAL_EASE: [number, number, number, number] = [0.2, 0.75, 0.25, 1];
const SHOCK_EASE: [number, number, number, number] = [0.15, 0.65, 0.25, 1];

interface GameGridProps {
  controller: AquiferController;
}

function placeholderBoard(config: { width: number; height: number; mines: number }): BoardData {
  const size = config.width * config.height;
  return {
    width: config.width,
    height: config.height,
    mines: config.mines,
    seedLabel: "",
    seedHash: 0,
    engine: "logic",
    verified: false,
    logicFallback: false,
    firstClick: 0,
    attempts: 0,
    generationMs: 0,
    b3bv: 0,
    openingCells: [],
    adjacency: new Uint8Array(size),
    minesMask: new Uint8Array(size),
  };
}

interface FlagMarkProps {
  won?: boolean;
  motionOn: boolean;
  cellScale: number;
}

function FlagMark({ won = false, motionOn, cellScale }: FlagMarkProps) {
  return (
    <motion.span
      className={`flag-mark ${won ? "flag-mark-won" : ""}`}
      aria-hidden="true"
      initial={motionOn ? { scale: cellScale * 0.5, y: 1, opacity: 0.25 } : false}
      animate={{ scale: cellScale, y: 0, opacity: 1 }}
      transition={motionOn ? { type: "spring", stiffness: 520, damping: 26 } : { duration: 0 }}
    >
      <span className="flag-cloth" />
      <span className="flag-pole" />
      <span className="flag-foot" />
    </motion.span>
  );
}

export function GameGrid({ controller }: GameGridProps) {
  const {
    game,
    prefs,
    chordFlash,
    primaryAction,
    flagAction,
    chordAction,
    restartGame,
    requestHint,
    toggleInputMode,
  } = controller;

  const board = game.board ?? placeholderBoard(game.config);
  const { width, height } = board;
  const size = width * height;
  const boardReady = game.board !== null;
  const finished = game.status === "won" || game.status === "lost";
  const motionOn = !prefs.reducedMotion;

  const shellRef = useRef<HTMLDivElement>(null);
  const cellRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [cellSize, setCellSize] = useState(BASE_CELL);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [cursor, setCursor] = useState(0);
  const [keyboardMode, setKeyboardMode] = useState(false);
  const [dismissedFlashSeq, setDismissedFlashSeq] = useState(0);

  const panRef = useRef<{
    active: boolean;
    moved: boolean;
    pointerId: number;
    x: number;
    y: number;
    originX: number;
    originY: number;
  }>({
    active: false,
    moved: false,
    pointerId: -1,
    x: 0,
    y: 0,
    originX: 0,
    originY: 0,
  });
  const suppressClickRef = useRef(false);
  const panResetRef = useRef<number | null>(null);
  const longPressRef = useRef<{ timer: number | null; cell: number; fired: boolean }>({
    timer: null,
    cell: -1,
    fired: false,
  });
  const multiRef = useRef(false);
  const hintRef = useRef(controller.requestHint);
  hintRef.current = requestHint;
  const toggleModeRef = useRef(controller.toggleInputMode);
  toggleModeRef.current = toggleInputMode;
  const restartRef = useRef(controller.restartGame);
  restartRef.current = restartGame;

  const clampCursor = useCallback((index: number) => Math.min(size - 1, Math.max(0, index)), [size]);

  useEffect(() => {
    setCursor((current) => clampCursor(current));
  }, [clampCursor, width, height]);

  // Fit the field to the available stage.
  useLayoutEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;
    const compute = () => {
      const rect = shell.getBoundingClientRect();
      // Keep a tighter gutter on phones so large fields stay legible.
      const gutter = rect.width <= 520 ? 16 : 40;
      const availableWidth = Math.max(80, rect.width - gutter);
      const availableHeight = Math.max(120, rect.height - 92);
      const fitted = Math.floor(
        Math.min(
          (availableWidth - BOARD_BORDER) / width,
          (availableHeight - BOARD_BORDER) / height,
          MAX_CELL,
        ),
      );
      setCellSize(Math.max(MIN_CELL, fitted));
    };
    compute();
    const observer = new ResizeObserver(compute);
    observer.observe(shell);
    return () => observer.disconnect();
  }, [width, height]);

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    panRef.current.active = false;
    panRef.current.moved = false;
    suppressClickRef.current = false;
  }, [game.id, width, height]);

  useEffect(() => {
    return () => {
      if (panResetRef.current !== null) window.clearTimeout(panResetRef.current);
    };
  }, []);

  // The chord-denied flash is driven by a motion overlay and clears itself quickly.
  useEffect(() => {
    if (!chordFlash) return;
    const timeout = window.setTimeout(() => setDismissedFlashSeq(chordFlash.seq), 460);
    return () => window.clearTimeout(timeout);
  }, [chordFlash]);

  const moveCursor = useCallback(
    (dx: number, dy: number) => {
      setKeyboardMode(true);
      setCursor((current) => {
        const x = current % width;
        const y = Math.floor(current / width);
        const nx = Math.min(width - 1, Math.max(0, x + dx));
        const ny = Math.min(height - 1, Math.max(0, y + dy));
        const next = ny * width + nx;
        queueMicrotask(() => cellRefs.current[next]?.focus({ preventScroll: true }));
        return next;
      });
    },
    [width, height],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target !== null &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (typing) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      const key = event.key.toLowerCase();
      const insideGrid = target !== null && shellRef.current?.contains(target) === true;

      if (key === "arrowup" || key === "w") {
        event.preventDefault();
        moveCursor(0, -1);
      } else if (key === "arrowdown" || key === "s") {
        event.preventDefault();
        moveCursor(0, 1);
      } else if (key === "arrowleft" || key === "a") {
        event.preventDefault();
        moveCursor(-1, 0);
      } else if (key === "arrowright" || key === "d") {
        event.preventDefault();
        moveCursor(1, 0);
      } else if (event.key === "Enter") {
        event.preventDefault();
        if (insideGrid) {
          cellRefs.current[cursor]?.click();
        } else {
          shellRef.current?.focus({ preventScroll: true });
          setKeyboardMode(true);
        }
      } else if (event.key === " ") {
        if (insideGrid) {
          event.preventDefault();
          cellRefs.current[cursor]?.click();
          setKeyboardMode(true);
        } else {
          event.preventDefault();
          toggleModeRef.current();
        }
      } else if (key === "f") {
        event.preventDefault();
        if (game.status === "playing") {
          flagAction(cursor);
          setKeyboardMode(true);
        }
      } else if (key === "q") {
        event.preventDefault();
        toggleModeRef.current();
      } else if (key === "r") {
        event.preventDefault();
        restartRef.current();
      } else if (key === "h") {
        event.preventDefault();
        hintRef.current();
      }
    },
    [cursor, flagAction, game.status, moveCursor],
  );

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleKeyDown]);

  // ---------- pointer interactions ----------

  function clearLongPress() {
    if (longPressRef.current.timer !== null) {
      window.clearTimeout(longPressRef.current.timer);
    }
    longPressRef.current.timer = null;
    longPressRef.current.cell = -1;
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLButtonElement>, index: number) {
    setKeyboardMode(false);
    setCursor(index);
    if (event.pointerType === "mouse" && event.button === 1) {
      event.preventDefault();
      chordAction(index);
      return;
    }
    if (event.pointerType === "touch" || event.pointerType === "pen") {
      clearLongPress();
      longPressRef.current.cell = index;
      longPressRef.current.fired = false;
      longPressRef.current.timer = window.setTimeout(() => {
        if (longPressRef.current.cell === index) {
          longPressRef.current.fired = true;
          flagAction(index);
          try {
            navigator.vibrate?.(8);
          } catch {
            // Haptics are optional.
          }
        }
      }, 420);
    }
  }

  function handlePointerUp(index: number) {
    if (longPressRef.current.cell === index) {
      clearLongPress();
    }
  }

  function handlePointerCancel() {
    clearLongPress();
  }

  function handleClick(event: ReactMouseEvent<HTMLButtonElement>, index: number) {
    event.preventDefault();
    if (suppressClickRef.current) return;
    if (longPressRef.current.fired) {
      longPressRef.current.fired = false;
      return;
    }
    if (multiRef.current) {
      multiRef.current = false;
      return;
    }
    shellRef.current?.focus({ preventScroll: true });
    primaryAction(index);
  }

  function handleContextMenu(event: ReactMouseEvent<HTMLButtonElement>, index: number) {
    event.preventDefault();
    if (longPressRef.current.fired) return;
    if (boardReady && game.revealed[index] === 1) chordAction(index);
    else flagAction(index);
  }

  function handleDoubleChord(event: ReactMouseEvent<HTMLButtonElement>, index: number) {
    if (event.buttons === 3) {
      multiRef.current = true;
      chordAction(index);
    }
  }

  function handleSpotlightMove(event: ReactPointerEvent<HTMLDivElement>) {
    const node = event.currentTarget;
    const rect = node.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    node.style.setProperty("--spot-x", `${x}px`);
    node.style.setProperty("--spot-y", `${y}px`);
    node.style.setProperty("--spot-opacity", "1");
  }

  function handleSpotlightLeave(event: ReactPointerEvent<HTMLDivElement>) {
    event.currentTarget.style.setProperty("--spot-opacity", "0");
  }

  // Panning: shift-drag, middle-drag, or touch drag when zoomed.
  function handleStagePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    const isTouch = event.pointerType === "touch" || event.pointerType === "pen";
    const isMousePan = (event.button === 1 && event.pointerType === "mouse") || event.shiftKey;
    const isTouchPan = isTouch && zoom > 1;
    if (!isMousePan && !isTouchPan) return;
    if (!isTouch) event.preventDefault();
    panRef.current = {
      active: true,
      moved: false,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      originX: pan.x,
      originY: pan.y,
    };
    // Mouse pans capture immediately. Touch waits until the finger actually moves,
    // so a plain tap still reaches the cell underneath.
    if (!isTouch) event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handleStagePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const panState = panRef.current;
    if (!panState.active || panState.pointerId !== event.pointerId) return;
    const dx = event.clientX - panState.x;
    const dy = event.clientY - panState.y;
    const isTouch = event.pointerType === "touch" || event.pointerType === "pen";
    if (isTouch && !panState.moved) {
      if (Math.hypot(dx, dy) < 7) return;
      panState.moved = true;
      suppressClickRef.current = true;
      clearLongPress();
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture is best-effort; panning still works while over the stage.
      }
    }
    setPan({
      x: panState.originX + dx,
      y: panState.originY + dy,
    });
  }

  function handleStagePointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    const panState = panRef.current;
    if (panState.pointerId !== event.pointerId) return;
    const wasMoved = panState.moved;
    panState.active = false;
    panState.moved = false;
    if (wasMoved) {
      // Swallow the synthetic click that follows a drag, then re-enable taps.
      if (panResetRef.current !== null) window.clearTimeout(panResetRef.current);
      panResetRef.current = window.setTimeout(() => {
        suppressClickRef.current = false;
        panResetRef.current = null;
      }, 80);
    }
  }

  function zoomBy(delta: number) {
    setZoom((current) => Math.min(2.6, Math.max(0.6, Math.round((current + delta) * 100) / 100)));
  }

  function resetView() {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }

  // Wheel zoom with Ctrl / Meta (trackpad pinch).
  function handleWheel(event: ReactWheelEvent<HTMLDivElement>) {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    zoomBy(event.deltaY < 0 ? 0.1 : -0.1);
  }

  // ---------- rendering ----------

  const cellScale = Math.max(0.55, Math.min(1, cellSize / 36));
  const lastReveal = game.lastReveal;
  const revealSet = new Set<number>(lastReveal ? lastReveal.cells : []);
  const revealOrigin = lastReveal?.origin ?? -1;
  const activeFlash = chordFlash && chordFlash.seq !== dismissedFlashSeq ? chordFlash : null;
  const flashCells = new Set<number>(activeFlash ? activeFlash.cells : []);
  const hintCells = new Set<number>(game.hint?.cells ?? []);
  const hintClues = new Set<number>(game.hint?.clueCells ?? []);
  const hintKind = game.hint?.kind ?? "none";
  const cursorX = cursor % width;
  const cursorY = Math.floor(cursor / width);

  const boardStyle = {
    width: width * cellSize + BOARD_BORDER,
    height: height * cellSize + BOARD_BORDER,
    gridTemplateColumns: `repeat(${width}, ${cellSize}px)`,
    gridAutoRows: `${cellSize}px`,
    "--cell-size": `${cellSize}px`,
    "--cell-scale": String(cellScale),
    transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
  } as CSSProperties;

  const stageStyle = {
    "--spot-x": "50%",
    "--spot-y": "50%",
    "--spot-opacity": "0",
  } as CSSProperties;

  return (
    <motion.div
      className={`field-stage ${prefs.reducedMotion ? "reduced-motion" : ""}`}
      ref={shellRef}
      tabIndex={0}
      role="application"
      aria-label={`Minesweeper field, ${width} by ${height}. Use arrow keys or WASD to move, Enter or Space to reveal, F to flag.`}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: motionOn ? 0.22 : 0 }}
    >
      <div
        className={`field-viewport ${zoom > 1 ? "is-zoomed" : ""}`}
        style={stageStyle}
        onPointerMove={handleSpotlightMove}
        onPointerLeave={handleSpotlightLeave}
        onPointerDown={handleStagePointerDown}
        onPointerMoveCapture={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onPointerCancel={handleStagePointerUp}
        onWheel={handleWheel}
      >
        <div
          className="field-board-wrap"
          style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
        >
          <div
            className={`field-board ${finished ? `is-${game.status}` : ""} ${keyboardMode ? "show-reticle" : ""} ${boardReady ? "" : "is-placeholder"}`}
            style={boardStyle}
            role="grid"
            aria-rowcount={height}
            aria-colcount={width}
            aria-busy={game.status === "generating"}
            data-engine={game.engine}
          >
            {Array.from({ length: size }, (_, index) => {
              const x = index % width;
              const y = Math.floor(index / width);
              const isRevealed = boardReady && game.revealed[index] === 1;
              const isFlag = boardReady && game.flags[index] === 1;
              const isMine = board.minesMask[index] === 1;
              const adjacency = board.adjacency[index];
              const isExploded = boardReady && game.exploded === index;
              const isWrongFlag = finished && isFlag && !isMine;
              const isHiddenMine = finished && isMine && !isRevealed && !isFlag;
              const isLethal = finished && game.status === "lost" && isMine && (isRevealed || isHiddenMine);
              const isHint = hintCells.has(index);
              const isHintClue = hintClues.has(index);
              const isFlashing = activeFlash !== null && flashCells.has(index);
              const isCascade = boardReady && lastReveal !== null && revealSet.has(index);

              let delay = 0;
              if (isCascade && revealOrigin >= 0) {
                const ox = revealOrigin % width;
                const oy = Math.floor(revealOrigin / width);
                delay = Math.min(320, Math.hypot(x - ox, y - oy) * 14);
              }
              const flashDelay = Math.min(140, Math.hypot(x - cursorX, y - cursorY) * 12);

              let visual = "covered";
              if (isRevealed) visual = isMine ? "mine-revealed" : "revealed";
              if (isHiddenMine) visual = "mine-revealed";
              if (isWrongFlag) visual = "flag-wrong";

              const classes = [
                "cell",
                `cell-${visual}`,
                isExploded ? "is-lethal" : "",
                isLethal && !isExploded ? "is-mine-shown" : "",
                isHint ? `is-hint hint-${hintKind}` : "",
                isHintClue ? "is-hint-clue" : "",
                isFlashing ? "is-chord-flash" : "",
                isCascade ? "is-cascade" : "",
                cursor === index ? "is-cursor" : "",
              ]
                .filter(Boolean)
                .join(" ");

              let content: ReactNode = null;
              if (finished && isMine) {
                content = (
                  <>
                    <motion.span
                      className={`mine-core ${isExploded ? "lethal-core" : ""}`}
                      aria-hidden="true"
                      initial={motionOn ? { scale: cellScale * 0.35, rotate: 45, opacity: 0 } : false}
                      animate={
                        isExploded
                          ? {
                              scale: motionOn ? [cellScale * 0.4, cellScale * 1.5, cellScale * 1.15] : cellScale * 1.15,
                              rotate: 45,
                              opacity: 1,
                            }
                          : { scale: cellScale, rotate: 45, opacity: 1 }
                      }
                      transition={
                        motionOn
                          ? isExploded
                            ? { duration: 0.52, ease: [0.15, 0.7, 0.2, 1] }
                            : { type: "spring", stiffness: 380, damping: 26 }
                          : { duration: 0 }
                      }
                    />
                    {isFlag ? (
                      <FlagMark won={game.status === "won"} motionOn={motionOn} cellScale={cellScale} />
                    ) : null}
                  </>
                );
              } else if (isFlag) {
                content = <FlagMark motionOn={motionOn} cellScale={cellScale} />;
              } else if (isRevealed && adjacency > 0) {
                content = (
                  <motion.span
                    className="cell-number"
                    initial={motionOn ? { opacity: 0, scale: 0.78 } : false}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={
                      motionOn ? { type: "spring", stiffness: 460, damping: 28 } : { duration: 0 }
                    }
                  >
                    {adjacency}
                  </motion.span>
                );
              }

              const stateLabel =
                isRevealed && !isMine
                  ? adjacency > 0
                    ? `revealed, ${adjacency}`
                    : "revealed, clear"
                  : isFlag
                    ? "flagged"
                    : "covered";
              const label = `${formatCoordinate(index, width)} — ${stateLabel}${finished && isMine ? ", mine" : ""}${isExploded ? ", detonated" : ""}`;

              return (
                <motion.button
                  key={index}
                  ref={(node) => {
                    cellRefs.current[index] = node;
                  }}
                  type="button"
                  role="gridcell"
                  tabIndex={-1}
                  aria-label={label}
                  aria-selected={isRevealed || isFlag}
                  className={classes}
                  data-num={adjacency > 0 ? adjacency : undefined}
                  data-x={x}
                  data-y={y}
                  initial={false}
                  animate={
                    isCascade && motionOn
                      ? { scale: [0.84, 1], opacity: [0.35, 1] }
                      : { scale: 1, opacity: 1 }
                  }
                  transition={
                    isCascade && motionOn
                      ? { duration: 0.26, delay: delay / 1000, ease: REVEAL_EASE }
                      : { duration: 0 }
                  }
                  onPointerDown={(event) => handlePointerDown(event, index)}
                  onPointerUp={() => handlePointerUp(index)}
                  onPointerCancel={handlePointerCancel}
                  onMouseUp={(event) => handleDoubleChord(event, index)}
                  onClick={(event) => handleClick(event, index)}
                  onContextMenu={(event) => handleContextMenu(event, index)}
                >
                  {content}
                  {isHint ? (
                    <motion.span
                      className={`hint-ring hint-ring-${hintKind}`}
                      aria-hidden="true"
                      initial={false}
                      animate={motionOn ? { opacity: [0.35, 1, 0.35] } : { opacity: 0.75 }}
                      transition={
                        motionOn
                          ? { duration: 1.6, repeat: Infinity, ease: "easeInOut" }
                          : { duration: 0 }
                      }
                    />
                  ) : null}
                  {isHintClue ? <span className="hint-clue-ring" aria-hidden="true" /> : null}
                  {isFlashing ? (
                    <motion.span
                      className="chord-flash"
                      aria-hidden="true"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: [0, 1, 0] }}
                      transition={{
                        duration: motionOn ? 0.38 : 0,
                        delay: motionOn ? flashDelay / 1000 : 0,
                        ease: "easeOut",
                      }}
                    />
                  ) : null}
                </motion.button>
              );
            })}
          </div>
        </div>

        {game.status === "lost" && motionOn ? (
          <motion.span
            key={`shock-${game.id}-${game.exploded ?? 0}`}
            className="shockwave"
            aria-hidden="true"
            initial={{ scale: 1, opacity: 0.85 }}
            animate={{ scale: 52, opacity: 0 }}
            transition={{ duration: 0.72, ease: SHOCK_EASE }}
          />
        ) : null}
        {game.status === "won" && motionOn ? (
          <motion.span
            key={`victory-${game.id}`}
            className="victory-rule"
            aria-hidden="true"
            initial={{ scaleX: 0, opacity: 0 }}
            animate={{ scaleX: 1, opacity: 1 }}
            transition={{ duration: 0.6, ease: REVEAL_EASE }}
          />
        ) : null}

        <AnimatePresence mode="wait" initial={false}>
          {!boardReady ? (
            <motion.div
              key={game.status === "generating" ? "busy" : "idle"}
              className={`entry-overlay ${game.status === "generating" ? "is-busy" : "is-idle"}`}
              role="status"
              aria-live="polite"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: motionOn ? 0.2 : 0, ease: "easeOut" }}
            >
              {game.status === "generating" ? (
                <>
                  <span className="loading-rule" aria-hidden="true" />
                  <span className="overlay-title">CALIBRATING FIELD</span>
                  <span className="overlay-sub">
                    {game.engine === "logic"
                      ? "Solving the opening for pure deduction"
                      : "Shuffling strata"}
                  </span>
                </>
              ) : (
                <>
                  <span className="overlay-title">CLICK ANY SQUARE TO START</span>
                  <span className="overlay-sub">
                    {game.generationError
                      ? `${game.generationError} Click any square to try again.`
                      : "Your first click grows a wide, organic clearing — never a mine in it or along its edge."}
                  </span>
                </>
              )}
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      <div className="field-controls" aria-label="View controls">
        <motion.button
          type="button"
          className="icon-button bordered"
          onClick={() => zoomBy(-0.12)}
          whileTap={{ scale: 0.9 }}
          aria-label="Zoom out"
          title="Zoom out"
        >
          <IconMinus size={15} />
        </motion.button>
        <span className="zoom-readout" aria-live="off">
          {Math.round(zoom * 100)}%
        </span>
        <motion.button
          type="button"
          className="icon-button bordered"
          onClick={() => zoomBy(0.12)}
          whileTap={{ scale: 0.9 }}
          aria-label="Zoom in"
          title="Zoom in"
        >
          <IconPlus size={15} />
        </motion.button>
        <span className="control-divider" aria-hidden="true" />
        <motion.button
          type="button"
          className="icon-button bordered"
          onClick={resetView}
          whileTap={{ scale: 0.9 }}
          aria-label="Fit field to viewport"
          title="Fit (Shift + drag to pan)"
        >
          <IconFit size={15} />
        </motion.button>
      </div>
    </motion.div>
  );
}
