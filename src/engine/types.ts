export type GameMode = "beginner" | "intermediate" | "expert" | "daily" | "custom";
export type PresetMode = Exclude<GameMode, "daily" | "custom">;
export type EngineKind = "logic" | "rng";
export type InputMode = "reveal" | "flag";
export type GameStatus = "idle" | "generating" | "playing" | "won" | "lost";

export interface BoardConfig {
  width: number;
  height: number;
  mines: number;
}

export interface GenerateRequest {
  config: BoardConfig;
  seedLabel: string;
  firstClick: number;
  engine: EngineKind;
}

export interface BoardData {
  width: number;
  height: number;
  mines: number;
  seedLabel: string;
  seedHash: number;
  engine: EngineKind;
  /** True only when the logical solver proved the opening solvable without guesses. */
  verified: boolean;
  /** True when a verified request exhausted attempts and fell back to the last safe board. */
  logicFallback: boolean;
  firstClick: number;
  attempts: number;
  generationMs: number;
  b3bv: number;
  openingCells: number[];
  adjacency: Uint8Array;
  minesMask: Uint8Array;
}

export type HintKind = "safe" | "mine" | "none";

export interface HintResult {
  kind: HintKind;
  rule: "saturation" | "subset" | "probe" | "none";
  cells: number[];
  clueCells: number[];
  explanation: string;
}

export type WorkerRequest =
  | { id: number; type: "generate"; payload: GenerateRequest }
  | {
      id: number;
      type: "hint";
      payload: {
        board: BoardData;
        revealed: Uint8Array;
        flags: Uint8Array;
      };
    };

export type WorkerResponse =
  | { id: number; ok: true; type: "generate"; result: BoardData }
  | { id: number; ok: true; type: "hint"; result: HintResult }
  | { id: number; ok: false; error: string };

export interface ReplayFrame {
  kind: "initial" | "reveal" | "flag" | "chord" | "loss";
  target: number | null;
  revealed: Uint8Array;
  flags: Uint8Array;
  status: "playing" | "won" | "lost";
  exploded: number | null;
  elapsedMs: number;
  actions: number;
  b3bv: number;
}

export interface HintHighlight {
  cells: number[];
  clueCells: number[];
  kind: HintKind;
  explanation: string;
}

export interface LastReveal {
  origin: number;
  cells: number[];
  seq: number;
  lethal: boolean;
}
