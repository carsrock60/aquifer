import type { BoardData, HintResult } from "./types";
import { buildNeighborTable, floodOpen } from "./board";
import { formatCoordinate, pluralize } from "./formats";

interface Constraint {
  clue: number;
  cells: number[];
  rem: number;
}

interface SolverContext {
  width: number;
  height: number;
  adjacency: Uint8Array;
  minesMask: Uint8Array;
  neighbors: number[][];
}

interface PropagationState {
  /** False when the visible clues contradict each other. */
  ok: boolean;
  solved: boolean;
  revealed: Uint8Array;
  flags: Uint8Array;
  iterations: number;
}

export interface SolveResult {
  solved: boolean;
  revealed: Uint8Array;
  flags: Uint8Array;
  iterations: number;
  stalled: boolean;
}

interface ForcedMove {
  cell: number;
  mine: boolean;
  clueCells: number[];
}

function makeContext(board: Pick<BoardData, "width" | "height" | "adjacency" | "minesMask">): SolverContext {
  return {
    width: board.width,
    height: board.height,
    adjacency: board.adjacency,
    minesMask: board.minesMask,
    neighbors: buildNeighborTable(board.width, board.height),
  };
}

/**
 * Builds one constraint per revealed numbered clue. Returns null as soon as the
 * visible information is contradictory (e.g. more flags than the clue's number, or
 * more remaining mines than hidden neighbors).
 */
function buildConstraints(
  context: SolverContext,
  revealed: Uint8Array,
  flags: Uint8Array,
): Constraint[] | null {
  const { neighbors, adjacency } = context;
  const constraints: Constraint[] = [];
  for (let clue = 0; clue < adjacency.length; clue += 1) {
    if (revealed[clue] === 0 || adjacency[clue] === 0) continue;
    const cells: number[] = [];
    let flagged = 0;
    for (const neighbor of neighbors[clue]) {
      if (flags[neighbor] === 1) flagged += 1;
      else if (revealed[neighbor] === 0) cells.push(neighbor);
    }
    const rem = adjacency[clue] - flagged;
    if (rem < 0 || rem > cells.length) return null;
    if (cells.length === 0) continue;
    constraints.push({ clue, cells, rem });
  }
  return constraints;
}

function isSubset(small: number[], large: number[]): boolean {
  for (const cell of small) {
    if (!large.includes(cell)) return false;
  }
  return true;
}

function difference(large: number[], small: number[]): number[] {
  return large.filter((cell) => !small.includes(cell));
}

function allSafeRevealed(minesMask: Uint8Array, revealed: Uint8Array): boolean {
  for (let i = 0; i < minesMask.length; i += 1) {
    if (minesMask[i] === 0 && revealed[i] === 0) return false;
  }
  return true;
}

function revealBatch(
  revealed: Uint8Array,
  adjacency: Uint8Array,
  cells: number[],
  width: number,
  height: number,
): void {
  for (const cell of cells) {
    if (revealed[cell] === 0) floodOpen(revealed, adjacency, cell, width, height);
  }
}

/**
 * Deterministic constraint propagation:
 *  1. Saturation — a clue with zero remaining mines makes all hidden neighbors safe.
 *  2. Saturation — a clue whose remaining mines equal its hidden count marks them all.
 *  3. Subset reduction — if A's frontier is contained in B's, the difference B\A holds
 *     (remB - remA) mines, which forces cells safe at 0 or mined at full size.
 *
 * Returns ok=false when the visible clues become contradictory.
 */
function propagate(
  context: SolverContext,
  revealedInput: Uint8Array,
  flagsInput: Uint8Array,
  maxIterations = 2400,
): PropagationState {
  const { width, height, adjacency, minesMask } = context;
  const revealed = revealedInput.slice();
  const flags = flagsInput.slice();
  let iterations = 0;

  for (; iterations < maxIterations; iterations += 1) {
    if (allSafeRevealed(minesMask, revealed)) {
      return { ok: true, solved: true, revealed, flags, iterations };
    }

    const constraints = buildConstraints(context, revealed, flags);
    if (constraints === null) {
      return { ok: false, solved: false, revealed, flags, iterations };
    }
    if (constraints.length === 0) break;

    // Rule 1: saturated safe cells.
    const safeCells = new Set<number>();
    for (const constraint of constraints) {
      if (constraint.rem === 0) {
        for (const cell of constraint.cells) {
          if (revealed[cell] === 0 && flags[cell] === 0) safeCells.add(cell);
        }
      }
    }
    if (safeCells.size > 0) {
      revealBatch(revealed, adjacency, [...safeCells], width, height);
      continue;
    }

    // Rule 2: saturated mines.
    let flaggedAny = false;
    for (const constraint of constraints) {
      if (constraint.rem === constraint.cells.length) {
        for (const cell of constraint.cells) {
          if (flags[cell] === 0 && revealed[cell] === 0) {
            flags[cell] = 1;
            flaggedAny = true;
          }
        }
      }
    }
    if (flaggedAny) continue;

    // Rule 3a: subset reduction forcing safe cells.
    let subsetSafe: number[] | null = null;
    for (let i = 0; i < constraints.length && subsetSafe === null; i += 1) {
      const small = constraints[i];
      for (let j = 0; j < constraints.length; j += 1) {
        if (i === j) continue;
        const large = constraints[j];
        if (small.rem > large.rem || small.cells.length >= large.cells.length) continue;
        if (!isSubset(small.cells, large.cells)) continue;
        const diff = difference(large.cells, small.cells);
        if (diff.length > 0 && large.rem - small.rem === 0) {
          subsetSafe = diff;
          break;
        }
      }
    }
    if (subsetSafe !== null) {
      revealBatch(revealed, adjacency, subsetSafe, width, height);
      continue;
    }

    // Rule 3b: subset reduction forcing mines.
    let subsetMines: number[] | null = null;
    for (let i = 0; i < constraints.length && subsetMines === null; i += 1) {
      const small = constraints[i];
      for (let j = 0; j < constraints.length; j += 1) {
        if (i === j) continue;
        const large = constraints[j];
        if (small.rem > large.rem || small.cells.length >= large.cells.length) continue;
        if (!isSubset(small.cells, large.cells)) continue;
        const diff = difference(large.cells, small.cells);
        if (diff.length > 0 && large.rem - small.rem === diff.length) {
          subsetMines = diff;
          break;
        }
      }
    }
    if (subsetMines !== null) {
      for (const cell of subsetMines) {
        if (revealed[cell] === 0) flags[cell] = 1;
      }
      continue;
    }

    break;
  }

  return {
    ok: true,
    solved: allSafeRevealed(minesMask, revealed),
    revealed,
    flags,
    iterations,
  };
}

function clueCellsAround(context: SolverContext, revealed: Uint8Array, cell: number): number[] {
  const clues: number[] = [];
  for (const neighbor of context.neighbors[cell]) {
    if (revealed[neighbor] === 1 && context.adjacency[neighbor] > 0) clues.push(neighbor);
  }
  return clues;
}

/**
 * Forced-move probing (failed-literal test). For a frontier cell it asks:
 *   - "What if this cell is a mine?"  → if propagation contradicts, the cell is safe.
 *   - "What if this cell is safe?"    → if propagation contradicts, the cell is a mine.
 * Everything is derived from visible clues and flags only; hidden mines are never read.
 */
function findProbe(context: SolverContext, revealed: Uint8Array, flags: Uint8Array): ForcedMove | null {
  const constraints = buildConstraints(context, revealed, flags);
  if (constraints === null || constraints.length === 0) return null;

  const ordered = [...constraints].sort((a, b) => a.cells.length - b.cells.length || a.clue - b.clue);
  const seen = new Set<number>();

  for (const constraint of ordered) {
    for (const cell of constraint.cells) {
      if (seen.has(cell) || revealed[cell] === 1 || flags[cell] === 1) continue;
      seen.add(cell);

      // Hypothesis: the cell is a mine. Contradiction means it is safe.
      const mineFlags = flags.slice();
      mineFlags[cell] = 1;
      const asMine = propagate(context, revealed, mineFlags);
      if (!asMine.ok) {
        return { cell, mine: false, clueCells: clueCellsAround(context, revealed, cell) };
      }

      // Hypothesis: the cell is safe. Contradiction means it is a mine.
      const safeRevealed = revealed.slice();
      floodOpen(safeRevealed, context.adjacency, cell, context.width, context.height);
      const asSafe = propagate(context, safeRevealed, flags);
      if (!asSafe.ok) {
        return { cell, mine: true, clueCells: clueCellsAround(context, revealed, cell) };
      }

      // Bound worst-case analyzer work on very wide, open frontiers.
      if (seen.size >= 240) return null;
    }
  }
  return null;
}

/**
 * Full no-guess solver: deterministic propagation first, then forced-move probing
 * when the basic rules stall. "solved" means a player can finish the field using only
 * forced deductions from the supplied state.
 */
export function solveBoard(
  board: Pick<BoardData, "width" | "height" | "adjacency" | "minesMask">,
  revealedInput: Uint8Array,
  flagsInput: Uint8Array,
  maxIterations = 3200,
): SolveResult {
  const context = makeContext(board);
  let state = propagate(context, revealedInput, flagsInput);
  let iterations = state.iterations;

  for (let probe = 0; probe < 320 && state.ok && !state.solved; probe += 1) {
    const forced = findProbe(context, state.revealed, state.flags);
    if (!forced) break;

    if (forced.mine) {
      state.flags[forced.cell] = 1;
    } else {
      floodOpen(state.revealed, context.adjacency, forced.cell, context.width, context.height);
    }
    iterations += 1;
    state = propagate(context, state.revealed, state.flags);
    iterations += state.iterations;
  }

  return {
    solved: state.ok && allSafeRevealed(board.minesMask, state.revealed),
    revealed: state.revealed,
    flags: state.flags,
    iterations,
    stalled: !state.ok || iterations >= maxIterations,
  };
}

/**
 * Explainable, non-cheating hint. Inspects only what the player can already see
 * (revealed clues, their flags, and hidden neighbors) and returns the next forced
 * deduction together with the frontier clues that justify it.
 */
export function analyzeHint(
  board: BoardData,
  revealed: Uint8Array,
  flags: Uint8Array,
): HintResult {
  const { width } = board;
  if (allSafeRevealed(board.minesMask, revealed)) {
    return {
      kind: "none",
      rule: "none",
      cells: [],
      clueCells: [],
      explanation: "Field complete. No frontier deductions remain.",
    };
  }

  const context = makeContext(board);
  const constraints = buildConstraints(context, revealed, flags);
  if (constraints === null) {
    return {
      kind: "none",
      rule: "none",
      cells: [],
      clueCells: [],
      explanation: "Your flags contradict a visible clue. Re-check flagged cells before analyzing.",
    };
  }

  // Saturation — safe. Prefer the tightest cluster.
  const safeConstraints = constraints
    .filter((constraint) => constraint.rem === 0)
    .sort((a, b) => a.cells.length - b.cells.length || a.clue - b.clue);
  if (safeConstraints.length > 0) {
    const chosen = safeConstraints[0];
    const coord = formatCoordinate(chosen.clue, width);
    const flagged = context.neighbors[chosen.clue].length - chosen.cells.length - countRevealedNeighbors(context.neighbors[chosen.clue], revealed);
    return {
      kind: "safe",
      rule: "saturation",
      cells: chosen.cells.slice(),
      clueCells: [chosen.clue],
      explanation: `Saturation at ${coord}: ${pluralize(flagged, "flag")} account for every adjacent mine — ${pluralize(chosen.cells.length, "highlighted neighbor")} ${chosen.cells.length === 1 ? "is" : "are"} safe.`,
    };
  }

  // Saturation — mines. Prefer the tightest cluster.
  const mineConstraints = constraints
    .filter((constraint) => constraint.rem === constraint.cells.length)
    .sort((a, b) => a.cells.length - b.cells.length || a.clue - b.clue);
  if (mineConstraints.length > 0) {
    const chosen = mineConstraints[0];
    const coord = formatCoordinate(chosen.clue, width);
    return {
      kind: "mine",
      rule: "saturation",
      cells: chosen.cells.slice(),
      clueCells: [chosen.clue],
      explanation: `Saturation at ${coord}: ${pluralize(chosen.cells.length, "highlighted cell")} must contain the clue's remaining ${chosen.cells.length === 1 ? "mine" : "mines"}.`,
    };
  }

  // Subset — safe difference first.
  for (let i = 0; i < constraints.length; i += 1) {
    const small = constraints[i];
    for (let j = 0; j < constraints.length; j += 1) {
      if (i === j) continue;
      const large = constraints[j];
      if (small.rem > large.rem || small.cells.length >= large.cells.length) continue;
      if (!isSubset(small.cells, large.cells)) continue;
      const diff = difference(large.cells, small.cells);
      if (diff.length > 0 && large.rem - small.rem === 0) {
        const a = formatCoordinate(small.clue, width);
        const b = formatCoordinate(large.clue, width);
        return {
          kind: "safe",
          rule: "subset",
          cells: diff,
          clueCells: [small.clue, large.clue],
          explanation: `Subset deduction: ${a}'s frontier sits inside ${b}'s — the shared boundary absorbs all remaining mines, so ${pluralize(diff.length, "highlighted cell")} ${diff.length === 1 ? "is" : "are"} safe.`,
        };
      }
    }
  }

  // Subset — mines in the difference.
  for (let i = 0; i < constraints.length; i += 1) {
    const small = constraints[i];
    for (let j = 0; j < constraints.length; j += 1) {
      if (i === j) continue;
      const large = constraints[j];
      if (small.rem > large.rem || small.cells.length >= large.cells.length) continue;
      if (!isSubset(small.cells, large.cells)) continue;
      const diff = difference(large.cells, small.cells);
      const forced = large.rem - small.rem;
      if (diff.length > 0 && forced > 0 && forced === diff.length) {
        const a = formatCoordinate(small.clue, width);
        const b = formatCoordinate(large.clue, width);
        return {
          kind: "mine",
          rule: "subset",
          cells: diff,
          clueCells: [small.clue, large.clue],
          explanation: `Subset deduction: ${a} and ${b} share a frontier — the excess boundary forces ${pluralize(forced, "mine")} into the highlighted ${forced === 1 ? "cell" : "cells"}.`,
        };
      }
    }
  }

  // Failed-literal probing: test both assumptions for frontier cells.
  const forced = findProbe(context, revealed, flags);
  if (forced) {
    const coord = formatCoordinate(forced.cell, width);
    const clueList = forced.clueCells.map((clue) => formatCoordinate(clue, width)).join(" / ");
    const cluePhrase = clueList ? `clue ${clueList}` : "the frontier";
    return {
      kind: forced.mine ? "mine" : "safe",
      rule: "probe",
      cells: [forced.cell],
      clueCells: forced.clueCells,
      explanation: forced.mine
        ? `Forced-move test: if ${coord} were safe, ${cluePhrase} could not place all its remaining mines — ${coord} must be a mine.`
        : `Forced-move test: if ${coord} were a mine, ${cluePhrase} would hold more flags than its number — ${coord} is safe.`,
    };
  }

  return {
    kind: "none",
    rule: "none",
    cells: [],
    clueCells: [],
    explanation: "No forced deduction is exposed on this frontier. The next uncover requires judgment.",
  };
}

function countRevealedNeighbors(neighbors: number[], revealed: Uint8Array): number {
  let count = 0;
  for (const neighbor of neighbors) count += revealed[neighbor];
  return count;
}
