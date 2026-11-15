import type { PublicGameState } from "@/types";

/** A slow poll/action must not put a completed round back over a fresh deal. */
export function acceptConfirmedState(current: PublicGameState | undefined, incoming: PublicGameState): PublicGameState {
  if (!current || current.gameId !== incoming.gameId) return incoming;
  const oldRound = current.roundNumber ?? 1, nextRound = incoming.roundNumber ?? 1;
  if (nextRound < oldRound) return current;
  const stages: Record<string, number> = { "stage:lobby": 0, "stage:in-game": 1, "stage:game-over": 2 };
  if (nextRound === oldRound && (stages[incoming.gameStage] ?? 0) < (stages[current.gameStage] ?? 0)) return current;
  if (current.revision !== undefined && (incoming.revision === undefined || incoming.revision < current.revision)) return current;
  if (incoming.revision === current.revision && current.serverNow !== undefined &&
      (incoming.serverNow === undefined || incoming.serverNow < current.serverNow)) return current;
  return incoming;
}
