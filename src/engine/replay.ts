import type { BoardData, GameStatus, ReplayFrame } from "./types";
import { formatClock, formatRate } from "./formats";

export function b3bvRate(b3bv: number, timeMs: number): number {
  if (timeMs <= 0) return 0;
  return b3bv / (timeMs / 1000);
}

export function createInitialFrame(board: BoardData | null): ReplayFrame {
  const size = board ? board.width * board.height : 0;
  return {
    kind: "initial",
    target: null,
    revealed: new Uint8Array(size),
    flags: new Uint8Array(size),
    status: "playing",
    exploded: null,
    elapsedMs: 0,
    actions: 0,
    b3bv: 0,
  };
}

export interface ShareCardInput {
  modeLabel: string;
  seedLabel: string;
  engine: "logic" | "rng";
  verified: boolean;
  status: GameStatus;
  timeMs: number;
  b3bv: number;
  seedHash: number;
}

function asciiBadge(seedHash: number, status: GameStatus): string[] {
  const rows = 3;
  const cols = 7;
  const lines = ["+---------+"];
  for (let row = 0; row < rows; row += 1) {
    let line = "| ";
    for (let col = 0; col < cols; col += 1) {
      const bit = (seedHash >>> ((row * cols + col + 7) % 31)) & 1;
      const isCore = row === 1 && col === 3;
      let glyph = bit === 1 ? "#" : ".";
      if (status === "lost") glyph = isCore ? "X" : bit === 1 ? "x" : ".";
      if (status === "won") glyph = bit === 1 ? "#" : ".";
      line += `${glyph} `;
    }
    lines.push(`${line}|`);
  }
  lines.push("+---------+");
  return lines;
}

/** A compact, monospace-friendly result card with an ASCII board badge. */
export function buildShareCard(input: ShareCardInput): string {
  const result = input.status === "won" ? "FIELD CLEARED" : "DETONATED";
  const engine = input.engine === "logic" ? "VERIFIED LOGIC" : "PURIST RNG";
  const engineTag =
    input.engine === "logic" && !input.verified ? "VERIFIED LOGIC (FALLBACK)" : engine;
  const rate = formatRate(b3bvRate(input.b3bv, input.timeMs));

  const lines = [
    `AQUIFER // ${input.modeLabel.toUpperCase()} // ${engineTag}`,
    `SEED      ${input.seedLabel}`,
    `TIME      ${formatClock(input.timeMs)}`,
    `3BV       ${String(input.b3bv).padStart(3, " ")}  (${rate} /s)`,
    `RESULT    ${result}`,
    "",
    ...asciiBadge(input.seedHash, input.status),
  ];
  return lines.join("\n");
}
