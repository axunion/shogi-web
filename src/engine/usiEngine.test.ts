import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DifficultyLevel } from "./difficulty";
import type { MainToWorkerMessage, WorkerToMainMessage } from "./messages";
import { UsiEngine } from "./usiEngine";

class MockWorker {
  onmessage: ((event: MessageEvent<WorkerToMainMessage>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  readonly terminate = vi.fn();
  readonly postMessage = vi.fn((message: MainToWorkerMessage) => {
    if (message.type === "init") {
      this.emit({ type: "ready" });
    } else if (message.type === "send" && message.line === "usi") {
      this.emit({ type: "line", line: "usiok" });
    } else if (message.type === "send" && message.line === "isready") {
      this.emit({ type: "line", line: "readyok" });
    }
  });

  emit(message: WorkerToMainMessage): void {
    this.onmessage?.({ data: message } as MessageEvent<WorkerToMainMessage>);
  }
}

let lastWorker: MockWorker | null = null;

// A worker whose engine script fails to load.
class FailingWorker extends MockWorker {
  readonly postMessage = vi.fn((message: MainToWorkerMessage) => {
    if (message.type === "init") this.emit({ type: "error", message: "boom" });
  });
}

beforeEach(() => {
  lastWorker = null;
  vi.stubGlobal(
    "Worker",
    vi.fn(function MockWorkerConstructor() {
      lastWorker = new MockWorker();
      return lastWorker;
    }),
  );
});

describe("UsiEngine.configure", () => {
  it("sends explicit setoption commands for SkillLevel and NodesLimit", async () => {
    const engine = new UsiEngine();
    await engine.launch();
    const worker = lastWorker;
    if (!worker) throw new Error("worker was not created");
    worker.postMessage.mockClear();

    const level: DifficultyLevel = {
      label: "test",
      skillLevel: 4,
      nodesLimit: 8_000,
      movetimeMs: 800,
    };
    engine.configure(level);

    expect(worker.postMessage).toHaveBeenNthCalledWith(1, {
      type: "send",
      line: "setoption name SkillLevel value 4",
    });
    expect(worker.postMessage).toHaveBeenNthCalledWith(2, {
      type: "send",
      line: "setoption name NodesLimit value 8000",
    });
  });
});

describe("UsiEngine.launch", () => {
  it("terminates the worker of a failed launch", async () => {
    vi.stubGlobal(
      "Worker",
      vi.fn(function FailingWorkerConstructor() {
        lastWorker = new FailingWorker();
        return lastWorker;
      }),
    );
    const engine = new UsiEngine();

    await expect(engine.launch()).rejects.toThrow("boom");

    expect(lastWorker?.terminate).toHaveBeenCalled();
  });

  it("starts a fresh worker when launched again after a failure", async () => {
    const workers: MockWorker[] = [];
    vi.stubGlobal(
      "Worker",
      vi.fn(function MixedWorkerConstructor() {
        const worker =
          workers.length === 0 ? new FailingWorker() : new MockWorker();
        workers.push(worker);
        return worker;
      }),
    );
    const engine = new UsiEngine();
    await expect(engine.launch()).rejects.toThrow();

    await engine.launch();
    engine.newGame();

    expect(workers).toHaveLength(2);
    expect(workers[1].postMessage).toHaveBeenCalledWith({
      type: "send",
      line: "usinewgame",
    });
    expect(workers[0].postMessage).not.toHaveBeenCalledWith({
      type: "send",
      line: "usinewgame",
    });
  });
});

describe("UsiEngine relaunch", () => {
  it("lets the new worker's first bestmove answer a search, even after an aborted one", async () => {
    const engine = new UsiEngine();
    await engine.launch();
    const controller = new AbortController();
    const aborted = engine.search("position startpos", 100, controller.signal);
    controller.abort();
    await expect(aborted).rejects.toThrow("Search aborted");

    // The old worker's stale bestmove never arrives: it is replaced.
    await engine.launch();
    let answer: string | null = null;
    void engine.search("position startpos", 100).then((move) => {
      answer = move;
    });
    lastWorker?.emit({ type: "line", line: "bestmove 7g7f" });
    await Promise.resolve();

    expect(answer).toBe("7g7f");
  });

  it("stops a worker that crashes after launch and reports the crash", async () => {
    const onCrash = vi.fn();
    const engine = new UsiEngine({ onCrash });
    await engine.launch();
    const worker = lastWorker;
    if (!worker) throw new Error("worker was not created");

    worker.onerror?.({ message: "RuntimeError: unreachable" } as ErrorEvent);
    engine.newGame();

    expect(worker.terminate).toHaveBeenCalled();
    expect(onCrash).toHaveBeenCalledWith(
      expect.objectContaining({ message: "RuntimeError: unreachable" }),
    );
    expect(worker.postMessage).not.toHaveBeenCalledWith({
      type: "send",
      line: "usinewgame",
    });
  });

  it("does not report a failed launch as a crash", async () => {
    vi.stubGlobal(
      "Worker",
      vi.fn(function FailingWorkerConstructor() {
        lastWorker = new FailingWorker();
        return lastWorker;
      }),
    );
    const onCrash = vi.fn();
    const engine = new UsiEngine({ onCrash });

    await expect(engine.launch()).rejects.toThrow("boom");

    expect(onCrash).not.toHaveBeenCalled();
  });

  it("starts a working engine when launched again after a crash", async () => {
    const engine = new UsiEngine();
    await engine.launch();
    lastWorker?.onerror?.({ message: "crashed" } as ErrorEvent);

    await engine.launch();
    engine.newGame();

    expect(lastWorker?.postMessage).toHaveBeenCalledWith({
      type: "send",
      line: "usinewgame",
    });
  });
});

describe("UsiEngine.search", () => {
  it("fails a pending search as soon as the worker reports an error", async () => {
    const engine = new UsiEngine();
    await engine.launch();
    const answer = engine.search("position startpos", 100);

    lastWorker?.emit({ type: "error", message: "crashed" });

    await expect(answer).rejects.toThrow("crashed");
  });

  it("fails a pending search as soon as the worker crashes", async () => {
    const engine = new UsiEngine();
    await engine.launch();
    const answer = engine.search("position startpos", 100);

    lastWorker?.onerror?.({
      message: "RuntimeError: unreachable",
    } as ErrorEvent);

    await expect(answer).rejects.toThrow("RuntimeError: unreachable");
  });

  it("answers an empty move for a bestmove line without one", async () => {
    const engine = new UsiEngine();
    await engine.launch();
    const answer = engine.search("position startpos", 100);

    lastWorker?.emit({ type: "line", line: "bestmove" });

    await expect(answer).resolves.toBe("");
  });
});
