import type {
  BoardData,
  GenerateRequest,
  HintResult,
  WorkerRequest,
  WorkerResponse,
} from "../engine/types";

interface Pending {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
}

/**
 * Promise bridge around the dedicated engine worker. Board generation, no-guess
 * verification, and frontier hints all run off the main thread.
 */
export class EngineBridge {
  private worker: Worker | null = null;
  private sequence = 0;
  private pending = new Map<number, Pending>();

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL("./engine.worker.ts", import.meta.url), {
      type: "module",
      name: "aquifer-engine",
    });
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const response = event.data;
      const pending = this.pending.get(response.id);
      if (!pending) return;
      this.pending.delete(response.id);
      if (response.ok) pending.resolve(response.result);
      else pending.reject(new Error(response.error));
    };
    worker.onerror = (event) => {
      const error = new Error(event.message || "Engine worker crashed.");
      for (const pending of this.pending.values()) pending.reject(error);
      this.pending.clear();
      worker.terminate();
      this.worker = null;
    };
    this.worker = worker;
    return worker;
  }

  private send<T>(request: WorkerRequest): Promise<T> {
    const worker = this.ensureWorker();
    return new Promise<T>((resolve, reject) => {
      this.pending.set(request.id, {
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      worker.postMessage(request);
    });
  }

  generate(payload: GenerateRequest): Promise<BoardData> {
    this.sequence += 1;
    return this.send<BoardData>({ id: this.sequence, type: "generate", payload });
  }

  analyzeHint(payload: {
    board: BoardData;
    revealed: Uint8Array;
    flags: Uint8Array;
  }): Promise<HintResult> {
    this.sequence += 1;
    return this.send<HintResult>({ id: this.sequence, type: "hint", payload });
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    const error = new Error("Engine worker was restarted.");
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
  }
}
