import type { ServerState } from "@/types";
import { recoveryOf, type ControlPrecondition } from "@/lib/room-recovery";
import { ConflictError, ForbiddenError, RoomSeatUnavailableError } from "./errors";
import { isConnected } from "./lobby-state";
import { graceEndsAt, initializeRecovery, nextControlRevision, reconcileRecovery } from "./recovery-state";

export type RecoveryIntent =
  | { type: "substitute-bot"; targetPlayerId: string; targetControlRevision: number }
  | { type: "request-control" }
  | { type: "remove-seat"; targetPlayerId: string; targetControlRevision: number };

export function applyRecoveryAction(
  state: ServerState,
  intent: RecoveryIntent,
  actorId: string,
  expected: ControlPrecondition,
  now: number,
): ServerState {
  const actor = state.players.find(player => player.id === actorId);
  if (!actor || recoveryOf(actor).excluded) throw new RoomSeatUnavailableError();
  if (!Number.isSafeInteger(expected.roundNumber) || expected.roundNumber < 1 ||
      !Number.isSafeInteger(expected.controlRevision) || expected.controlRevision < 0 ||
      expected.roundNumber !== (state.roundNumber ?? 1) ||
      expected.controlRevision !== recoveryOf(actor).controlRevision) {
    throw new ConflictError("Seat control changed. Refresh the room.");
  }
  // Check the displayed tokens before reconciliation can hand an actor back.
  const initialized = initializeRecovery(state, now);
  if (intent.type === "request-control") {
    if (recoveryOf(actor).controller !== "bot") throw new ConflictError("Seat is already human-controlled");
    return reconcileRecovery({
      ...initialized,
      players: initialized.players.map(player => player.id === actorId
        ? { ...player, recovery: { ...recoveryOf(player), returnRequested: true } } : player),
    }, now);
  }

  const next = reconcileRecovery(initialized, now);
  const currentActor = next.players.find(player => player.id === actorId)!;
  if (!currentActor.isHost || recoveryOf(currentActor).controller !== "human" ||
      recoveryOf(currentActor).controlRevision !== expected.controlRevision ||
      !isConnected(currentActor, now, next.recoveryInitializedAt)) {
    throw new ForbiddenError("Only the connected human host can manage seats");
  }
  const target = next.players.find(player => player.id === intent.targetPlayerId);
  if (!target || recoveryOf(target).excluded) throw new ConflictError("Target seat is unavailable. Refresh the room.");
  if (!Number.isSafeInteger(intent.targetControlRevision) || intent.targetControlRevision < 0 ||
      intent.targetControlRevision !== recoveryOf(target).controlRevision) {
    throw new ConflictError("Seat control changed. Refresh the room.");
  }
  if (target.isHost || isConnected(target, now, next.recoveryInitializedAt) || now < graceEndsAt(next, target)) {
    throw new ConflictError("Seat is not eligible for recovery");
  }
  if (intent.type === "substitute-bot") {
    if ((next.gameStage !== "stage:in-game" && next.gameStage !== "stage:game-over") ||
        recoveryOf(target).controller !== "human") throw new ConflictError("Seat cannot be substituted now");
    const result: ServerState = {
      ...next,
      players: next.players.map(player => {
        if (player.id !== target.id) return player;
        const substituted = {
          ...player, recovery: { ...recoveryOf(player), controller: "bot" as const, controlRevision: nextControlRevision(next), returnRequested: false },
        };
        delete substituted.reaction;
        return substituted;
      }),
    };
    if (target.isPlaying) delete result.botDueAt;
    return result;
  }
  if (next.gameStage !== "stage:lobby" && next.gameStage !== "stage:game-over") {
    throw new ConflictError("Seats may only be removed in the lobby or results");
  }
  if (next.gameStage === "stage:lobby") {
    return { ...next, players: next.players.filter(player => player.id !== target.id) };
  }
  return {
    ...next,
    players: next.players.map(player => {
      if (player.id !== target.id) return player;
      const excluded = {
        ...player, isReady: false, rematchReady: false,
        recovery: { ...recoveryOf(player), excluded: true, returnRequested: false, controlRevision: nextControlRevision(next) },
      };
      delete excluded.reaction;
      return excluded;
    }),
  };
}
