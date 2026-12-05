import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface LoadOptions {
  settings?: Record<string, unknown>;
  usiMoves?: string[];
  resigned?: string;
  // Defaults to an engine that never finishes booting, so the store is
  // observed in the state it's in before the WASM engine is ready.
  launch?: () => Promise<void>;
  // Defaults to a search that never answers.
  search?: () => Promise<string>;
  // Receives the function that makes the running engine crash, the way
  // UsiEngine reports it.
  captureCrash?: (crash: (error: Error) => void) => void;
}

// gameStore is a module-level singleton that reads localStorage on import, so
// each test seeds storage and imports a fresh copy with its own engine stub.
async function loadStore(options: LoadOptions = {}) {
  localStorage.clear();
  if (options.settings) {
    localStorage.setItem(
      "shogi-web:settings",
      JSON.stringify(options.settings),
    );
  }
  if (options.usiMoves) {
    localStorage.setItem(
      "shogi-web:game",
      JSON.stringify({
        version: 1,
        usiMoves: options.usiMoves,
        savedAt: new Date().toISOString(),
        ...(options.resigned ? { resigned: options.resigned } : {}),
      }),
    );
  }
  const launch = options.launch ?? (() => new Promise<void>(() => {}));
  const search = options.search ?? (() => new Promise<string>(() => {}));
  vi.resetModules();
  vi.doMock("../engine/usiEngine", () => ({
    UsiEngine: class {
      constructor(engineOptions?: { onCrash?: (error: Error) => void }) {
        if (engineOptions?.onCrash)
          options.captureCrash?.(engineOptions.onCrash);
      }
      launch = launch;
      configure() {}
      newGame() {}
      search = search;
    },
  }));
  const { gameStore } = await import("./gameStore");
  return gameStore;
}

beforeEach(() => {
  // Launch failures are logged; keep the test output clean.
  vi.spyOn(console, "error").mockImplementation(() => {});
});

// A launch the test settles by hand, to act while the engine is booting.
function deferredLaunch() {
  let resolve = () => {};
  let reject: (error: Error) => void = () => {};
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {
    launch: () => promise,
    resolve: () => resolve(),
    reject: (error: Error) => reject(error),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.doUnmock("../engine/usiEngine");
  localStorage.clear();
});

// After 7g7f 3c3d, the bishop on 8h can capture on 2b with a choice to promote.
const BISHOP_EXCHANGE_READY = ["7g7f", "3c3d"];

describe("promotion prompt", () => {
  it("keeps the move unplayed and the piece selected when dismissed", async () => {
    const store = await loadStore({
      settings: { mode: "human" },
      usiMoves: BISHOP_EXCHANGE_READY,
    });

    store.selectSquare({ file: 8, rank: 8 });
    store.selectSquare({ file: 2, rank: 2 });
    expect(store.state.pendingPromotion).not.toBeNull();

    store.cancelPromotion();

    expect(store.state.pendingPromotion).toBeNull();
    expect(store.state.records).toHaveLength(2);
    expect(store.state.selection).toEqual({
      kind: "square",
      square: { file: 8, rank: 8 },
    });
    expect(store.state.legalTargets).toContainEqual({ file: 2, rank: 2 });
  });

  it("plays the chosen move when confirmed", async () => {
    const store = await loadStore({
      settings: { mode: "human" },
      usiMoves: BISHOP_EXCHANGE_READY,
    });

    store.selectSquare({ file: 8, rank: 8 });
    store.selectSquare({ file: 2, rank: 2 });
    store.confirmPromotion(true);

    expect(store.usiMoves()).toEqual([...BISHOP_EXCHANGE_READY, "8h2b+"]);
  });
});

describe("resuming before the engine is ready", () => {
  it("lets a resumed face-to-face game be played while the engine boots", async () => {
    const store = await loadStore({
      settings: { mode: "human" },
      usiMoves: ["7g7f"],
    });

    expect(store.state.status).toBe("playerTurn");
    store.selectSquare({ file: 3, rank: 3 });
    store.selectSquare({ file: 3, rank: 4 });

    expect(store.usiMoves()).toEqual(["7g7f", "3c3d"]);
  });

  it("keeps a resumed engine game waiting until the engine is ready", async () => {
    const boot = deferredLaunch();
    const store = await loadStore({
      settings: { mode: "engine" },
      usiMoves: ["7g7f", "3c3d"],
      launch: boot.launch,
    });

    expect(store.state.status).toBe("loading");
    expect(store.state.engine).toBe("booting");
    const started = store.startEngine();
    boot.resolve();
    await started;

    expect(store.state.engine).toBe("ready");
    expect(store.state.status).toBe("playerTurn");
  });

  it("keeps an engine game undone during boot waiting for the engine", async () => {
    const boot = deferredLaunch();
    const store = await loadStore({
      settings: { mode: "engine" },
      usiMoves: ["7g7f", "3c3d"],
      launch: boot.launch,
    });

    const started = store.startEngine();
    store.undo();
    expect(store.usiMoves()).toEqual([]);
    expect(store.state.status).toBe("loading");

    boot.resolve();
    await started;
    expect(store.state.status).toBe("playerTurn");
  });

  it("keeps an engine game restarted during boot waiting for the engine", async () => {
    const boot = deferredLaunch();
    const store = await loadStore({
      settings: { mode: "engine" },
      usiMoves: ["7g7f", "3c3d"],
      launch: boot.launch,
    });

    const started = store.startEngine();
    store.newGame();
    expect(store.usiMoves()).toEqual([]);
    expect(store.state.status).toBe("loading");

    boot.resolve();
    await started;
    expect(store.state.status).toBe("playerTurn");
  });

  it("blocks an engine game undone during boot when the launch then fails", async () => {
    const boot = deferredLaunch();
    const store = await loadStore({
      settings: { mode: "engine" },
      usiMoves: ["7g7f", "3c3d"],
      launch: boot.launch,
    });

    const started = store.startEngine();
    store.undo();
    boot.reject(new Error("boom"));
    await started;

    expect(store.state.status).toBe("error");
  });

  it("does not overwrite a resignation made while the engine boots", async () => {
    const boot = deferredLaunch();
    const store = await loadStore({
      settings: { mode: "human" },
      usiMoves: ["7g7f"],
      launch: boot.launch,
    });

    const started = store.startEngine();
    store.resign();
    boot.resolve();
    await started;

    expect(store.state.status).toBe("whiteResigned");
  });

  it("keeps a face-to-face game playable when the engine fails to launch", async () => {
    const store = await loadStore({
      settings: { mode: "human" },
      usiMoves: ["7g7f"],
      launch: () => Promise.reject(new Error("boom")),
    });
    await store.startEngine();

    expect(store.state.status).toBe("playerTurn");
    expect(store.state.engine).toBe("failed");
  });

  it("blocks a resumed engine game when the engine fails to launch", async () => {
    const store = await loadStore({
      settings: { mode: "engine" },
      usiMoves: ["7g7f", "3c3d"],
      launch: () => Promise.reject(new Error("boom")),
    });
    await store.startEngine();

    expect(store.state.status).toBe("error");
    expect(store.state.errorMessage).toBe("エンジンを起動できませんでした");
  });
});

// Fails the first launch and succeeds on every later one.
function failOnceLaunch() {
  let calls = 0;
  return () => {
    calls++;
    return calls === 1 ? Promise.reject(new Error("boom")) : Promise.resolve();
  };
}

describe("retrying a failed engine launch", () => {
  it("makes the engine ready when the retry succeeds", async () => {
    const store = await loadStore({
      settings: { mode: "engine" },
      launch: failOnceLaunch(),
    });
    await store.startEngine();
    expect(store.state.engine).toBe("failed");

    await store.retryEngine();

    expect(store.state.engine).toBe("ready");
  });

  it("lets a resumed engine game blocked by the failure go on after a retry", async () => {
    const store = await loadStore({
      settings: { mode: "engine" },
      usiMoves: ["7g7f", "3c3d"],
      launch: failOnceLaunch(),
    });
    await store.startEngine();
    expect(store.state.status).toBe("error");

    await store.retryEngine();

    expect(store.state.status).toBe("playerTurn");
    expect(store.state.errorMessage).toBeNull();
  });

  it("blocks a new engine game until the engine is relaunched", async () => {
    const store = await loadStore({
      settings: { mode: "engine" },
      launch: failOnceLaunch(),
    });
    await store.startEngine();

    store.newGame();
    expect(store.state.status).toBe("error");
    expect(store.state.errorMessage).toBe("エンジンを起動できませんでした");

    await store.retryEngine();
    expect(store.state.status).toBe("playerTurn");
  });

  it("keeps a blocked engine game blocked after an undo", async () => {
    const store = await loadStore({
      settings: { mode: "engine" },
      usiMoves: ["7g7f", "3c3d", "2g2f", "4a3b"],
      launch: () => Promise.reject(new Error("boom")),
    });
    await store.startEngine();

    store.undo();

    expect(store.state.records).toHaveLength(2);
    expect(store.state.status).toBe("error");
    expect(store.state.errorMessage).toBe("エンジンを起動できませんでした");
  });

  it("leaves face-to-face games playable after a failed launch", async () => {
    const store = await loadStore({
      settings: { mode: "human" },
      launch: () => Promise.reject(new Error("boom")),
    });
    await store.startEngine();

    store.newGame();

    expect(store.state.status).toBe("playerTurn");
  });

  it("stays failed when the retry fails too", async () => {
    const store = await loadStore({
      settings: { mode: "engine" },
      launch: () => Promise.reject(new Error("boom")),
    });
    await store.startEngine();

    await store.retryEngine();

    expect(store.state.engine).toBe("failed");
  });
});

describe("engine search failures", () => {
  it("shows a fixed Japanese message and logs the cause", async () => {
    const store = await loadStore({
      settings: { mode: "engine" },
      launch: () => Promise.resolve(),
      search: () => Promise.reject(new Error("Engine search timed out")),
    });
    await store.startEngine();
    store.newGame();
    store.selectSquare({ file: 7, rank: 7 });
    store.selectSquare({ file: 7, rank: 6 });
    await vi.waitFor(() => expect(store.state.status).toBe("error"));

    expect(store.state.errorMessage).toBe("エンジンが応答しませんでした");
    expect(console.error).toHaveBeenCalledWith(
      "Engine search failed:",
      expect.objectContaining({ message: "Engine search timed out" }),
    );
  });
});

describe("engine crash after launch", () => {
  it("blocks the engine game on the player's turn until a retry", async () => {
    let crashEngine: (error: Error) => void = () => {};
    const store = await loadStore({
      captureCrash: (crash) => {
        crashEngine = crash;
      },
      settings: { mode: "engine" },
      launch: () => Promise.resolve(),
    });
    await store.startEngine();
    store.newGame();

    crashEngine(new Error("RuntimeError: unreachable"));

    expect(store.state.engine).toBe("failed");
    expect(store.state.status).toBe("error");
    expect(store.state.errorMessage).toBe("エンジンを起動できませんでした");

    await store.retryEngine();
    expect(store.state.engine).toBe("ready");
    expect(store.state.status).toBe("playerTurn");
  });

  it("asks the relaunched engine again for the move it was thinking about", async () => {
    let searches = 0;
    let crashEngine: (error: Error) => void = () => {};
    const store = await loadStore({
      captureCrash: (crash) => {
        crashEngine = crash;
      },
      settings: { mode: "engine" },
      launch: () => Promise.resolve(),
      search: () => {
        searches++;
        return new Promise<string>(() => {});
      },
    });
    await store.startEngine();
    store.newGame();
    store.selectSquare({ file: 7, rank: 7 });
    store.selectSquare({ file: 7, rank: 6 });
    expect(store.state.status).toBe("thinking");

    crashEngine(new Error("RuntimeError: unreachable"));
    expect(store.state.status).toBe("error");

    await store.retryEngine();
    expect(store.state.status).toBe("thinking");
    expect(searches).toBe(2);
  });

  it("keeps the crash's message when the pending search fails too", async () => {
    let failSearch: (error: Error) => void = () => {};
    let crashEngine: (error: Error) => void = () => {};
    const store = await loadStore({
      captureCrash: (crash) => {
        crashEngine = crash;
      },
      settings: { mode: "engine" },
      launch: () => Promise.resolve(),
      search: () =>
        new Promise<string>((_, reject) => {
          failSearch = reject;
        }),
    });
    await store.startEngine();
    store.newGame();
    store.selectSquare({ file: 7, rank: 7 });
    store.selectSquare({ file: 7, rank: 6 });

    crashEngine(new Error("RuntimeError: unreachable"));
    failSearch(new Error("RuntimeError: unreachable"));
    await Promise.resolve();
    await Promise.resolve();

    expect(store.state.errorMessage).toBe("エンジンを起動できませんでした");
  });

  it("closes a pending promotion choice so no move reaches the dead engine", async () => {
    let crashEngine: (error: Error) => void = () => {};
    const store = await loadStore({
      captureCrash: (crash) => {
        crashEngine = crash;
      },
      settings: { mode: "engine" },
      usiMoves: BISHOP_EXCHANGE_READY,
      launch: () => Promise.resolve(),
    });
    await store.startEngine();
    store.selectSquare({ file: 8, rank: 8 });
    store.selectSquare({ file: 2, rank: 2 });
    expect(store.state.pendingPromotion).not.toBeNull();

    crashEngine(new Error("RuntimeError: unreachable"));

    expect(store.state.pendingPromotion).toBeNull();
    expect(store.state.selection).toBeNull();
    expect(store.state.legalTargets).toEqual([]);
  });

  it("leaves a face-to-face game playable", async () => {
    let crashEngine: (error: Error) => void = () => {};
    const store = await loadStore({
      captureCrash: (crash) => {
        crashEngine = crash;
      },
      settings: { mode: "human" },
      launch: () => Promise.resolve(),
    });
    await store.startEngine();
    store.newGame();

    crashEngine(new Error("RuntimeError: unreachable"));

    expect(store.state.engine).toBe("failed");
    expect(store.state.status).toBe("playerTurn");
  });
});

describe("engine replies", () => {
  async function engineGameAnswering(token: string) {
    const store = await loadStore({
      settings: { mode: "engine" },
      launch: () => Promise.resolve(),
      search: () => Promise.resolve(token),
    });
    await store.startEngine();
    store.newGame();
    store.selectSquare({ file: 7, rank: 7 });
    store.selectSquare({ file: 7, rank: 6 });
    await vi.waitFor(() => expect(store.state.status).not.toBe("thinking"));
    return store;
  }

  it("applies a legal reply", async () => {
    const store = await engineGameAnswering("3c3d");

    expect(store.usiMoves()).toEqual(["7g7f", "3c3d"]);
    expect(store.state.status).toBe("playerTurn");
  });

  it("rejects an illegal reply instead of playing it", async () => {
    // 5a5c jumps the king two squares.
    const store = await engineGameAnswering("5a5c");

    expect(store.usiMoves()).toEqual(["7g7f"]);
    expect(store.state.status).toBe("error");
    expect(store.state.errorMessage).toBe("エンジンが不正な手を返しました");
  });

  it("rejects a legal move with trailing characters instead of saving it", async () => {
    const store = await engineGameAnswering("3c3dx");

    expect(store.usiMoves()).toEqual(["7g7f"]);
    expect(store.state.status).toBe("error");
    expect(store.state.errorMessage).toBe("エンジンが不正な手を返しました");
  });

  it("rejects a reply that is not a move at all", async () => {
    const store = await engineGameAnswering("zzzz");

    expect(store.usiMoves()).toEqual(["7g7f"]);
    expect(store.state.status).toBe("error");
    expect(store.state.errorMessage).toBe("エンジンが不正な手を返しました");
  });
});

const PERPETUAL_CHECK_PREFIX =
  "1i1h 8b3b 6i5h 7a7b 3i4h 5c5d 5g5f 6c6d 7g7f 7b6c 6g6f 4a4b 5i6h 6d6e 5f5e 4b5b 7f7e 9c9d 4h5g 6c6d 5g4h 5b6c 4h5g 7c7d 4g4f 6a7a 4f4e 5a4b 6f6e 6d7e 4i3i P*6g 6h5i 6g6h 3i3h 6c6d 7i6h 6d6e P*7g 7e6f P*6d 6f5g+ 1g1f 7a8b 5e5d S*8e 2i1g 5g5h 5i5h G*5g 6h5g 9a9c 5h4g 6e5f 4g5h 5f5g 5h4i S*4h 3h4h 7d7e S*9b P*5h G*5c 4b4a S*5b 3b5b 9b8a+ 8b7c N*4d 5g4h 2h4h S*3h 4i5h G*4g 4h4g 3h4i 5h6h 4i5h+ 6h7h 5h6h 7h6h 5b5c S*9e G*8b 9i9h 8e9f G*1e 1c1d 9e9d 2b1c G*2d 1c2d 1e2d G*3b B*5i 7e7f 2d3d 2a1c 1g2e 3b4b 1h1g 7f7g+ 8i7g P*6g 4g6g 9f9g 6h6i P*6b 8h7i 7c7b 1f1e 1a1b 6i7h 9g8h+ 7h6h 7b7c 7i8h 6b6c 9d8e 8b9b P*9e 1d1e S*2b P*5h 4d3b+ 3a3b 2b3a+ 4a5b 8e8d N*7b 5d5c+ 5b5a 8h7i 5h5i+ R*6b 5i6i 6h7h 6i7i 7h8h B*9g 9h9g 7c8d".split(
    " ",
  );

// Found by random play: white's bishop checks the king on 3五 from 4六 and
// 3七 in turn while the king steps between 3五 and 2六.
const PERPETUAL_CHECK_BY_WHITE = [
  ..."7i6h 5a4b 2h1h 1c1d 6i7i 8b6b 4i3h 3c3d 8g8f 1d1e 5g5f 4a5b 3i2h 7a7b 2g2f 9a9b 5f5e 9c9d 5i6i 5c5d 2h3i 6a7a 3h2h 4b4a 7g7f 9d9e 8f8e 6c6d 2f2e 8a9c 8i7g 9c8e 6i5h 5d5e 7i8i 4c4d 2e2d 9b9c 7g8e 2b3c 5h5g 1a1c N*8d 3c2d 5g4h 7b6a 9i9h 6b7b 4h3h 7c7d 1g1f 8c8d 6g6f N*2f 3h4h 7b8b 6h7g 2f3h+ 4h3h 4a5a N*6e 7d7e 3i4h 3a2b 3g3f 5b6c 3h3g 2a3c 6e7c+ 7a8a 7c6b 8b6b 3g2f 7e7f 2f2g N*3e 2g2f 8a9b 8i9i 9c9d 6f6e 6b7b 2f3g 4d4e 7g7f 3e4g+ 3g2f 7b3b P*4b 1e1f 7f8g 2d3e 3f3e 4g4h B*7i S*8a 8g9f 3d3e 8h6f 2b1a 7i8h P*7b 4b4a+ 5a6b 8e7c+ 6b7c 9f8g 6c5d 6f8d 7c8d P*3h B*3g 2f3e".split(
    " ",
  ),
  ..."3g4f 3e2f 4f3g 2f3e ".repeat(3).trim().split(" "),
];

// Kings step out and back; the start position recurs every four plies.
const KING_SHUFFLE = ["5i5h", "5a5b", "5h5i", "5b5a"];
const SENNICHITE = [...KING_SHUFFLE, ...KING_SHUFFLE, ...KING_SHUFFLE];

// Found by random play: black's rook checks the king on 5一 from 6二 and 5二
// in turn while the king steps between 5一 and 6一.
const PERPETUAL_CHECK_CYCLE = ["6b5b", "5a6a", "5b6b", "6a5a"];
const PERPETUAL_CHECK_BY_BLACK = [
  ...PERPETUAL_CHECK_PREFIX,
  ...PERPETUAL_CHECK_CYCLE,
  ...PERPETUAL_CHECK_CYCLE,
  ...PERPETUAL_CHECK_CYCLE,
];

describe("sennichite", () => {
  it("ends a face-to-face game as a draw on the fourth repetition", async () => {
    const store = await loadStore({
      settings: { mode: "human" },
      usiMoves: SENNICHITE.slice(0, -1),
    });
    expect(store.state.status).toBe("playerTurn");

    store.selectSquare({ file: 5, rank: 2 });
    store.selectSquare({ file: 5, rank: 1 });

    expect(store.state.status).toBe("repetitionDraw");
  });

  it("ends an engine game as a draw when the engine's move repeats", async () => {
    const store = await loadStore({
      settings: { mode: "engine" },
      usiMoves: SENNICHITE.slice(0, -2),
      launch: () => Promise.resolve(),
      search: () => Promise.resolve("5b5a"),
    });
    await store.startEngine();

    store.selectSquare({ file: 5, rank: 8 });
    store.selectSquare({ file: 5, rank: 9 });
    await vi.waitFor(() => expect(store.usiMoves()).toEqual(SENNICHITE));

    expect(store.state.status).toBe("repetitionDraw");
  });

  it("restores a drawn game as drawn", async () => {
    const store = await loadStore({
      settings: { mode: "engine" },
      usiMoves: SENNICHITE,
    });

    expect(store.state.status).toBe("repetitionDraw");
  });

  it("restores black's perpetual check as black's loss", async () => {
    const store = await loadStore({
      settings: { mode: "human" },
      usiMoves: PERPETUAL_CHECK_BY_BLACK,
    });

    expect(store.state.status).toBe("blackPerpetualCheck");
  });

  it("makes white lose when the move completing white's perpetual check is played", async () => {
    const store = await loadStore({
      settings: { mode: "human" },
      usiMoves: PERPETUAL_CHECK_BY_WHITE.slice(0, -1),
    });

    store.selectSquare({ file: 2, rank: 6 });
    store.selectSquare({ file: 3, rank: 5 });

    expect(store.state.status).toBe("whitePerpetualCheck");
  });

  it("makes the engine lose when the player's move completes its perpetual check", async () => {
    const store = await loadStore({
      settings: { mode: "engine" },
      usiMoves: PERPETUAL_CHECK_BY_WHITE.slice(0, -1),
      launch: () => Promise.resolve(),
    });
    await store.startEngine();

    store.selectSquare({ file: 2, rank: 6 });
    store.selectSquare({ file: 3, rank: 5 });

    expect(store.state.status).toBe("enginePerpetualCheck");
  });

  it("makes the player lose when the engine's move completes the player's perpetual check", async () => {
    const store = await loadStore({
      settings: { mode: "engine" },
      usiMoves: PERPETUAL_CHECK_BY_BLACK.slice(0, -2),
      launch: () => Promise.resolve(),
      search: () => Promise.resolve("6a5a"),
    });
    await store.startEngine();

    // The rook moves inside the promotion zone, so the prompt is answered.
    store.selectSquare({ file: 5, rank: 2 });
    store.selectSquare({ file: 6, rank: 2 });
    store.confirmPromotion(false);
    await vi.waitFor(() =>
      expect(store.usiMoves()).toEqual(PERPETUAL_CHECK_BY_BLACK),
    );

    expect(store.state.status).toBe("playerPerpetualCheck");
  });

  it("lets undo take back the repeating move", async () => {
    const store = await loadStore({
      settings: { mode: "human" },
      usiMoves: SENNICHITE,
    });

    store.undo();

    expect(store.state.status).toBe("playerTurn");
    expect(store.usiMoves()).toEqual(SENNICHITE.slice(0, -1));
  });
});
