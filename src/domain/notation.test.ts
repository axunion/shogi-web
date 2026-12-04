import { describe, expect, it } from "vitest";
import { formatMove } from "./notation";
import { parseSfen, usiToMove } from "./sfen";
import type { Move } from "./types";

function notation(sfen: string, usi: string, previousUsi?: string): string {
  return formatMove(
    parseSfen(sfen),
    usiToMove(usi),
    previousUsi ? usiToMove(previousUsi) : null,
  );
}

describe("formatMove", () => {
  it("formats a plain pawn move for black", () => {
    const position = parseSfen(
      "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1",
    );
    const move: Move = {
      kind: "move",
      from: { file: 7, rank: 7 },
      to: { file: 7, rank: 6 },
      promote: false,
    };
    expect(formatMove(position, move)).toBe("▲7六歩");
  });

  it("formats a plain pawn move for white with △", () => {
    const position = parseSfen("9/9/6p2/9/9/9/9/9/9 w - 1");
    const move: Move = {
      kind: "move",
      from: { file: 3, rank: 3 },
      to: { file: 3, rank: 4 },
      promote: false,
    };
    expect(formatMove(position, move)).toBe("△3四歩");
  });

  it("appends 成 for a promoting move", () => {
    const position = parseSfen("9/9/9/4S4/9/9/9/9/9 b - 1");
    const move: Move = {
      kind: "move",
      from: { file: 5, rank: 4 },
      to: { file: 5, rank: 3 },
      promote: true,
    };
    expect(formatMove(position, move)).toBe("▲5三銀成");
  });

  it("appends 不成 for a promotable move that declines to promote", () => {
    const position = parseSfen("9/9/9/4S4/9/9/9/9/9 b - 1");
    const move: Move = {
      kind: "move",
      from: { file: 5, rank: 4 },
      to: { file: 5, rank: 3 },
      promote: false,
    };
    expect(formatMove(position, move)).toBe("▲5三銀不成");
  });

  it("appends 打 for a drop", () => {
    const position = parseSfen("9/9/9/9/9/9/9/9/9 b P 1");
    const move: Move = { kind: "drop", piece: "P", to: { file: 5, rank: 5 } };
    expect(formatMove(position, move)).toBe("▲5五歩打");
  });

  it("names an already-promoted pawn と without a suffix", () => {
    const position = parseSfen("9/9/9/9/4+P4/9/9/9/9 b - 1");
    const move: Move = {
      kind: "move",
      from: { file: 5, rank: 5 },
      to: { file: 5, rank: 4 },
      promote: false,
    };
    expect(formatMove(position, move)).toBe("▲5四と");
  });

  it("names an already-promoted rook 竜 without a suffix", () => {
    const position = parseSfen("9/7+R1/9/9/9/9/9/9/9 b - 1");
    const move: Move = {
      kind: "move",
      from: { file: 2, rank: 2 },
      to: { file: 2, rank: 3 },
      promote: false,
    };
    expect(formatMove(position, move)).toBe("▲2三竜");
  });

  it("names the black king 王", () => {
    const position = parseSfen("9/9/9/9/9/9/9/9/4K4 b - 1");
    const move: Move = {
      kind: "move",
      from: { file: 5, rank: 9 },
      to: { file: 5, rank: 8 },
      promote: false,
    };
    expect(formatMove(position, move)).toBe("▲5八王");
  });

  it("names the white king 玉", () => {
    const position = parseSfen("4k4/9/9/9/9/9/9/9/9 w - 1");
    const move: Move = {
      kind: "move",
      from: { file: 5, rank: 1 },
      to: { file: 5, rank: 2 },
      promote: false,
    };
    expect(formatMove(position, move)).toBe("△5二玉");
  });
});

describe("recapture (同)", () => {
  it("writes 同 instead of the square when moving to the previous move's destination", () => {
    // After 7g7f 3c3d 8h2b+, the silver on 3一 takes back on 2二.
    const sfen =
      "lnsgkgsnl/1r5+B1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/7R1/LNSGKGSNL w B 1";
    expect(notation(sfen, "3a2b", "8h2b+")).toBe("△同銀");
  });

  it("keeps the square when the previous move went elsewhere", () => {
    const sfen =
      "lnsgkgsnl/1r5+B1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/7R1/LNSGKGSNL w B 1";
    expect(notation(sfen, "3a2b", "7g7f")).toBe("△2二銀");
  });

  it("keeps the direction modifier after 同", () => {
    // White has just dropped a pawn on 5八; both golds can take it.
    expect(notation("4k4/9/9/9/9/9/9/4p4/3GKG3 b - 1", "6i5h", "P*5h")).toBe(
      "▲同金左",
    );
  });
});

describe("telling apart pieces of the same kind (JSA rules)", () => {
  it("marks golds by side with 左 and 右", () => {
    const sfen = "4k4/9/9/9/9/9/9/9/3GKG3 b - 1";
    expect(notation(sfen, "6i5h")).toBe("▲5八金左");
    expect(notation(sfen, "4i5h")).toBe("▲5八金右");
  });

  it("marks a gold moving straight up with 直", () => {
    const sfen = "4k4/9/9/9/9/9/9/9/3GG2K1 b - 1";
    expect(notation(sfen, "5i5h")).toBe("▲5八金直");
    expect(notation(sfen, "6i5h")).toBe("▲5八金左");
  });

  it("marks golds by movement with 上, 引 and 寄", () => {
    const upOrBack = "k8/9/5G3/9/4G4/9/9/9/8K b - 1";
    expect(notation(upOrBack, "5e4d")).toBe("▲4四金上");
    expect(notation(upOrBack, "4c4d")).toBe("▲4四金引");

    const sideways = "k8/9/9/6G2/4G4/9/9/9/8K b - 1";
    expect(notation(sideways, "3d4d")).toBe("▲4四金寄");
    expect(notation(sideways, "5e4d")).toBe("▲4四金上");
  });

  it("marks silvers by movement, before 不成", () => {
    const sfen = "k8/9/6S2/9/4S4/9/9/9/8K b - 1";
    expect(notation(sfen, "5e4d")).toBe("▲4四銀上");
    expect(notation(sfen, "3c4d")).toBe("▲4四銀引不成");
  });

  it("marks a silver moving straight up with 直", () => {
    const sfen = "k8/9/9/9/4SS3/9/9/9/8K b - 1";
    expect(notation(sfen, "4e4d")).toBe("▲4四銀直");
    expect(notation(sfen, "5e4d")).toBe("▲4四銀左");
  });

  it("marks dragons with 左 and 右 when they move the same way", () => {
    const sfen = "4k4/+R7+R/9/9/9/9/9/9/K8 b - 1";
    expect(notation(sfen, "9b5b")).toBe("▲5二竜左");
    expect(notation(sfen, "1b5b")).toBe("▲5二竜右");
  });

  it("marks dragons by movement when that tells them apart", () => {
    const sfen = "4k4/+R8/9/9/9/9/9/9/4+R3K b - 1";
    expect(notation(sfen, "5i5b")).toBe("▲5二竜上");
    expect(notation(sfen, "9b5b")).toBe("▲5二竜寄");
  });

  it("never marks a dragon 直, using 左 or 右 instead", () => {
    const sfen = "k8/9/9/9/9/5+R3/9/9/4+R3K b - 1";
    expect(notation(sfen, "5i5e")).toBe("▲5五竜左");
    expect(notation(sfen, "4f5e")).toBe("▲5五竜右");
  });

  it("marks horses with 左 and 右", () => {
    const sfen = "+B7+B/9/9/9/9/9/9/9/4K3k b - 1";
    expect(notation(sfen, "1a5e")).toBe("▲5五馬右");
    expect(notation(sfen, "9a5e")).toBe("▲5五馬左");
  });

  it("takes left and right from white's own point of view", () => {
    const sfen = "3g1g3/9/9/9/9/9/9/9/K7k w - 1";
    expect(notation(sfen, "4a5b")).toBe("△5二金左");
    expect(notation(sfen, "6a5b")).toBe("△5二金右");
  });

  it("marks white golds by movement from white's point of view", () => {
    const upOrBack = "k8/9/9/9/4g4/9/3g5/9/8K w - 1";
    expect(notation(upOrBack, "5e6f")).toBe("△6六金上");
    expect(notation(upOrBack, "6g6f")).toBe("△6六金引");

    const sideways = "k8/9/9/9/4g4/2g6/9/9/8K w - 1";
    expect(notation(sideways, "7f6f")).toBe("△6六金寄");
  });

  it("marks a white gold moving straight toward black with 直", () => {
    const sfen = "1k2gg3/9/9/9/9/9/9/9/4K4 w - 1";
    expect(notation(sfen, "5a5b")).toBe("△5二金直");
    expect(notation(sfen, "4a5b")).toBe("△5二金左");
  });

  it("marks white dragons from white's point of view", () => {
    const byMovement = "k3+r4/9/9/9/9/9/9/8+r/4K4 w - 1";
    expect(notation(byMovement, "5a5h")).toBe("△5八竜上");
    expect(notation(byMovement, "1h5h")).toBe("△5八竜寄");

    const bySide = "k3+r4/9/9/3+r5/9/9/9/9/8K w - 1";
    expect(notation(bySide, "5a5e")).toBe("△5五竜左");
    expect(notation(bySide, "6d5e")).toBe("△5五竜右");
  });

  it("adds nothing when only one piece of the kind can reach the square", () => {
    // The other gold is a promoted silver, a different kind.
    expect(notation("4k4/9/9/9/9/9/9/9/3+SKG3 b - 1", "4i5h")).toBe("▲5八金");
  });

  it("ignores a piece of the kind that is pinned and so cannot move there", () => {
    // The gold on 4九 is pinned to the king by the rook on 1九.
    expect(notation("4k4/9/9/9/9/9/9/9/3GKG2r b - 1", "6i5h")).toBe("▲5八金");
  });
});
