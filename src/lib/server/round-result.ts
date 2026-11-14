import type { ServerState } from "@/types";
import { winningReason } from "@/lib/round-result";

/** Called inside a room transaction; the current result is the exact-once marker. */
export function finalizeRoundResult(state: ServerState): ServerState {
  if (state.gameStage !== "stage:game-over" || state.roundResult) return state;
  const winner = state.players.find(player => player.isWinner && winningReason(player.collection));
  if (!winner) return state;
  const wins = (winner.wins ?? 0) + 1;
  if (!Number.isSafeInteger(wins)) throw new Error("Room win counter exhausted");
  const next = structuredClone(state);
  next.roundNumber ??= 1;
  next.roundResult = { roundNumber: next.roundNumber, winnerId: winner.id, reason: winningReason(winner.collection)! };
  for (const player of next.players) {
    player.wins = player.id === winner.id ? wins : (player.wins ?? 0);
    player.rematchReady = false;
  }
  return next;
}
