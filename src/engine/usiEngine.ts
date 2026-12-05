import type { DifficultyLevel } from "./difficulty";
import type { MainToWorkerMessage, WorkerToMainMessage } from "./messages";

const SEARCH_TIMEOUT_MS = 30_000;
const LAUNCH_TIMEOUT_MS = 30_000;

export interface UsiEngineOptions {
  /** Called when the worker fails after a successful launch; it is stopped. */
  onCrash?: (error: Error) => void;
}

export class UsiEngine {
  private worker: Worker | null = null;
  private readonly bestmoveListeners = new Set<(line: string) => void>();
  // Pending searches, failed at once when the running worker errors instead
  // of waiting out the search timeout.
  private readonly searchFailureListeners = new Set<(error: Error) => void>();
  // Incremented when a search is aborted before its bestmove arrives: the
  // engine still replies to "stop" with a bestmove for the aborted search,
  // and that line must be swallowed here rather than dispatched to whatever
  // listener happens to be registered by the time it shows up (bestmoveListeners
  // carries no per-search tag, so a later, unrelated search's listener would
  // otherwise resolve with a stale move).
  private pendingStaleBestmoves = 0;

  private readonly onCrash: ((error: Error) => void) | undefined;

  constructor(options: UsiEngineOptions = {}) {
    this.onCrash = options.onCrash;
  }

  /** Starts a fresh worker; a failed one is terminated so launch can be retried. */
  launch(): Promise<void> {
    this.worker?.terminate();
    this.pendingStaleBestmoves = 0;
    return new Promise((resolve, reject) => {
      const worker = new Worker(
        new URL("./engine.worker.ts", import.meta.url),
        { type: "module" },
      );
      this.worker = worker;

      let usiokReceived = false;
      let launched = false;

      // The worker only reports errors itself while it launches, so an error
      // after readyok is a crash: the worker is stopped either way, and a
      // crash also fails the pending searches and is reported.
      const fail = (error: Error) => {
        clearTimeout(timeout);
        worker.terminate();
        if (!launched) {
          if (this.worker === worker) this.worker = null;
          reject(error);
          return;
        }
        // A replaced worker's crash concerns no current search.
        if (this.worker !== worker) return;
        this.worker = null;
        for (const listener of this.searchFailureListeners) listener(error);
        this.onCrash?.(error);
      };

      const timeout = setTimeout(() => {
        fail(new Error("Engine launch timed out"));
      }, LAUNCH_TIMEOUT_MS);

      worker.onerror = (event: ErrorEvent) => {
        fail(new Error(event.message));
      };

      worker.onmessage = (event: MessageEvent<WorkerToMainMessage>) => {
        const message = event.data;
        if (message.type === "ready") {
          this.send("usi");
          return;
        }
        if (message.type === "error") {
          fail(new Error(message.message));
          return;
        }

        if (import.meta.env.DEV) console.debug(`< ${message.line}`);
        if (
          this.pendingStaleBestmoves > 0 &&
          message.line.startsWith("bestmove")
        ) {
          this.pendingStaleBestmoves--;
          return;
        }
        for (const listener of this.bestmoveListeners) listener(message.line);

        if (!usiokReceived && message.line === "usiok") {
          usiokReceived = true;
          this.send("isready");
        } else if (usiokReceived && message.line === "readyok") {
          launched = true;
          clearTimeout(timeout);
          resolve();
        }
      };

      this.postToWorker({ type: "init" });
    });
  }

  newGame(): void {
    this.send("usinewgame");
  }

  /**
   * SkillLevel/NodesLimit persist across usinewgame once set, so every level
   * (including full-strength ones) must send explicit values rather than
   * relying on defaults from a previous game.
   */
  configure(level: DifficultyLevel): void {
    this.send(`setoption name SkillLevel value ${level.skillLevel}`);
    this.send(`setoption name NodesLimit value ${level.nodesLimit}`);
  }

  /**
   * Runs a search. If `signal` aborts before a bestmove arrives, the pending
   * listener is removed immediately and "stop" is sent so the engine actually
   * halts instead of burning CPU in the background. The engine still replies
   * to "stop" with a bestmove for the aborted search; `pendingStaleBestmoves`
   * ensures that reply is swallowed instead of resolving a later search.
   * A worker error after launch fails the search at once.
   */
  search(
    usiPosition: string,
    movetimeMs: number,
    signal?: AbortSignal,
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new Error("Search aborted"));
        return;
      }

      const cleanup = () => {
        clearTimeout(timeout);
        this.bestmoveListeners.delete(listener);
        this.searchFailureListeners.delete(onFailure);
        signal?.removeEventListener("abort", onAbort);
      };

      const timeout = setTimeout(() => {
        cleanup();
        reject(new Error("Engine search timed out"));
      }, SEARCH_TIMEOUT_MS);

      const listener = (line: string) => {
        if (!line.startsWith("bestmove")) return;
        cleanup();
        const [, move = ""] = line.split(" ");
        resolve(move);
      };

      const onFailure = (error: Error) => {
        cleanup();
        reject(error);
      };

      const onAbort = () => {
        cleanup();
        this.pendingStaleBestmoves++;
        this.send("stop");
        reject(new Error("Search aborted"));
      };

      this.bestmoveListeners.add(listener);
      this.searchFailureListeners.add(onFailure);
      signal?.addEventListener("abort", onAbort);

      this.send(usiPosition);
      this.send(`go movetime ${movetimeMs}`);
    });
  }

  private send(line: string): void {
    if (import.meta.env.DEV) console.debug(`> ${line}`);
    this.postToWorker({ type: "send", line });
  }

  private postToWorker(message: MainToWorkerMessage): void {
    this.worker?.postMessage(message);
  }
}
