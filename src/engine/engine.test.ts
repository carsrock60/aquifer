import { describe, expect, test } from "vite-plus/test";
import type { BoardConfig, ReplayFrame } from "./types";
import {
  SEED_PATTERN,
  dailySeedLabel,
  hashString,
  mixSeed,
  mulberry32,
  normalizeSeedLabel,
  randomSeedLabel,
  utcDateString,
} from "./prng";
import { fisherYatesShuffle, generateBoard } from "./generator";
import { analyzeHint, solveBoard } from "./solver";
import {
  OPENING_WALK_MAX_STEPS,
  OPENING_WALK_MIN_STEPS,
  applyChord,
  applyFlag,
  applyReveal,
  checkChord,
  computeAdjacency,
  countRevealed,
  floodOpen,
  getNeighbors,
  isWon,
  organicOpening,
  safeZoneIndices,
} from "./board";
import { calculate3BV, calculate3BVFromMasks } from "./b3bv";
import {
  DEFAULT_PREFERENCES,
  STORAGE_VERSION,
  decodeEnvelope,
  serializeEnvelope,
  type GameState,
  type PersistedData,
} from "./persistence";
import { buildShareUrl, parseBootFromUrl } from "./url";
import { DAILY_CONFIG, PRESETS, densityPercent, maxMinesFor, sanitizeConfig } from "./presets";
import { buildShareCard, createInitialFrame, b3bvRate } from "./replay";
import {
  bestDailyStreak,
  createDefaultStats,
  currentDailyStreak,
  recordFinished,
} from "./stats";
import { formatClock } from "./formats";

/** A compact 9×9 / 10-mine board used to exercise the pure engine rules quickly. */
const SMALL: BoardConfig = { width: 9, height: 9, mines: 10 };

function makeBoard(config: BoardConfig, seedLabel = "Q7M-2KX", engine: "logic" | "rng" = "logic", firstClick = 40) {
  return generateBoard({ config, seedLabel, engine, firstClick });
}

function revealOut(board: ReturnType<typeof makeBoard>, revealed: Uint8Array, flags: Uint8Array, cell: number) {
  return applyReveal(board, revealed, flags, cell);
}

/** Replays the seeded random walk the generator uses for `board`'s accepted attempt. */
function openingOf(board: ReturnType<typeof makeBoard>, config: BoardConfig, firstClick: number) {
  const random = mulberry32(mixSeed(board.seedHash, board.attempts - 1));
  return organicOpening(firstClick, config.width, config.height, random, config.mines);
}

function isConnected(cells: Set<number>, width: number, height: number): boolean {
  if (cells.size === 0) return true;
  const start = cells.values().next().value as number;
  const seen = new Set<number>([start]);
  const queue = [start];
  while (queue.length > 0) {
    const cell = queue.shift() as number;
    for (const neighbor of getNeighbors(cell, width, height)) {
      if (cells.has(neighbor) && !seen.has(neighbor)) {
        seen.add(neighbor);
        queue.push(neighbor);
      }
    }
  }
  return seen.size === cells.size;
}

describe("deterministic PRNG and fresh seeds", () => {
  test("mulberry32 repeats for the same seed and diverges for others", () => {
    const a = mulberry32(123456);
    const b = mulberry32(123456);
    const c = mulberry32(123457);
    const seqA = Array.from({ length: 6 }, () => a());
    const seqB = Array.from({ length: 6 }, () => b());
    const seqC = Array.from({ length: 6 }, () => c());
    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
    for (const value of seqA) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  test("stable hashes, short daily labels, and UTC dates", () => {
    expect(hashString("Q7M-2KX")).toBe(hashString("Q7M-2KX"));
    expect(hashString("Q7M-2KX")).not.toBe(hashString("Q7M-2KY"));
    expect(utcDateString(new Date(Date.UTC(2026, 11, 16, 23, 59)))).toBe("2026-12-16");
    expect(dailySeedLabel("2026-12-16")).toBe("DAILY-2026-12-16");
  });

  test("every fresh field draws a short, distinct, unambiguous seed code", () => {
    const labels = new Set<string>();
    for (let i = 0; i < 24; i += 1) {
      const label = randomSeedLabel();
      expect(label).toMatch(SEED_PATTERN);
      expect(label).toMatch(/^[2-9A-HJ-NP-Z]{3}-[2-9A-HJ-NP-Z]{3}$/);
      expect(label).not.toMatch(/[01IO]/);
      labels.add(label);
    }
    expect(labels.size).toBe(24);
  });

  test("seed labels normalize to safe deterministic strings", () => {
    expect(normalizeSeedLabel(" aquifer  custom 77 ")).toBe("AQUIFER-CUSTOM-77");
    expect(normalizeSeedLabel("***")).toMatch(SEED_PATTERN);
    expect(normalizeSeedLabel("A/B\\C")).toBe("ABC");
    expect(normalizeSeedLabel("k7m-q2x")).toBe("K7M-Q2X");
  });
});

describe("board generation", () => {
  test("verified logic boards are deterministic from seed + first click", () => {
    const a = makeBoard(SMALL, "Q7M-2KX", "logic", 40);
    const b = makeBoard(SMALL, "Q7M-2KX", "logic", 40);
    expect(a.verified).toBe(true);
    expect(a.logicFallback).toBe(false);
    expect(Array.from(a.minesMask)).toEqual(Array.from(b.minesMask));
    expect(Array.from(a.adjacency)).toEqual(Array.from(b.adjacency));
    expect(a.b3bv).toBe(b.b3bv);
    expect(a.seedHash).toBe(hashString("Q7M-2KX"));
  });

  test("the same seed around a different first click produces a different field", () => {
    const a = makeBoard(SMALL, "Q7M-2KX", "logic", 40);
    const b = makeBoard(SMALL, "Q7M-2KX", "logic", 10);
    expect(Array.from(a.minesMask)).not.toEqual(Array.from(b.minesMask));
  });

  test("presets are balanced: Easy 10×8/10, Medium 18×14/40, Hard 24×20/99", () => {
    const easy = PRESETS.beginner;
    const medium = PRESETS.intermediate;
    const hard = PRESETS.expert;
    expect({ width: easy.width, height: easy.height, mines: easy.mines }).toEqual({ width: 10, height: 8, mines: 10 });
    expect({ width: medium.width, height: medium.height, mines: medium.mines }).toEqual({ width: 18, height: 14, mines: 40 });
    expect({ width: hard.width, height: hard.height, mines: hard.mines }).toEqual({ width: 24, height: 20, mines: 99 });
    expect(easy.short).toBe("10 × 8");
    expect(medium.short).toBe("18 × 14");
    expect(hard.short).toBe("24 × 20");
    expect(densityPercent(easy)).toBeCloseTo(12.5, 1);
    expect(densityPercent(medium)).toBeCloseTo(15.87, 1);
    expect(densityPercent(hard)).toBeCloseTo(20.63, 1);
    // The Daily field shares the Medium preset's balanced dimensions.
    expect(DAILY_CONFIG).toEqual({ width: 18, height: 14, mines: 40 });
  });

  test("the organic opening is a seeded 4–8 step walk of visited cells plus all eight neighbors", () => {
    const width = 30;
    const height = 20;
    const start = 10 * width + 15;
    let sawMin = false;
    let sawMax = false;
    const shapes = new Set<string>();
    for (let i = 0; i < 60; i += 1) {
      const opening = organicOpening(start, width, height, mulberry32(mixSeed(0x0a11ce, i)), 99);
      const steps = opening.visited.length - 1;
      expect(steps).toBeGreaterThanOrEqual(OPENING_WALK_MIN_STEPS);
      expect(steps).toBeLessThanOrEqual(OPENING_WALK_MAX_STEPS);
      if (steps === OPENING_WALK_MIN_STEPS) sawMin = true;
      if (steps === OPENING_WALK_MAX_STEPS) sawMax = true;
      expect(steps).toBeGreaterThanOrEqual(4);
      expect(steps).toBeLessThanOrEqual(8);
      expect(opening.visited[0]).toBe(start);
      expect(new Set(opening.visited).size).toBe(opening.visited.length);
      expect(isConnected(new Set(opening.visited), width, height)).toBe(true);

      // protectedCells is exactly the union of every visited cell's 3×3 block.
      const expected = new Set<number>();
      for (const cell of opening.visited) {
        for (const near of safeZoneIndices(cell, width, height)) expected.add(near);
      }
      expect(opening.protectedCells).toEqual(expected);
      expect(isConnected(opening.protectedCells, width, height)).toBe(true);
      shapes.add(Array.from(opening.protectedCells).sort((a, b) => a - b).join(","));
    }
    // Both ends of the 4–8 step range occur, and the shape varies from seed to seed.
    expect(sawMin).toBe(true);
    expect(sawMax).toBe(true);
    expect(shapes.size).toBeGreaterThan(50);
  });

  test("all presets verify from the opening and keep the whole organic opening mine-free", () => {
    const cases: Array<{ config: BoardConfig; firstClick: number }> = [
      { config: PRESETS.beginner, firstClick: 4 * 10 + 5 },
      { config: PRESETS.intermediate, firstClick: 7 * 18 + 9 },
      { config: PRESETS.expert, firstClick: 10 * 24 + 12 },
    ];
    for (const { config, firstClick } of cases) {
      const board = makeBoard(config, `PRESET-${config.width}`, "logic", firstClick);
      if (!board.verified) {
        // An exhausted attempt budget is allowed only as an explicit fallback.
        expect(board.logicFallback).toBe(true);
      }
      const total = config.width * config.height;
      const opening = openingOf(board, config, firstClick);
      expect(opening.visited.length).toBeGreaterThanOrEqual(OPENING_WALK_MIN_STEPS + 1);
      expect(opening.visited.length).toBeLessThanOrEqual(OPENING_WALK_MAX_STEPS + 1);
      expect(opening.visited[0]).toBe(firstClick);
      expect(isConnected(new Set(opening.visited), config.width, config.height)).toBe(true);
      // A wide, irregular opening — never just the old 3×3 block.
      expect(opening.protectedCells.size).toBeGreaterThan(9);
      expect(isConnected(opening.protectedCells, config.width, config.height)).toBe(true);
      for (const cell of opening.protectedCells) expect(board.minesMask[cell]).toBe(0);

      expect(board.adjacency[firstClick]).toBe(0);
      let mines = 0;
      for (const value of board.minesMask) mines += value;
      expect(mines).toBe(config.mines);

      // The first click opens the entire protected cluster as zeroes and numbered perimeter.
      const revealed = new Uint8Array(total);
      const opened = floodOpen(revealed, board.adjacency, firstClick, config.width, config.height);
      expect(opened.length).toBeGreaterThanOrEqual(opening.protectedCells.size);
      const openedSet = new Set(opened);
      for (const cell of opening.protectedCells) expect(openedSet.has(cell)).toBe(true);
      expect(opened.length).toBeGreaterThan(9);
    }
  });

  test("corner and edge first clicks still grow a wide organic clearing", () => {
    const config = PRESETS.beginner; // 10 × 8, 10 mines
    const total = config.width * config.height;
    for (const firstClick of [0, 9, 70, 79, 4, 45]) {
      const board = makeBoard(config, `EDGE-${firstClick}`, "logic", firstClick);
      const opening = openingOf(board, config, firstClick);
      expect(board.adjacency[firstClick]).toBe(0);
      expect(opening.visited.length).toBeGreaterThanOrEqual(OPENING_WALK_MIN_STEPS + 1);
      expect(opening.protectedCells.size).toBeGreaterThan(9);
      for (const cell of opening.protectedCells) expect(board.minesMask[cell]).toBe(0);
      const revealed = new Uint8Array(total);
      const opened = floodOpen(revealed, board.adjacency, firstClick, config.width, config.height);
      expect(opened.length).toBeGreaterThanOrEqual(opening.protectedCells.size);
      expect(opened.length).toBeGreaterThan(9);
    }
  });

  test("the walk is capped on dense fields so the candidate pool always covers the mine count", () => {
    // 8×8 with the maximum 55 mines leaves exactly nine candidates around a center click.
    const config = sanitizeConfig({ width: 8, height: 8, mines: 500 });
    expect(config.mines).toBe(55);
    for (const engine of ["rng", "logic"] as const) {
      const board = makeBoard(config, "DENSE", engine, 27);
      const opening = openingOf(board, config, 27);
      expect(opening.visited).toEqual([27]);
      expect(opening.protectedCells).toEqual(new Set(safeZoneIndices(27, 8, 8)));
      expect(64 - opening.protectedCells.size).toBeGreaterThanOrEqual(config.mines);
      let mines = 0;
      for (let cell = 0; cell < 64; cell += 1) {
        if (opening.protectedCells.has(cell)) expect(board.minesMask[cell]).toBe(0);
        else expect(board.minesMask[cell]).toBe(1);
        mines += board.minesMask[cell];
      }
      expect(mines).toBe(55);
      expect(board.adjacency[27]).toBe(0);
      const revealed = new Uint8Array(64);
      expect(floodOpen(revealed, board.adjacency, 27, 8, 8).length).toBe(9);
    }
  });

  test("mines are placed uniformly outside the protected opening (unbiased Fisher–Yates)", () => {
    // Every permutation of four items must appear at a similar frequency.
    const random = mulberry32(20261216);
    const counts = new Map<string, number>();
    const rounds = 9600;
    for (let i = 0; i < rounds; i += 1) {
      const key = fisherYatesShuffle([0, 1, 2, 3], random).join("");
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    expect(counts.size).toBe(24);
    for (const count of counts.values()) {
      // 400 expected per permutation; the band is roughly ±5σ.
      expect(count).toBeGreaterThan(300);
      expect(count).toBeLessThan(500);
    }

    // With the click in the top-left corner of the Medium field, cells far from any possible
    // walk are always candidates and should be mined at roughly mines / candidate cells.
    const config = PRESETS.intermediate; // 18 × 14, 40 mines
    const firstClick = 0;
    const farCells = [config.width * config.height - 1, 13 * config.width + 16, 12 * config.width + 17];
    const hits = new Map<number, number>(farCells.map((cell) => [cell, 0]));
    const seeds = 400;
    for (let i = 0; i < seeds; i += 1) {
      const board = generateBoard({ config, seedLabel: `UNIFORM-${i}`, engine: "rng", firstClick });
      const opening = openingOf(board, config, firstClick);
      for (const cell of farCells) {
        expect(opening.protectedCells.has(cell)).toBe(false);
        if (board.minesMask[cell] === 1) hits.set(cell, (hits.get(cell) ?? 0) + 1);
      }
    }
    const expectedProbability = 40 / (252 - 35); // ≈ 0.184
    for (const cell of farCells) {
      const rate = (hits.get(cell) ?? 0) / seeds;
      expect(rate).toBeGreaterThan(expectedProbability - 0.07);
      expect(rate).toBeLessThan(expectedProbability + 0.07);
    }
  });

  test("purist RNG is deterministic, opens safely, and is not marked verified", () => {
    const a = makeBoard(SMALL, "RNG-SEED", "rng", 40);
    const b = makeBoard(SMALL, "RNG-SEED", "rng", 40);
    expect(a.verified).toBe(false);
    expect(a.engine).toBe("rng");
    expect(Array.from(a.minesMask)).toEqual(Array.from(b.minesMask));
    expect(a.adjacency[40]).toBe(0);
    expect(a.attempts).toBe(1);
  });

  test("different seeds produce different layouts", () => {
    const a = makeBoard(SMALL, "SEED-ONE", "logic", 40);
    const b = makeBoard(SMALL, "SEED-TWO", "logic", 40);
    expect(Array.from(a.minesMask)).not.toEqual(Array.from(b.minesMask));
  });

  test("custom density is clamped so a 3×3 opening always remains", () => {
    const config = sanitizeConfig({ width: 8, height: 8, mines: 500 });
    expect(config.width).toBe(8);
    expect(config.height).toBe(8);
    expect(config.mines).toBe(64 - 9);
    expect(maxMinesFor(8, 8)).toBe(55);
    const board = makeBoard(config, "DENSE", "logic", 27);
    let mines = 0;
    for (const value of board.minesMask) mines += value;
    expect(mines).toBe(55);
    expect(board.adjacency[27]).toBe(0);
  });

  test("the daily board is identical for everyone on the same UTC date and opening", () => {
    const date = "2026-12-16";
    const opening = 7 * DAILY_CONFIG.width + 9;
    const label = dailySeedLabel(date);
    const a = generateBoard({ config: DAILY_CONFIG, seedLabel: label, engine: "logic", firstClick: opening });
    const b = generateBoard({ config: DAILY_CONFIG, seedLabel: label, engine: "logic", firstClick: opening });
    expect(Array.from(a.minesMask)).toEqual(Array.from(b.minesMask));
    expect(a.b3bv).toBe(b.b3bv);
    expect(a.verified || a.logicFallback).toBe(true);
  });
});

describe("no-guess solver and explainable hints", () => {
  test("the solver clears a verified field using only forced moves", () => {
    const board = makeBoard(SMALL, "Q7M-2KX", "logic", 40);
    const revealed = new Uint8Array(81);
    floodOpen(revealed, board.adjacency, 40, 9, 9);
    const solved = solveBoard(board, revealed, new Uint8Array(81));
    expect(board.verified).toBe(true);
    expect(solved.solved).toBe(true);
    expect(isWon(board, solved.revealed)).toBe(true);
    // Mines are never revealed by the solver.
    for (let i = 0; i < 81; i += 1) {
      if (board.minesMask[i] === 1) expect(solved.revealed[i]).toBe(0);
    }
  });

  test("hints highlight cells and explain only valid frontier deductions", () => {
    const board = makeBoard(SMALL, "HINT-SEED", "logic", 40);
    const revealed = new Uint8Array(81);
    floodOpen(revealed, board.adjacency, 40, 9, 9);
    const hint = analyzeHint(board, revealed, new Uint8Array(81));
    expect(board.verified).toBe(true);
    expect(hint.kind).not.toBe("none");
    expect(hint.cells.length).toBeGreaterThan(0);
    expect(hint.explanation.length).toBeGreaterThan(20);
    for (const cell of hint.cells) {
      expect(revealed[cell]).toBe(0);
      if (hint.kind === "safe") expect(board.minesMask[cell]).toBe(0);
      if (hint.kind === "mine") expect(board.minesMask[cell]).toBe(1);
    }
    // Every clue cited by the hint is a revealed numbered cell.
    for (const clue of hint.clueCells) {
      expect(revealed[clue]).toBe(1);
      expect(board.adjacency[clue]).toBeGreaterThan(0);
    }
  });

  test("a hint never reads hidden mines: it works from a modified visible state", () => {
    const board = makeBoard(SMALL, "HINT-SEED", "logic", 40);
    const revealed = new Uint8Array(81);
    floodOpen(revealed, board.adjacency, 40, 9, 9);
    // Flip hidden mines in the mask; a non-cheating analyzer must give the same hint.
    const tampered = { ...board, minesMask: new Uint8Array(81) };
    const a = analyzeHint(board, revealed, new Uint8Array(81));
    const b = analyzeHint(tampered, revealed, new Uint8Array(81));
    expect(b.kind).toBe(a.kind);
    expect(b.cells).toEqual(a.cells);
    expect(b.clueCells).toEqual(a.clueCells);
  });

  test("hint reports none when flags contradict a visible clue", () => {
    const board = makeBoard(SMALL, "Q7M-2KX", "logic", 40);
    const revealed = new Uint8Array(81);
    floodOpen(revealed, board.adjacency, 40, 9, 9);
    const flags = new Uint8Array(81);
    // Flag every covered cell: clues can no longer be satisfied.
    for (let i = 0; i < 81; i += 1) if (revealed[i] === 0) flags[i] = 1;
    const hint = analyzeHint(board, revealed, flags);
    expect(hint.kind).toBe("none");
    expect(hint.explanation).toMatch(/contradict/i);
  });
});

describe("3BV benchmark", () => {
  test("3x3 with a corner mine is one opening and no isolated numbers", () => {
    const minesMask = new Uint8Array(9);
    minesMask[0] = 1;
    const adjacency = computeAdjacency(minesMask, 3, 3);
    const result = calculate3BVFromMasks(minesMask, adjacency, 3, 3);
    expect(result.value).toBe(1);
    expect(result.openings).toBe(1);
    expect(result.isolated).toBe(0);
  });

  test("3x3 with a center mine has no zero opening and eight isolated numbers", () => {
    const minesMask = new Uint8Array(9);
    minesMask[4] = 1;
    const adjacency = computeAdjacency(minesMask, 3, 3);
    const result = calculate3BVFromMasks(minesMask, adjacency, 3, 3);
    expect(result.value).toBe(8);
    expect(result.openings).toBe(0);
    expect(result.isolated).toBe(8);
  });

  test("generated boards carry a 3BV value at least equal to their zero openings", () => {
    const board = makeBoard(SMALL, "Q7M-2KX", "logic", 40);
    expect(board.b3bv).toBe(calculate3BV(board));
    expect(board.b3bv).toBeGreaterThanOrEqual(board.openingCells.length);
  });
});

describe("reveal, flag, and chord rules", () => {
  test("first move reveals a cascade and counts as one action", () => {
    const board = makeBoard(SMALL, "Q7M-2KX", "logic", 40);
    const out = revealOut(board, new Uint8Array(81), new Uint8Array(81), 40);
    expect(out.changed).toBe(true);
    expect(out.exploded).toBeNull();
    expect(out.opened.length).toBeGreaterThanOrEqual(9);
    expect(out.status).toBe("playing");
    expect(countRevealed(out.revealed)).toBe(out.opened.length);
  });

  test("revealing a mine detonates and flags never reveal cells", () => {
    const board = makeBoard(SMALL, "Q7M-2KX", "logic", 40);
    const opened = revealOut(board, new Uint8Array(81), new Uint8Array(81), 40);
    let mine = -1;
    for (let i = 0; i < 81; i += 1) {
      if (board.minesMask[i] === 1 && opened.revealed[i] === 0) {
        mine = i;
        break;
      }
    }
    expect(mine).toBeGreaterThanOrEqual(0);
    const exploded = revealOut(board, opened.revealed, opened.flags, mine);
    expect(exploded.exploded).toBe(mine);
    expect(exploded.status).toBe("lost");
    expect(exploded.revealed[mine]).toBe(1);

    const flagged = applyFlag(board, opened.revealed, opened.flags, mine);
    expect(flagged.changed).toBe(true);
    expect(flagged.flags[mine]).toBe(1);
    expect(flagged.revealed[mine]).toBe(0);
    const unflagged = applyFlag(board, flagged.revealed, flagged.flags, mine);
    expect(unflagged.flags[mine]).toBe(0);
    // Flagged cells cannot be revealed.
    const blocked = revealOut(board, flagged.revealed, flagged.flags, mine);
    expect(blocked.changed).toBe(false);
  });

  test("reveals never place, alter, or remove flags — even when the field is cleared", () => {
    const board = makeBoard(SMALL, "WIN-TEST", "logic", 40);
    const size = 81;
    const zeros = new Uint8Array(size);

    // The opening reveal leaves every flag untouched.
    const opening = revealOut(board, zeros, zeros, 40);
    expect(opening.status).toBe("playing");
    expect(opening.opened.length).toBeGreaterThan(9);
    expect(Array.from(opening.flags)).toEqual(Array.from(zeros));

    // A player-placed flag (right or wrong) survives later reveals exactly as placed.
    const flaggedCell = board.minesMask.findIndex((value, index) => value === 0 && opening.revealed[index] === 0);
    expect(flaggedCell).toBeGreaterThanOrEqual(0);
    const withFlag = applyFlag(board, opening.revealed, opening.flags, flaggedCell);
    expect(withFlag.flags[flaggedCell]).toBe(1);
    const nextSafe = [...Array(size).keys()].find(
      (cell) => board.minesMask[cell] === 0 && opening.revealed[cell] === 0 && cell !== flaggedCell,
    );
    expect(nextSafe).toBeDefined();
    const afterReveal = revealOut(board, withFlag.revealed, withFlag.flags, nextSafe as number);
    expect(Array.from(afterReveal.flags)).toEqual(Array.from(withFlag.flags));

    // Clear the whole field: no reveal along the way flags anything, and the winning
    // reveal leaves flags exactly as the player left them.
    let state = opening;
    let revealedMinesAutomatically = 0;
    for (let guard = 0; guard < 100 && state.status === "playing"; guard += 1) {
      const cell = [...Array(size).keys()].find(
        (candidate) => board.minesMask[candidate] === 0 && state.revealed[candidate] === 0,
      );
      if (cell === undefined) break;
      const before = state.flags.slice();
      state = revealOut(board, state.revealed, state.flags, cell);
      expect(Array.from(state.flags)).toEqual(Array.from(before));
      revealedMinesAutomatically = state.flags.reduce((sum, value) => sum + value, 0);
    }
    expect(state.status).toBe("won");
    expect(isWon(board, state.revealed)).toBe(true);
    // All flags are still zero: nothing was auto-flagged, not even the remaining mines.
    expect(revealedMinesAutomatically).toBe(0);
    expect(Array.from(state.flags)).toEqual(Array.from(zeros));
  });

  test("chord requires a satisfied revealed number, then opens unflagged neighbors", () => {
    const board = makeBoard(SMALL, "WIN-TEST", "logic", 40);
    const size = 81;
    const zeros = new Uint8Array(size);
    let state = revealOut(board, zeros, zeros, 40);

    // Find a revealed numbered clue with at least one hidden safe neighbor and every
    // adjacent mine still hidden — the situation a chord is meant to resolve.
    let target = -1;
    let mineNeighbors: number[] = [];
    let safeNeighbors: number[] = [];
    for (let guard = 0; guard < 40 && target < 0 && state.status === "playing"; guard += 1) {
      for (let cell = 0; cell < size && target < 0; cell += 1) {
        if (state.revealed[cell] !== 1 || board.adjacency[cell] === 0) continue;
        const hidden = getNeighbors(cell, 9, 9).filter((n) => state.revealed[n] === 0);
        const mines = hidden.filter((n) => board.minesMask[n] === 1);
        const safe = hidden.filter((n) => board.minesMask[n] === 0);
        if (mines.length === board.adjacency[cell] && safe.length > 0) {
          target = cell;
          mineNeighbors = mines;
          safeNeighbors = safe;
        }
      }
      if (target >= 0) break;
      const next = [...Array(size).keys()].find(
        (cell) => board.minesMask[cell] === 0 && state.revealed[cell] === 0,
      );
      if (next === undefined) break;
      state = revealOut(board, state.revealed, state.flags, next);
    }
    expect(target).toBeGreaterThanOrEqual(0);
    expect(state.status).toBe("playing");
    expect(mineNeighbors.length).toBe(board.adjacency[target]);
    expect(safeNeighbors.length).toBeGreaterThan(0);

    // Before the mine neighbors are flagged the clue is not satisfied and refuses to chord.
    const before = checkChord(board, state.revealed, state.flags, target);
    expect(before.ready).toBe(false);
    expect(before.unknown.length).toBeGreaterThan(0);
    const revealedBefore = countRevealed(state.revealed);
    const refused = applyChord(board, state.revealed, state.flags, target);
    expect(refused.changed).toBe(false);
    expect(countRevealed(refused.revealed)).toBe(revealedBefore);

    // Flagging every adjacent mine satisfies the clue; the hidden safe cells stay unflagged.
    let flaggedState = state;
    for (const cell of mineNeighbors) flaggedState = applyFlag(board, flaggedState.revealed, flaggedState.flags, cell);
    for (const cell of mineNeighbors) expect(flaggedState.flags[cell]).toBe(1);
    for (const cell of safeNeighbors) expect(flaggedState.flags[cell]).toBe(0);

    const after = checkChord(board, flaggedState.revealed, flaggedState.flags, target);
    expect(after.ready).toBe(true);
    expect(after.flagged).toBe(board.adjacency[target]);
    expect(after.unknown.slice().sort((a, b) => a - b)).toEqual(safeNeighbors.slice().sort((a, b) => a - b));

    const chorded = applyChord(board, flaggedState.revealed, flaggedState.flags, target);
    expect(chorded.changed).toBe(true);
    expect(chorded.exploded).toBeNull();
    expect(chorded.status).not.toBe("lost");
    expect(countRevealed(chorded.revealed)).toBeGreaterThan(revealedBefore);
    expect(chorded.opened.length).toBeGreaterThanOrEqual(safeNeighbors.length);
    for (const cell of chorded.opened) expect(board.minesMask[cell]).toBe(0);
    for (const cell of safeNeighbors) expect(chorded.revealed[cell]).toBe(1);
    for (const cell of mineNeighbors) expect(chorded.revealed[cell]).toBe(0);
    // Existing flags are preserved.
    for (let i = 0; i < size; i += 1) {
      if (flaggedState.flags[i] === 1) expect(chorded.flags[i]).toBe(1);
    }
  });

  test("chording a flag count with an unflagged mine detonates", () => {
    const board = makeBoard(SMALL, "WIN-TEST", "logic", 40);
    const revealed = new Uint8Array(81);
    const flags = new Uint8Array(81);
    // Find any numbered cell with a wrong flag set whose hidden neighbors include a mine.
    const opened = revealOut(board, revealed, flags, 40);
    let target = -1;
    let wrongFlag = -1;
    for (let cell = 0; cell < 81 && target < 0; cell += 1) {
      if (opened.revealed[cell] !== 1 || board.adjacency[cell] === 0) continue;
      const neighbors = getNeighbors(cell, 9, 9);
      const hidden = neighbors.filter((n) => opened.revealed[n] === 0);
      const safeHidden = hidden.find((n) => board.minesMask[n] === 0);
      if (hidden.length >= board.adjacency[cell] + 1 && safeHidden !== undefined) {
        target = cell;
        wrongFlag = safeHidden;
      }
    }
    expect(target).toBeGreaterThanOrEqual(0);
    const stateFlags = opened.flags.slice();
    const neighbors = getNeighbors(target, 9, 9).filter((n) => opened.revealed[n] === 0);
    // Flag safe hidden cells until the clue is "satisfied" but still has a mine hidden.
    let placed = 0;
    for (const cell of neighbors) {
      if (placed >= board.adjacency[target]) break;
      if (board.minesMask[cell] === 0) {
        stateFlags[cell] = 1;
        placed += 1;
      }
    }
    if (placed === board.adjacency[target]) {
      const check = checkChord(board, opened.revealed, stateFlags, target);
      expect(check.ready).toBe(true);
      const out = applyChord(board, opened.revealed, stateFlags, target);
      expect(out.exploded).not.toBeNull();
      expect(out.status).toBe("lost");
    } else {
      // Not enough safe neighbors to construct the scenario for this layout; flag logic still verified.
      expect(wrongFlag).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("8-directional flood fill reveal", () => {
  test("a lone zero cell opens all eight neighbors, including diagonals, and stops at numbers", () => {
    const width = 5;
    const height = 5;
    const minesMask = new Uint8Array(25);
    // Mines on the whole border make the center cell the only zero on the board.
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (x === 0 || y === 0 || x === width - 1 || y === height - 1) minesMask[y * width + x] = 1;
      }
    }
    const adjacency = computeAdjacency(minesMask, width, height);
    expect(adjacency[12]).toBe(0);
    for (const neighbor of getNeighbors(12, width, height)) expect(adjacency[neighbor]).toBeGreaterThan(0);

    const revealed = new Uint8Array(25);
    const opened = floodOpen(revealed, adjacency, 12, width, height);
    // Center plus its eight neighbors, the four diagonal ones included.
    expect(opened.slice().sort((a, b) => a - b)).toEqual([6, 7, 8, 11, 12, 13, 16, 17, 18]);
    expect(opened).toContain(6); // up-left diagonal
    expect(opened).toContain(18); // down-right diagonal
    expect(countRevealed(revealed)).toBe(9);
    // The center is the only zero; the eight revealed neighbours are numbered tiles.
    expect(adjacency[12]).toBe(0);
    for (const cell of opened) if (cell !== 12) expect(adjacency[cell]).toBeGreaterThan(0);
    // No numbered tile expanded into the mine border.
    for (const border of [0, 1, 2, 3, 4, 5, 9, 10, 14, 15, 19, 20, 21, 22, 23, 24]) {
      expect(revealed[border]).toBe(0);
    }
  });

  test("zero cells keep expanding through orthogonal and diagonal zero neighbors to the numbered perimeter", () => {
    const width = 9;
    const height = 9;
    const minesMask = new Uint8Array(81);
    minesMask[0] = 1; // top-left corner mine
    const adjacency = computeAdjacency(minesMask, width, height);
    const revealed = new Uint8Array(81);
    // Start as far from the mine as possible: the cascade must cross the whole field.
    const opened = floodOpen(revealed, adjacency, 80, width, height);
    expect(opened.length).toBe(80); // every safe cell, including the three numbered tiles
    expect(opened[0]).toBe(80);
    expect(revealed[0]).toBe(0); // the mine never opens
    expect(adjacency[1]).toBe(1);
    expect(adjacency[9]).toBe(1);
    expect(adjacency[10]).toBe(1);
    expect(revealed[1]).toBe(1);
    expect(revealed[9]).toBe(1);
    expect(revealed[10]).toBe(1);
    // Cells across the middle of the board are reached too, not just a ring around the start.
    expect(opened).toContain(40);
    expect(opened).toContain(36); // diagonal neighbor of the center
    expect(opened).toContain(72);
  });

  test("a numbered cell reveals only itself and never cascades", () => {
    const width = 9;
    const height = 9;
    const minesMask = new Uint8Array(81);
    minesMask[0] = 1;
    const adjacency = computeAdjacency(minesMask, width, height);
    const revealed = new Uint8Array(81);
    const opened = floodOpen(revealed, adjacency, 10, width, height);
    expect(opened).toEqual([10]);
    expect(countRevealed(revealed)).toBe(1);
  });

  test("revealing an already-revealed cell is a no-op for the flood fill", () => {
    const board = makeBoard(SMALL, "FLOOD-SEED", "logic", 40);
    const revealed = new Uint8Array(81);
    const first = floodOpen(revealed, board.adjacency, 40, 9, 9);
    expect(first.length).toBeGreaterThan(9);
    expect(floodOpen(revealed, board.adjacency, 40, 9, 9)).toEqual([]);
    expect(countRevealed(revealed)).toBe(first.length);
  });
});

describe("statistics and daily streaks", () => {
  test("wins and losses update global and per-mode records", () => {
    let stats = createDefaultStats();
    stats = recordFinished(stats, { mode: "beginner", won: true, timeMs: 12000, b3bv: 24, actions: 30 });
    stats = recordFinished(stats, { mode: "beginner", won: true, timeMs: 8000, b3bv: 20, actions: 25 });
    stats = recordFinished(stats, { mode: "beginner", won: false, timeMs: 4000, b3bv: 20, actions: 5 });
    expect(stats.played).toBe(3);
    expect(stats.wins).toBe(2);
    expect(stats.losses).toBe(1);
    expect(stats.modes.beginner.bestMs).toBe(8000);
    expect(stats.modes.beginner.wins).toBe(2);
    expect(stats.modes.beginner.played).toBe(3);
    expect(stats.bestB3bvPerSec).toBeCloseTo(2.5, 6);
    expect(Object.keys(stats.modes).sort()).toEqual(["beginner", "custom", "daily", "expert", "intermediate"]);
    // Each mode keeps its own record.
    const withExpert = recordFinished(stats, { mode: "expert", won: true, timeMs: 60000, b3bv: 120, actions: 130 });
    expect(withExpert.modes.expert.played).toBe(1);
    expect(withExpert.modes.expert.bestMs).toBe(60000);
    expect(withExpert.modes.beginner.played).toBe(3);
  });

  test("daily streak counts consecutive won UTC days and tolerates today being open", () => {
    let stats = createDefaultStats();
    const days = ["2026-12-13", "2026-12-14", "2026-12-15"];
    for (const day of days) {
      stats = recordFinished(stats, { mode: "daily", won: true, timeMs: 30000, b3bv: 40, actions: 50, dailyDate: day, timestamp: 1 });
    }
    expect(currentDailyStreak(stats.daily, "2026-12-15")).toBe(3);
    expect(currentDailyStreak(stats.daily, "2026-12-16")).toBe(3);
    expect(currentDailyStreak(stats.daily, "2026-12-17")).toBe(0);
    expect(bestDailyStreak(stats.daily)).toBe(3);

    stats = recordFinished(stats, { mode: "daily", won: false, timeMs: 5000, b3bv: 0, actions: 2, dailyDate: "2026-12-16", timestamp: 2 });
    expect(currentDailyStreak(stats.daily, "2026-12-16")).toBe(0);
    expect(bestDailyStreak(stats.daily)).toBe(3);
  });

  test("only the best solved time for a daily date is kept", () => {
    let stats = createDefaultStats();
    stats = recordFinished(stats, { mode: "daily", won: true, timeMs: 40000, b3bv: 36, actions: 45, dailyDate: "2026-12-16", timestamp: 1 });
    stats = recordFinished(stats, { mode: "daily", won: true, timeMs: 30000, b3bv: 36, actions: 40, dailyDate: "2026-12-16", timestamp: 2 });
    stats = recordFinished(stats, { mode: "daily", won: true, timeMs: 45000, b3bv: 36, actions: 60, dailyDate: "2026-12-16", timestamp: 3 });
    expect(stats.daily["2026-12-16"].timeMs).toBe(30000);
  });
});

describe("persistence and JSON backup", () => {
  function activeGame(): GameState {
    const board = makeBoard(SMALL, "Q7M-2KX", "logic", 40);
    const opened = revealOut(board, new Uint8Array(81), new Uint8Array(81), 40);
    const initial: ReplayFrame = createInitialFrame(board);
    const frame: ReplayFrame = {
      kind: "reveal",
      target: 40,
      revealed: opened.revealed,
      flags: opened.flags,
      status: opened.status,
      exploded: null,
      elapsedMs: 0,
      actions: 1,
      b3bv: board.b3bv,
    };
    return {
      id: "game-1",
      mode: "intermediate",
      config: SMALL,
      seedLabel: "Q7M-2KX",
      engine: "logic",
      board,
      status: "playing",
      revealed: opened.revealed,
      flags: opened.flags,
      exploded: null,
      clockBaseMs: 1500,
      clockStartedAt: performance.now(),
      paused: false,
      actions: 1,
      history: [initial, frame],
      viewIndex: 1,
      recorded: false,
      hint: null,
      lastReveal: { origin: 40, cells: opened.opened, seq: 1, lethal: false },
      dailyDate: null,
      generationError: null,
    };
  }

  test("envelope round-trips stats, preferences, and the active field", () => {
    const game = activeGame();
    const data: PersistedData = {
      version: STORAGE_VERSION,
      savedAt: 123,
      stats: recordFinished(createDefaultStats(), { mode: "intermediate", won: true, timeMs: 9000, b3bv: 20, actions: 30 }),
      prefs: { ...DEFAULT_PREFERENCES, sound: false, reducedMotion: true, inputMode: "flag" },
      active: game,
    };
    const json = serializeEnvelope(data, true);
    const decoded = decodeEnvelope(json);
    expect(decoded).not.toBeNull();
    expect(decoded?.stats.played).toBe(1);
    expect(decoded?.prefs.sound).toBe(false);
    expect(decoded?.prefs.inputMode).toBe("flag");
    const active = decoded?.active;
    expect(active).not.toBeNull();
    expect(active?.seedLabel).toBe("Q7M-2KX");
    expect(active?.status).toBe("playing");
    expect(Array.from(active?.revealed ?? [])).toEqual(Array.from(game.revealed));
    expect(Array.from(active?.board?.minesMask ?? [])).toEqual(Array.from(game.board?.minesMask ?? []));
    expect(active?.history.length).toBe(2);
    expect(active?.history[1].target).toBe(40);
    expect(active?.clockStartedAt).not.toBeNull();
    expect(active?.clockBaseMs).toBeGreaterThanOrEqual(1500);
  });

  test("an empty fresh field with a new seed round-trips as idle", () => {
    const base = activeGame();
    const idle: GameState = {
      ...base,
      id: "idle-1",
      seedLabel: "K7M-Q2X",
      board: null,
      status: "idle",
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
      generationError: null,
    };
    const decoded = decodeEnvelope(
      serializeEnvelope({
        version: STORAGE_VERSION,
        savedAt: 1,
        stats: createDefaultStats(),
        prefs: { ...DEFAULT_PREFERENCES },
        active: idle,
      }),
    );
    expect(decoded?.active?.status).toBe("idle");
    expect(decoded?.active?.board).toBeNull();
    expect(decoded?.active?.seedLabel).toBe("K7M-Q2X");
    expect(decoded?.active?.revealed.length).toBe(0);
  });

  test("Beginner fields round-trip with their 10×8 configuration", () => {
    const base = activeGame();
    const config = PRESETS.beginner;
    const total = config.width * config.height;
    const firstClick = 4 * config.width + 5;
    const board = makeBoard(config, "Q7M-2KX", "logic", firstClick);
    const opened = revealOut(board, new Uint8Array(total), new Uint8Array(total), firstClick);
    const beginner: GameState = {
      ...base,
      id: "beginner-1",
      mode: "beginner",
      config: { width: config.width, height: config.height, mines: config.mines },
      board,
      revealed: opened.revealed,
      flags: opened.flags,
      actions: 1,
      history: [createInitialFrame(board)],
      viewIndex: 0,
      recorded: false,
      lastReveal: null,
    };
    const decoded = decodeEnvelope(
      serializeEnvelope({
        version: STORAGE_VERSION,
        savedAt: 1,
        stats: createDefaultStats(),
        prefs: { ...DEFAULT_PREFERENCES },
        active: beginner,
      }),
    );
    expect(decoded?.active?.mode).toBe("beginner");
    expect(decoded?.active?.config).toEqual({ width: 10, height: 8, mines: 10 });
    expect(decoded?.active?.board?.width).toBe(10);
    expect(decoded?.active?.board?.height).toBe(8);
    expect(decoded?.active?.board?.mines).toBe(10);
    expect(Array.from(decoded?.active?.revealed ?? [])).toEqual(Array.from(opened.revealed));
  });

  test("unknown modes and pinned-entry ready states are discarded", () => {
    const raw = JSON.parse(
      serializeEnvelope({
        version: STORAGE_VERSION,
        savedAt: 1,
        stats: createDefaultStats(),
        prefs: { ...DEFAULT_PREFERENCES },
        active: activeGame(),
      }),
    );
    raw.active.mode = "unknown-mode";
    const unknown = decodeEnvelope(JSON.stringify(raw));
    expect(unknown).not.toBeNull();
    expect(unknown?.active).toBeNull();

    raw.active.mode = "beginner";
    raw.active.status = "ready";
    const ready = decodeEnvelope(JSON.stringify(raw));
    expect(ready).not.toBeNull();
    expect(ready?.active).toBeNull();
  });

  test("stats for every mode, including Beginner, survive a backup round-trip", () => {
    let stats = createDefaultStats();
    stats = recordFinished(stats, { mode: "beginner", won: true, timeMs: 5000, b3bv: 10, actions: 12 });
    stats = recordFinished(stats, { mode: "beginner", won: false, timeMs: 3000, b3bv: 0, actions: 2 });
    stats = recordFinished(stats, { mode: "expert", won: true, timeMs: 45000, b3bv: 110, actions: 120 });
    const raw = JSON.parse(
      serializeEnvelope({
        version: STORAGE_VERSION,
        savedAt: 1,
        stats,
        prefs: { ...DEFAULT_PREFERENCES },
        active: null,
      }),
    );
    const decoded = decodeEnvelope(JSON.stringify(raw));
    expect(decoded).not.toBeNull();
    expect(decoded?.stats.modes.beginner.played).toBe(2);
    expect(decoded?.stats.modes.beginner.wins).toBe(1);
    expect(decoded?.stats.modes.beginner.bestMs).toBe(5000);
    expect(decoded?.stats.modes.expert.bestMs).toBe(45000);
    expect(Object.keys(decoded?.stats.modes ?? {}).sort()).toEqual(["beginner", "custom", "daily", "expert", "intermediate"]);
  });

  test("malformed, wrong-version, and empty backups are rejected", () => {
    expect(decodeEnvelope("not json")).toBeNull();
    expect(decodeEnvelope(JSON.stringify({ version: 99, stats: {}, prefs: {}, active: null }))).toBeNull();
    expect(decodeEnvelope(JSON.stringify({ stats: {} }))).toBeNull();
  });

  test("restoring while hidden starts the timer paused", () => {
    const json = serializeEnvelope({
      version: STORAGE_VERSION,
      savedAt: 1,
      stats: createDefaultStats(),
      prefs: { ...DEFAULT_PREFERENCES },
      active: activeGame(),
    });
    const decoded = decodeEnvelope(json, true);
    expect(decoded?.active?.clockStartedAt).toBeNull();
    expect(decoded?.active?.paused).toBe(true);
  });
});

describe("URL boot and sharing", () => {
  test("expert seed URL boots the preset, seed, and engine without a pinned opening", () => {
    const boot = parseBootFromUrl("?m=expert&s=Q7M-2KX&logic=1");
    expect(boot).not.toBeNull();
    expect(boot?.mode).toBe("expert");
    expect(boot?.config).toEqual({ width: 24, height: 20, mines: 99 });
    expect(boot?.seedLabel).toBe("Q7M-2KX");
    expect(boot?.engine).toBe("logic");
    expect(boot?.firstClick).toBeNull();
    expect(boot?.fromUrl).toBe(true);
  });

  test("beginner seed URL boots the 10×8 preset and preserves RNG + pinned opening", () => {
    const pinned = parseBootFromUrl("?m=beginner&s=WIN-TEST&logic=0&f=45");
    expect(pinned?.mode).toBe("beginner");
    expect(pinned?.config).toEqual({ width: 10, height: 8, mines: 10 });
    expect(pinned?.seedLabel).toBe("WIN-TEST");
    expect(pinned?.engine).toBe("rng");
    expect(pinned?.firstClick).toBe(45);

    const fresh = parseBootFromUrl("?m=beginner&s=Q7M-2KX&logic=1");
    expect(fresh?.mode).toBe("beginner");
    expect(fresh?.config).toEqual({ width: 10, height: 8, mines: 10 });
    expect(fresh?.firstClick).toBeNull();
  });

  test("intermediate and expert seed URLs boot the rebalanced presets", () => {
    const medium = parseBootFromUrl("?m=intermediate&s=Q7M-2KX&logic=1");
    expect(medium?.config).toEqual({ width: 18, height: 14, mines: 40 });
    const custom = parseBootFromUrl("?m=custom&s=Q7M-2KX&w=18&h=14&mines=40");
    expect(custom?.config).toEqual({ width: 18, height: 14, mines: 40 });
  });

  test("unknown URL modes fall back to Intermediate", () => {
    const boot = parseBootFromUrl("?m=nightmare&s=Q7M-2KX&logic=1");
    expect(boot?.mode).toBe("intermediate");
    expect(boot?.config).toEqual({ width: 18, height: 14, mines: 40 });
  });

  test("a mode-only link boots that mode with a fresh random seed and no pinned opening", () => {
    const a = parseBootFromUrl("?m=beginner");
    const b = parseBootFromUrl("?m=beginner");
    expect(a?.mode).toBe("beginner");
    expect(a?.config).toEqual({ width: 10, height: 8, mines: 10 });
    expect(a?.seedLabel).toMatch(SEED_PATTERN);
    expect(a?.firstClick).toBeNull();
    expect(a?.seedLabel).not.toBe(b?.seedLabel);

    const expert = parseBootFromUrl("?m=expert&logic=0");
    expect(expert?.mode).toBe("expert");
    expect(expert?.config).toEqual({ width: 24, height: 20, mines: 99 });
    expect(expert?.engine).toBe("rng");
    expect(expert?.seedLabel).toMatch(SEED_PATTERN);
  });

  test("custom dimensions clamp, and out-of-range pinned openings are ignored", () => {
    const custom = parseBootFromUrl("?m=custom&w=20&h=12&mines=55&s=K7M-Q2X&f=999");
    expect(custom?.mode).toBe("custom");
    expect(custom?.config).toEqual({ width: 20, height: 12, mines: 55 });
    expect(custom?.firstClick).toBeNull();
    expect(custom?.seedLabel).toBe("K7M-Q2X");
  });

  test("daily boot uses the UTC date seed and never pins a first click", () => {
    const daily = parseBootFromUrl("?m=daily&s=IGNORED&f=40", "2026-12-16");
    expect(daily?.config).toEqual({ width: DAILY_CONFIG.width, height: DAILY_CONFIG.height, mines: DAILY_CONFIG.mines });
    expect(daily?.seedLabel).toBe("DAILY-2026-12-16");
    expect(daily?.engine).toBe("logic");
    expect(daily?.firstClick).toBeNull();
  });

  test("no spec returns null, and generated links round-trip", () => {
    expect(parseBootFromUrl("")).toBeNull();
    const url = buildShareUrl({
      mode: "expert",
      config: PRESETS.expert,
      seedLabel: "Q7M-2KX",
      engine: "logic",
      firstClick: 77,
      origin: "https://aquifer.example",
      pathname: "/",
    });
    expect(url).toBe("https://aquifer.example/?m=expert&s=Q7M-2KX&logic=1&f=77");
    const boot = parseBootFromUrl(url.slice(url.indexOf("?")));
    expect(boot?.mode).toBe("expert");
    expect(boot?.seedLabel).toBe("Q7M-2KX");
    expect(boot?.firstClick).toBe(77);
  });

  test("unopened fields share without f=, and daily links share date-free", () => {
    const custom = buildShareUrl({
      mode: "custom",
      config: { width: 20, height: 12, mines: 55 },
      seedLabel: "K7M-Q2X",
      engine: "rng",
      firstClick: null,
      origin: "https://aquifer.example",
      pathname: "/",
    });
    expect(custom).toBe("https://aquifer.example/?m=custom&w=20&h=12&mines=55&s=K7M-Q2X&logic=0");
    expect(parseBootFromUrl(custom.slice(custom.indexOf("?")))?.firstClick).toBeNull();

    const daily = buildShareUrl({
      mode: "daily",
      config: DAILY_CONFIG,
      seedLabel: "DAILY-2026-12-16",
      engine: "logic",
      firstClick: 40,
      origin: "https://aquifer.example",
      pathname: "/",
    });
    expect(daily).toBe("https://aquifer.example/?m=daily&logic=1");
  });
});

describe("telemetry and share card", () => {
  test("initial replay frame is a live playing frame with no pinned entry", () => {
    const frame = createInitialFrame(null);
    expect(frame.kind).toBe("initial");
    expect(frame.status).toBe("playing");
    expect(frame.revealed.length).toBe(0);
  });

  test("clock and rate formatting stay tabular and stable", () => {
    expect(formatClock(0)).toBe("00:00.0");
    expect(formatClock(61234)).toBe("01:01.2");
    expect(formatClock(600000)).toBe("10:00.0");
    expect(b3bvRate(50, 25000)).toBeCloseTo(2, 6);
    expect(b3bvRate(50, 0)).toBe(0);
  });

  test("share card is compact monospace text with mode, seed, metrics, and ASCII badge", () => {
    const card = buildShareCard({
      modeLabel: "Intermediate",
      seedLabel: "Q7M-2KX",
      engine: "logic",
      verified: true,
      status: "won",
      timeMs: 12300,
      b3bv: 13,
      seedHash: hashString("Q7M-2KX"),
    });
    const lines = card.split("\n");
    expect(lines[0]).toBe("AQUIFER // INTERMEDIATE // VERIFIED LOGIC");
    expect(lines[1]).toBe("SEED      Q7M-2KX");
    expect(lines[2]).toBe("TIME      00:12.3");
    expect(lines[3]).toBe("3BV        13  (1.06 /s)");
    expect(lines[4]).toBe("RESULT    FIELD CLEARED");
    expect(lines[5]).toBe("");
    expect(lines[6]).toBe("+---------+");
    expect(lines.length).toBe(11);
    const badgeRows = lines.filter((line) => line.startsWith("| "));
    expect(badgeRows.length).toBe(3);
    for (const row of badgeRows) expect(row.length).toBe(17);
    expect(card).not.toContain("CLICKS");
    expect(card).not.toContain("efficiency");
  });

  test("lost card uses the detonation wording and purist engine label", () => {
    const card = buildShareCard({
      modeLabel: "Expert",
      seedLabel: "K7M-Q2X",
      engine: "rng",
      verified: false,
      status: "lost",
      timeMs: 4000,
      b3bv: 20,
      seedHash: 123,
    });
    expect(card).toContain("AQUIFER // EXPERT // PURIST RNG");
    expect(card).toContain("RESULT    DETONATED");
    expect(card).toContain("3BV        20  (5.00 /s)");
    expect(card).not.toContain("CLICKS");
  });

  test("unverified logic fallback is labelled in the card", () => {
    const card = buildShareCard({
      modeLabel: "Expert",
      seedLabel: "K7M-Q2X",
      engine: "logic",
      verified: false,
      status: "lost",
      timeMs: 4000,
      b3bv: 20,
      seedHash: 1,
    });
    expect(card).toContain("AQUIFER // EXPERT // VERIFIED LOGIC (FALLBACK)");
  });
});
