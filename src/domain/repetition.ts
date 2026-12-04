import { isInCheck } from "./position";
import { positionToSfen } from "./sfen";
import type { Color, MoveRecord, Position } from "./types";

export type RepetitionOutcome =
  | { kind: "draw" }
  | { kind: "perpetualCheck"; loser: Color };

const REPETITION_LIMIT = 4;

// Board, side to move, and hands; the move number differs between repeats.
function positionKey(position: Position): string {
  return positionToSfen(position).split(" ").slice(0, 3).join(" ");
}

/**
 * Sennichite: the game ends when the current position (board, hands, side to
 * move) occurs for the fourth time. It's a draw, unless one side gave check
 * with every move it made since the first of those four occurrences — then
 * that side loses (perpetual check).
 */
export function repetitionOutcome(
  records: MoveRecord[],
  position: Position,
): RepetitionOutcome | null {
  const positions = [
    ...records.map((record) => record.positionBefore),
    position,
  ];
  const key = positionKey(position);
  const occurrences = positions
    .map((candidate, index) => (positionKey(candidate) === key ? index : -1))
    .filter((index) => index >= 0);
  if (occurrences.length < REPETITION_LIMIT) return null;

  // Each position after the first occurrence was reached by one side's move;
  // that move gave check if the side now to move is in check.
  const since = positions.slice(
    occurrences[occurrences.length - REPETITION_LIMIT] + 1,
  );
  const checkedEveryMove = (checker: Color): boolean =>
    since
      .filter((after) => after.sideToMove !== checker)
      .every((after) => isInCheck(after, after.sideToMove));

  const blackChecked = checkedEveryMove("black");
  const whiteChecked = checkedEveryMove("white");
  // Both sides checking throughout (counter-checks) favours neither side.
  if (blackChecked === whiteChecked) return { kind: "draw" };
  return { kind: "perpetualCheck", loser: blackChecked ? "black" : "white" };
}
