import type { BoardData } from "./types";
import { getNeighbors } from "./board";

export interface B3bvResult {
  value: number;
  openings: number;
  isolated: number;
  openingCells: number[];
}

/**
 * Bechtel's Board Benchmark Value: the minimum number of clicks needed to clear a board
 * if every non-opening safe cell can be revealed by chording.
 * It equals zero-connected openings plus numbered cells not touching any zero.
 */
export function calculate3BVFromMasks(
  minesMask: Uint8Array,
  adjacency: Uint8Array,
  width: number,
  height: number,
): B3bvResult {
  const total = width * height;
  const visitedZero = new Uint8Array(total);
  const coveredByOpening = new Uint8Array(total);
  const openingCells: number[] = [];

  for (let index = 0; index < total; index += 1) {
    if (minesMask[index] === 1 || adjacency[index] !== 0 || visitedZero[index] === 1) continue;
    openingCells.push(index);
    const queue: number[] = [index];
    visitedZero[index] = 1;
    let head = 0;
    while (head < queue.length) {
      const current = queue[head];
      head += 1;
      for (const neighbor of getNeighbors(current, width, height)) {
        if (minesMask[neighbor] === 1) continue;
        if (adjacency[neighbor] === 0) {
          if (visitedZero[neighbor] === 0) {
            visitedZero[neighbor] = 1;
            queue.push(neighbor);
            coveredByOpening[neighbor] = 1;
          }
        } else {
          coveredByOpening[neighbor] = 1;
        }
      }
    }
  }

  let isolated = 0;
  for (let index = 0; index < total; index += 1) {
    if (minesMask[index] === 0 && adjacency[index] > 0 && coveredByOpening[index] === 0) {
      isolated += 1;
    }
  }

  return {
    value: openingCells.length + isolated,
    openings: openingCells.length,
    isolated,
    openingCells,
  };
}

export function calculate3BV(board: BoardData): number {
  return calculate3BVFromMasks(board.minesMask, board.adjacency, board.width, board.height).value;
}

/** 3BV progress is the share of benchmark cells already visibly resolved (never above 100%). */
export function b3bvProgress(board: BoardData, revealed: Uint8Array): number {
  const total = board.width * board.height;
  let safeRevealed = 0;
  let safeTotal = 0;
  for (let i = 0; i < total; i += 1) {
    if (board.minesMask[i] === 1) continue;
    safeTotal += 1;
    safeRevealed += revealed[i];
  }
  return safeTotal > 0 ? Math.min(100, Math.round((safeRevealed / safeTotal) * 100)) : 0;
}

/** Classify how far 3BV progress is for the HUD. */
export function formatB3bvProgress(board: BoardData, revealed: Uint8Array): string {
  return `${b3bvProgress(board, revealed)}%`;
}
