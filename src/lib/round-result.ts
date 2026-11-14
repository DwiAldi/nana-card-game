import { sum7Pairs } from "./rules";

export type WinningReason = "three-sets" | "sevens" | "sum-seven";
export interface RoundResult {
  roundNumber: number;
  winnerId: string;
  reason: WinningReason;
}

/** Same winning-condition precedence as the authoritative game helper. */
export function winningReason(collection: readonly { number?: number }[]): WinningReason | null {
  if (collection.length === 9) return "three-sets";
  if (collection.some(card => card.number === 7)) return "sevens";
  if (collection.length === 6 && sum7Pairs.some(pair => pair.every(number => collection.some(card => card.number === number)))) return "sum-seven";
  return null;
}

export const winningReasonText: Record<WinningReason, string> = {
  "three-sets": "Collected three complete sets.",
  sevens: "Collected a set of 7s.",
  "sum-seven": "Collected two sets whose numbers add up to 7.",
};
