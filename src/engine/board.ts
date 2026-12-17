import type { BoardData } from "./types";

const OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];

export function getNeighbors(index: number, width: number, height: number): number[] {
  const x = index % width;
  const y = Math.floor(index / width);
  const result: number[] = [];
  for (const [dx, dy] of OFFSETS) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx >= 0 && nx < width && ny >= 0 && ny < height) result.push(ny * width + nx);
  }
  return result;
}

/** Precomputed neighbor map used by the hot solver loops. */
export function buildNeighborTable(width: number, height: number): number[][] {
  const table: number[][] = new Array(width * height);
  for (let index = 0; index < table.length; index += 1) {
    table[index] = getNeighbors(index, width, height);
  }
  return table;
}

export function computeAdjacency(minesMask: Uint8Array, width: number, height: number): Uint8Array {
  const adjacency = new Uint8Array(width * height);
  for (let index = 0; index < adjacency.length; index += 1) {
    if (minesMask[index] === 1) continue;
    let count = 0;
    for (const neighbor of getNeighbors(index, width, height)) {
      count += minesMask[neighbor];
    }
    adjacency[index] = count;
  }
  return adjacency;
}

/** The nine-cell block around a cell (or fewer on edges and corners). */
export function safeZoneIndices(center: number, width: number, height: number): number[] {
  return [center, ...getNeighbors(center, width, height)];
}

export const OPENING_WALK_MIN_STEPS = 4;
export const OPENING_WALK_MAX_STEPS = 8;

export interface OrganicOpening {
  /** Cells visited by the random walk, starting with the clicked cell. */
  visited: number[];
  /** Every visited cell plus all eight of its neighbors — always mine-free. */
  protectedCells: Set<number>;
}

/**
 * Grows an irregular, connected opening around `start`:
 *
 * 1. Pick a walk length of 4–8 steps from `random`.
 * 2. Each step moves to an in-bounds adjacent cell (8 directions), preferring cells the
 *    walk has not visited yet so it wanders outward instead of looping on itself.
 * 3. Every visited cell and all of its eight neighbors join `protectedCells`.
 *
 * When protecting a step would leave fewer than `minCandidates` cells outside the cluster
 * (so there would not be enough room for the mines), the walk is capped: that step picks
 * another valid neighbor, or the walk ends early. The clicked cell's own block is always
 * protected first, because sanitized configs keep `mines <= total - 9`.
 *
 * `random` is consumed in a fixed order, so the same RNG state always yields the same
 * opening. Returns the protected set; the mine layout is shuffled separately from it.
 */
export function organicOpening(
  start: number,
  width: number,
  height: number,
  random: () => number,
  minCandidates = 0,
): OrganicOpening {
  const total = width * height;
  const protectedCells = new Set<number>();
  const visited: number[] = [];
  const seen = new Set<number>();

  // The clicked cell and its neighbours are protected up front and never capped.
  for (const cell of safeZoneIndices(start, width, height)) protectedCells.add(cell);
  visited.push(start);
  seen.add(start);

  // Leave room for at least `minCandidates` cells outside the protected cluster.
  const budget = Math.max(protectedCells.size, total - Math.max(0, minCandidates));

  const span = OPENING_WALK_MAX_STEPS - OPENING_WALK_MIN_STEPS + 1;
  const targetSteps = OPENING_WALK_MIN_STEPS + Math.floor(random() * span);

  let current = start;
  for (let step = 0; step < targetSteps; step += 1) {
    const neighbors = getNeighbors(current, width, height);
    if (neighbors.length === 0) break;

    // Fisher–Yates over the valid neighbours so the move is uniform among the options
    // still open to us, then prefer unvisited cells and fall back to visited ones.
    for (let i = neighbors.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      const swap = neighbors[i];
      neighbors[i] = neighbors[j];
      neighbors[j] = swap;
    }
    const ordered = [
      ...neighbors.filter((cell) => !seen.has(cell)),
      ...neighbors.filter((cell) => seen.has(cell)),
    ];

    let moved = false;
    for (const next of ordered) {
      const additions = safeZoneIndices(next, width, height).filter((cell) => !protectedCells.has(cell));
      if (protectedCells.size + additions.length > budget) continue;
      for (const cell of additions) protectedCells.add(cell);
      if (!seen.has(next)) {
        seen.add(next);
        visited.push(next);
      }
      current = next;
      moved = true;
      break;
    }
    // No adjacent step fits without starving mine placement: cap the walk here.
    if (!moved) break;
  }

  return { visited, protectedCells };
}

/**
 * Reveals a cell with 8-directional Minesweeper flood-fill (BFS). A zero cell opens all
 * eight of its neighbors; every zero neighbor is queued so the clearing keeps expanding,
 * while numbered tiles are revealed as the stopping perimeter and never expanded.
 * Mutates `revealed` and returns the cells opened in expansion order, so the UI can
 * stagger them by radial distance.
 */
export function floodOpen(
  revealed: Uint8Array,
  adjacency: Uint8Array,
  start: number,
  width: number,
  height: number,
): number[] {
  if (revealed[start] === 1) return [];
  const opened: number[] = [];

  revealed[start] = 1;
  opened.push(start);
  // A numbered cell stops immediately: only a zero cell starts a cascade.
  if (adjacency[start] !== 0) return opened;

  const queue: number[] = [start];
  let head = 0;
  while (head < queue.length) {
    const current = queue[head];
    head += 1;
    // `current` is a zero cell. Reveal all eight neighbors; zero neighbors join the queue
    // exactly once (they are marked revealed here and skipped by later zeros), numbered
    // neighbors are the stopping perimeter and are never queued.
    for (const neighbor of getNeighbors(current, width, height)) {
      if (revealed[neighbor] === 1) continue;
      revealed[neighbor] = 1;
      opened.push(neighbor);
      if (adjacency[neighbor] === 0) queue.push(neighbor);
    }
  }
  return opened;
}

export function countFlags(flags: Uint8Array): number {
  let count = 0;
  for (let i = 0; i < flags.length; i += 1) count += flags[i];
  return count;
}

export function countRevealed(revealed: Uint8Array): number {
  let count = 0;
  for (let i = 0; i < revealed.length; i += 1) count += revealed[i];
  return count;
}

export function isWon(board: BoardData, revealed: Uint8Array): boolean {
  const total = board.width * board.height;
  for (let i = 0; i < total; i += 1) {
    if (board.minesMask[i] === 0 && revealed[i] === 0) return false;
  }
  return true;
}

export function coveredSafeCells(board: BoardData, revealed: Uint8Array): number {
  const total = board.width * board.height;
  let count = 0;
  for (let i = 0; i < total; i += 1) {
    if (board.minesMask[i] === 0 && revealed[i] === 0) count += 1;
  }
  return count;
}

export interface RevealOutcome {
  revealed: Uint8Array;
  flags: Uint8Array;
  exploded: number | null;
  opened: number[];
  status: "playing" | "won" | "lost";
  changed: boolean;
}

/**
 * Reveals a covered cell. Reveals never place, remove, or alter flags: every flag on the
 * board is the player's own, during play and after the field is finished.
 */
export function applyReveal(
  board: BoardData,
  revealedInput: Uint8Array,
  flagsInput: Uint8Array,
  target: number,
): RevealOutcome {
  if (revealedInput[target] === 1 || flagsInput[target] === 1) {
    return {
      revealed: revealedInput,
      flags: flagsInput,
      exploded: null,
      opened: [],
      status: isWon(board, revealedInput) ? "won" : "playing",
      changed: false,
    };
  }

  const revealed = revealedInput.slice();
  const flags = flagsInput.slice();

  if (board.minesMask[target] === 1) {
    revealed[target] = 1;
    return {
      revealed,
      flags,
      exploded: target,
      opened: [target],
      status: "lost",
      changed: true,
    };
  }

  const opened = floodOpen(revealed, board.adjacency, target, board.width, board.height);
  // Flags are untouched here, including when the field is cleared: the player's flags
  // stay exactly as they placed them.
  const status: RevealOutcome["status"] = isWon(board, revealed) ? "won" : "playing";
  return { revealed, flags, exploded: null, opened, status, changed: true };
}

export function applyFlag(
  board: BoardData,
  revealedInput: Uint8Array,
  flagsInput: Uint8Array,
  target: number,
): RevealOutcome {
  if (revealedInput[target] === 1) {
    return {
      revealed: revealedInput,
      flags: flagsInput,
      exploded: null,
      opened: [],
      status: isWon(board, revealedInput) ? "won" : "playing",
      changed: false,
    };
  }
  const flags = flagsInput.slice();
  flags[target] = flags[target] === 1 ? 0 : 1;
  return {
    revealed: revealedInput,
    flags,
    exploded: null,
    opened: [],
    status: "playing",
    changed: true,
  };
}

export interface ChordCheck {
  ready: boolean;
  neighbors: number[];
  unknown: number[];
  flagged: number;
  needed: number;
}

export function checkChord(
  board: BoardData,
  revealed: Uint8Array,
  flags: Uint8Array,
  target: number,
): ChordCheck {
  const neighbors = getNeighbors(target, board.width, board.height);
  if (revealed[target] !== 1 || board.adjacency[target] === 0) {
    return { ready: false, neighbors, unknown: [], flagged: 0, needed: board.adjacency[target] };
  }
  let flagged = 0;
  const unknown: number[] = [];
  for (const neighbor of neighbors) {
    if (flags[neighbor] === 1) flagged += 1;
    else if (revealed[neighbor] === 0) unknown.push(neighbor);
  }
  return {
    ready: unknown.length > 0 && flagged === board.adjacency[target],
    neighbors,
    unknown,
    flagged,
    needed: board.adjacency[target],
  };
}

/**
 * Chords a satisfied revealed number: opens every unflagged hidden neighbor. Like a
 * plain reveal, a chord never places or removes flags.
 */
export function applyChord(
  board: BoardData,
  revealedInput: Uint8Array,
  flagsInput: Uint8Array,
  target: number,
): RevealOutcome {
  const check = checkChord(board, revealedInput, flagsInput, target);
  const base: RevealOutcome = {
    revealed: revealedInput,
    flags: flagsInput,
    exploded: null,
    opened: [],
    status: "playing",
    changed: false,
  };
  if (!check.ready) return base;

  const revealed = revealedInput.slice();
  const flags = flagsInput.slice();
  const opened: number[] = [];

  for (const cell of check.unknown) {
    if (revealed[cell] === 1 || flags[cell] === 1) continue;
    if (board.minesMask[cell] === 1) {
      revealed[cell] = 1;
      opened.push(cell);
      return {
        revealed,
        flags,
        exploded: cell,
        opened,
        status: "lost",
        changed: true,
      };
    }
    opened.push(...floodOpen(revealed, board.adjacency, cell, board.width, board.height));
  }

  const status: RevealOutcome["status"] = isWon(board, revealed) ? "won" : "playing";
  return {
    revealed,
    flags,
    exploded: null,
    opened,
    status,
    changed: opened.length > 0,
  };
}
