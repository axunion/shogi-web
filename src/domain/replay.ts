import { generateLegalMoves } from "./moves";
import { applyMove, createInitialPosition } from "./position";
import { moveToUsi, usiToMove } from "./sfen";
import type { Move, MoveRecord, Position } from "./types";

/** Parses a USI move token. Returns null unless it is legal in `position`. */
export function parseLegalUsiMove(
  position: Position,
  usi: string,
): Move | null {
  const move = usiToMove(usi);
  const source = move.kind === "move" ? move.from : move.piece;
  return (
    generateLegalMoves(position, source).find(
      // usiToMove reads only the leading characters, so the token must be
      // exactly how a legal move is written.
      (candidate) => moveToUsi(candidate) === usi,
    ) ?? null
  );
}

/** Replays USI moves from the initial position. Returns null on any illegal move. */
export function replayUsiMoves(
  usiMoves: string[],
): { position: Position; records: MoveRecord[] } | null {
  let position = createInitialPosition();
  const records: MoveRecord[] = [];

  for (const usi of usiMoves) {
    const move = parseLegalUsiMove(position, usi);
    if (!move) return null;

    const positionBefore = position;
    position = applyMove(position, move);
    records.push({ usi, move, positionBefore });
  }

  return { position, records };
}
