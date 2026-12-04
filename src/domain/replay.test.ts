import { describe, expect, it } from "vitest";
import { applyMove, createInitialPosition } from "./position";
import { parseLegalUsiMove, replayUsiMoves } from "./replay";
import { positionToSfen, usiToMove } from "./sfen";

describe("replayUsiMoves", () => {
  it("replays a legal move sequence to the expected position", () => {
    const moves = ["7g7f", "3c3d", "2g2f"];
    const result = replayUsiMoves(moves);
    if (!result) throw new Error("expected a result");

    let expected = createInitialPosition();
    for (const usi of moves) {
      expected = applyMove(expected, usiToMove(usi));
    }

    expect(positionToSfen(result.position)).toBe(positionToSfen(expected));
    expect(result.records).toHaveLength(3);
    expect(result.records[0].usi).toBe("7g7f");
    expect(result.records[2].positionBefore).not.toBe(result.position);
  });

  it("returns null when an illegal move is mixed in", () => {
    // 5e5d has no piece to move from the initial position.
    expect(replayUsiMoves(["7g7f", "5e5d"])).toBeNull();
  });

  it("returns null when the game contains a pawn-drop mate", () => {
    // Found by random play: after these moves P*8f mates the white king on 8五.
    const moves =
      "3i4h 6a6b 6i6h 4c4d 2h3h 7c7d 8g8f 3a4b 9i9h 7d7e 8f8e 5c5d 4i5h 1c1d 5i4i 8a7c 7g7f 4a5b 4i3i 5d5e 6h7g 7c8e 4h5i 8e9g 7i7h 6b7b 3g3f 8b8a 8h9g 5a6b 4g4f 7b8b N*7d 6b7b 7d6b+ 7b7c 6b6c 7c7d 6c7c 7d6d 7c6c 6d7d 3i2h 4b4c 6c6d 7d8d 9g7e 8d8e".split(
        " ",
      );
    expect(replayUsiMoves(moves)).not.toBeNull();
    expect(replayUsiMoves([...moves, "P*8f"])).toBeNull();
  });

  it("returns null for a garbled USI token", () => {
    expect(replayUsiMoves(["zzzz"])).toBeNull();
  });

  it("returns the initial position for an empty move list", () => {
    const result = replayUsiMoves([]);
    if (!result) throw new Error("expected a result");
    expect(result.records).toHaveLength(0);
    expect(positionToSfen(result.position)).toBe(
      positionToSfen(createInitialPosition()),
    );
  });
});

describe("parseLegalUsiMove", () => {
  it("returns the move when it is legal in the position", () => {
    expect(parseLegalUsiMove(createInitialPosition(), "7g7f")).toEqual({
      kind: "move",
      from: { file: 7, rank: 7 },
      to: { file: 7, rank: 6 },
      promote: false,
    });
  });

  it("returns null for a move the position doesn't allow", () => {
    expect(parseLegalUsiMove(createInitialPosition(), "5a5c")).toBeNull();
  });

  it("returns null for a promotion outside the promotion zone", () => {
    expect(parseLegalUsiMove(createInitialPosition(), "7g7f+")).toBeNull();
  });

  it("returns null for a drop of a piece not in hand", () => {
    expect(parseLegalUsiMove(createInitialPosition(), "P*5e")).toBeNull();
  });

  it("returns null when a legal move carries trailing characters", () => {
    expect(parseLegalUsiMove(createInitialPosition(), "7g7fx")).toBeNull();
    expect(parseLegalUsiMove(createInitialPosition(), "7g7f-")).toBeNull();
  });

  it("returns null for a garbled token", () => {
    expect(parseLegalUsiMove(createInitialPosition(), "zzzz")).toBeNull();
    expect(parseLegalUsiMove(createInitialPosition(), "")).toBeNull();
  });
});
