import type { BoardData, GenerateRequest } from "./types";
import { calculate3BVFromMasks } from "./b3bv";
import { computeAdjacency, floodOpen, organicOpening, safeZoneIndices } from "./board";
import { hashString, mixSeed, mulberry32 } from "./prng";
import { sanitizeConfig } from "./presets";
import { solveBoard } from "./solver";

const LOGIC_ATTEMPTS = 220;

function now(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

/**
 * Unbiased Fisher–Yates shuffle of `items`, driven by `random`. Every permutation is
 * equally likely because index `i` is swapped with a uniform pick from `0..i`.
 */
export function fisherYatesShuffle<T>(items: T[], random: () => number): T[] {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    const swap = items[i];
    items[i] = items[j];
    items[j] = swap;
  }
  return items;
}

function buildBoard(
  width: number,
  height: number,
  mines: number,
  minesMask: Uint8Array,
  request: GenerateRequest,
  seedHash: number,
  attempts: number,
  verified: boolean,
  logicFallback: boolean,
  elapsedMs: number,
): BoardData {
  const adjacency = computeAdjacency(minesMask, width, height);
  const benchmark = calculate3BVFromMasks(minesMask, adjacency, width, height);
  return {
    width,
    height,
    mines,
    seedLabel: request.seedLabel,
    seedHash,
    engine: request.engine,
    verified,
    logicFallback,
    firstClick: request.firstClick,
    attempts,
    generationMs: Math.round(elapsedMs * 10) / 10,
    b3bv: benchmark.value,
    openingCells: benchmark.openingCells,
    adjacency,
    minesMask,
  };
}

/**
 * Deterministic board generator. Nothing is placed until the first click is known.
 *
 * Every attempt:
 * 1. Grows an organic opening around the clicked cell with a seeded random walk of 4–8
 *    steps; every visited cell and its eight neighbors become `protectedCells`.
 * 2. Puts every cell outside `protectedCells` into one flat candidate list, shuffles it
 *    with an unbiased Fisher–Yates shuffle, and turns the first `mines` entries into mines.
 *    The walk is capped if needed so the candidate list always covers the mine count.
 * 3. Computes the 8-neighbor adjacency counts.
 *
 * - `logic`: rejection-samples layouts until the CSP subset-reduction solver clears the
 *   whole board from the opening using pure deduction. The same seed + firstClick always
 *   yields the same accepted layout.
 * - `rng`: accepts the first layout from the same procedure (one shuffle, one walk).
 */
export function generateBoard(request: GenerateRequest): BoardData {
  const started = now();
  const config = sanitizeConfig(request.config);
  const { width, height, mines } = config;
  const total = width * height;
  const firstClick = Math.min(total - 1, Math.max(0, Math.round(request.firstClick)));
  const seedHash = hashString(request.seedLabel);
  const maxAttempts = request.engine === "logic" ? LOGIC_ATTEMPTS : 1;

  let lastMinesMask: Uint8Array | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const random = mulberry32(mixSeed(seedHash, attempt));

    // 1. Organic, connected, irregular opening: random walk + all 8 neighbors, capped so
    //    at least `mines` candidate cells remain outside the protected cluster.
    const opening = organicOpening(firstClick, width, height, random, mines);

    // 2. Uniform mine placement over every cell that is not protected.
    const candidates: number[] = [];
    for (let index = 0; index < total; index += 1) {
      if (!opening.protectedCells.has(index)) candidates.push(index);
    }
    fisherYatesShuffle(candidates, random);
    const minesMask = new Uint8Array(total);
    for (let i = 0; i < mines; i += 1) minesMask[candidates[i]] = 1;

    // 3. Adjacent mine counts across all eight neighbors (also rebuilt in buildBoard for
    //    the accepted layout).
    const adjacency = computeAdjacency(minesMask, width, height);

    if (request.engine === "rng") {
      return buildBoard(
        width,
        height,
        mines,
        minesMask,
        request,
        seedHash,
        1,
        false,
        false,
        now() - started,
      );
    }

    const revealed = new Uint8Array(total);
    const flags = new Uint8Array(total);
    floodOpen(revealed, adjacency, firstClick, width, height);
    const solution = solveBoard(
      { width, height, adjacency, minesMask },
      revealed,
      flags,
    );
    if (solution.solved) {
      return buildBoard(
        width,
        height,
        mines,
        minesMask,
        request,
        seedHash,
        attempt + 1,
        true,
        false,
        now() - started,
      );
    }

    // Keep only the raw layout. Benchmarking is deferred until we know the board is used.
    lastMinesMask = minesMask;
  }

  if (lastMinesMask) {
    return buildBoard(
      width,
      height,
      mines,
      lastMinesMask,
      request,
      seedHash,
      maxAttempts,
      false,
      true,
      now() - started,
    );
  }

  // Unreachable for sanitized configs (the candidate list always covers the mine count),
  // kept for total safety: fill the first cells outside the clicked cell's block.
  const fallbackSafe = new Set(safeZoneIndices(firstClick, width, height));
  const fallbackMask = new Uint8Array(total);
  let placed = 0;
  for (let i = 0; i < total && placed < mines; i += 1) {
    if (!fallbackSafe.has(i)) {
      fallbackMask[i] = 1;
      placed += 1;
    }
  }
  return buildBoard(
    width,
    height,
    mines,
    fallbackMask,
    request,
    seedHash,
    1,
    false,
    true,
    now() - started,
  );
}
