import { describe, expect, it } from "vitest";
import { applyMove, createInitialPosition } from "./position";
import { repetitionOutcome } from "./repetition";
import { parseSfen, usiToMove } from "./sfen";
import type { MoveRecord, Position } from "./types";

function play(
  start: Position,
  usiMoves: string[],
): { records: MoveRecord[]; position: Position } {
  const records: MoveRecord[] = [];
  let position = start;
  for (const usi of usiMoves) {
    const move = usiToMove(usi);
    records.push({ usi, move, positionBefore: position });
    position = applyMove(position, move);
  }
  return { records, position };
}

function outcomeAfter(start: Position, usiMoves: string[]) {
  const { records, position } = play(start, usiMoves);
  return repetitionOutcome(records, position);
}

const KING_SHUFFLE = ["5i5h", "5a5b", "5h5i", "5b5a"];

// The black rook checks from 3一 and 3二 in turn while the white king steps
// between 1一 and 1二.
const BLACK_CHECKS = parseSfen("8k/6R2/9/9/9/9/9/9/K8 b - 1");
const BLACK_CHECK_CYCLE = ["3b3a", "1a1b", "3a3b", "1b1a"];

// The same cycle rotated: the white rook checks the black king.
const WHITE_CHECKS = parseSfen("8k/9/9/9/9/9/9/2r6/K8 w - 1");
const WHITE_CHECK_CYCLE = ["7h7i", "9i9h", "7i7h", "9h9i"];

describe("repetitionOutcome", () => {
  it("is a draw when the same position occurs for the fourth time", () => {
    const moves = [...KING_SHUFFLE, ...KING_SHUFFLE, ...KING_SHUFFLE];
    expect(outcomeAfter(createInitialPosition(), moves)).toEqual({
      kind: "draw",
    });
  });

  it("lets play go on after the third occurrence", () => {
    const moves = [...KING_SHUFFLE, ...KING_SHUFFLE];
    expect(outcomeAfter(createInitialPosition(), moves)).toBeNull();
  });

  it("lets play go on until the fourth occurrence is complete", () => {
    const moves = [...KING_SHUFFLE, ...KING_SHUFFLE, ...KING_SHUFFLE];
    expect(
      outcomeAfter(createInitialPosition(), moves.slice(0, -1)),
    ).toBeNull();
  });

  it("makes black lose when every black move in the cycle gave check", () => {
    const moves = [
      ...BLACK_CHECK_CYCLE,
      ...BLACK_CHECK_CYCLE,
      ...BLACK_CHECK_CYCLE,
    ];
    expect(outcomeAfter(BLACK_CHECKS, moves)).toEqual({
      kind: "perpetualCheck",
      loser: "black",
    });
  });

  it("makes white lose when every white move in the cycle gave check", () => {
    const moves = [
      ...WHITE_CHECK_CYCLE,
      ...WHITE_CHECK_CYCLE,
      ...WHITE_CHECK_CYCLE,
    ];
    expect(outcomeAfter(WHITE_CHECKS, moves)).toEqual({
      kind: "perpetualCheck",
      loser: "white",
    });
  });

  it("is a plain draw when the checks began only during the repetition", () => {
    // Two quiet cycles (the rook steps to 4二 and back while the king visits
    // 2一) come first, then one cycle of checks completes the fourth
    // occurrence. Only the last cycle is all checks, so it stays a draw.
    const quiet = ["3b4b", "1a2a", "4b3b", "2a1a"];
    expect(
      outcomeAfter(BLACK_CHECKS, [...quiet, ...quiet, ...BLACK_CHECK_CYCLE]),
    ).toEqual({ kind: "draw" });
  });

  it("is a plain draw when both sides checked with every move", () => {
    // Both rooks shuttle along the enemy king's rank, so every move checks.
    // Both kings stay in check, which legal play can't produce in so short a
    // line; repetitionOutcome only compares positions and checks, so a
    // structural cycle is enough to pin down this rule.
    const start = parseSfen("6R1k/9/9/9/9/9/9/9/K1r6 b - 1");
    const cycle = ["3a4a", "7i6i", "4a3a", "6i7i"];
    expect(outcomeAfter(start, [...cycle, ...cycle, ...cycle])).toEqual({
      kind: "draw",
    });
  });
});
