import type { WorkerRequest, WorkerResponse } from "../engine/types";
import { generateBoard } from "../engine/generator";
import { analyzeHint } from "../engine/solver";

interface WorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (message: WorkerResponse) => void;
}

const scope = self as unknown as WorkerScope;

scope.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  const id = (event.data as { id?: number } | null)?.id ?? -1;
  try {
    if (request.type === "generate") {
      const result = generateBoard(request.payload);
      scope.postMessage({ id: request.id, ok: true, type: "generate", result });
      return;
    }
    if (request.type === "hint") {
      const result = analyzeHint(
        request.payload.board,
        request.payload.revealed,
        request.payload.flags,
      );
      scope.postMessage({ id: request.id, ok: true, type: "hint", result });
      return;
    }
    scope.postMessage({ id, ok: false, error: "Unknown worker request." });
  } catch (error) {
    scope.postMessage({
      id,
      ok: false,
      error: error instanceof Error ? error.message : "Worker operation failed.",
    });
  }
};
