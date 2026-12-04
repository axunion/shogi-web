import {
  canPromote,
  generateLegalMoves,
  sameSquare,
  squareFromIndex,
} from "./moves";
import { squareIndex } from "./sfen";
import type { Color, Move, Piece, PieceType, Position, Square } from "./types";

export const RANK_KANJI = [
  "一",
  "二",
  "三",
  "四",
  "五",
  "六",
  "七",
  "八",
  "九",
];

export function colorLabel(color: Color): string {
  return color === "black" ? "先手" : "後手";
}

export function colorSymbol(color: Color): string {
  return color === "black" ? "☗" : "☖";
}

// Kifu piece names — a separate table from the board's 1-character labels
// (theme/textTheme.ts), e.g. +R is "竜" here but "龍" on the board.
const PIECE_NAMES: Record<Exclude<PieceType, "K">, string> = {
  R: "飛",
  B: "角",
  G: "金",
  S: "銀",
  N: "桂",
  L: "香",
  P: "歩",
  "+R": "竜",
  "+B": "馬",
  "+S": "成銀",
  "+N": "成桂",
  "+L": "成香",
  "+P": "と",
};

function pieceName(piece: Piece): string {
  if (piece.type === "K") return piece.color === "black" ? "王" : "玉";
  return PIECE_NAMES[piece.type];
}

// Direction of travel as the mover sees it: [rightward, forward], each -1, 0
// or 1. Black looks toward rank 1, so its right is file 1; white is mirrored.
function travel(from: Square, to: Square, color: Color): [number, number] {
  const sign = color === "black" ? 1 : -1;
  return [
    Math.sign(from.file - to.file) * sign,
    Math.sign(from.rank - to.rank) * sign,
  ];
}

/**
 * JSA rules for telling apart two or more pieces of the same kind that can
 * move to the same square: first by how the piece moves (上/引/寄), then by
 * where it stands (右/左, or 直 for one moving straight forward). A dragon or
 * horse pair never uses 直.
 */
function directionModifier(
  position: Position,
  from: Square,
  to: Square,
  piece: Piece,
): string {
  const others: Square[] = [];
  position.board.forEach((candidate, index) => {
    if (candidate?.type !== piece.type || candidate.color !== piece.color)
      return;
    const square = squareFromIndex(index);
    if (sameSquare(square, from)) return;
    const reaches = generateLegalMoves(position, square).some((move) =>
      sameSquare(move.to, to),
    );
    if (reaches) others.push(square);
  });
  if (others.length === 0) return "";

  const [rightward, forward] = travel(from, to, piece.color);
  const otherTravels = others.map((square) => travel(square, to, piece.color));
  const sameRow = otherTravels.filter(([, v]) => v === forward);
  const sameColumn = otherTravels.filter(([h]) => h === rightward);

  let mark = "";
  if (sameRow.length > 0) {
    if (piece.type === "+R" || piece.type === "+B") {
      const otherRightward = sameRow[0][0];
      const onRight =
        rightward === -1 || (rightward === 0 && otherRightward === 1);
      mark += onRight ? "右" : "左";
    } else if (rightward === 0) {
      return "直";
    } else {
      // Moving rightward means coming from the left.
      mark += rightward === 1 ? "左" : "右";
    }
  }
  if (sameColumn.length > 0 || sameRow.length === 0) {
    mark += forward === 1 ? "上" : forward === 0 ? "寄" : "引";
  }
  return mark;
}

/**
 * Formats a move in Japanese kifu notation, e.g. "▲7六歩", "△2二角成",
 * "▲5五歩打", "△同銀", "▲5八金右". Pass the previous move to get 同 for a
 * move to the square it went to.
 */
export function formatMove(
  positionBefore: Position,
  move: Move,
  previousMove?: Move | null,
): string {
  const color = positionBefore.sideToMove;
  const turnSymbol = color === "black" ? "▲" : "△";
  const squareStr =
    previousMove && sameSquare(previousMove.to, move.to)
      ? "同"
      : `${move.to.file}${RANK_KANJI[move.to.rank - 1]}`;

  if (move.kind === "drop") {
    const piece: Piece = { type: move.piece, color };
    return `${turnSymbol}${squareStr}${pieceName(piece)}打`;
  }

  const movedPiece =
    positionBefore.board[squareIndex(move.from.file, move.from.rank)];
  if (!movedPiece) {
    throw new Error(`No piece at ${JSON.stringify(move.from)}`);
  }

  let suffix = "";
  if (move.promote) {
    suffix = "成";
  } else if (canPromote(movedPiece, move.from, move.to)) {
    suffix = "不成";
  }

  const modifier = directionModifier(
    positionBefore,
    move.from,
    move.to,
    movedPiece,
  );
  return `${turnSymbol}${squareStr}${pieceName(movedPiece)}${modifier}${suffix}`;
}
