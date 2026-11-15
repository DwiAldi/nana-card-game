import type { Player, ServerState } from "@/types";
import { reconnectGraceEndsAt, recoveryOf } from "@/lib/room-recovery";
import { RoomSeatUnavailableError } from "./errors";
import { isConnected, LOBBY_HEARTBEAT_MS, presenceBaseline } from "./lobby-state";

export function graceEndsAt(state: ServerState, player: Player): number {
  // Validate individual inputs too: Math.max must not conceal corrupt timestamps.
  reconnectGraceEndsAt(player.lastSeenAt ?? 0);
  reconnectGraceEndsAt(state.recoveryInitializedAt ?? 0);
  return reconnectGraceEndsAt(presenceBaseline(player, state.recoveryInitializedAt));
}

function validateObservation(state: ServerState, now: number): void {
  reconnectGraceEndsAt(now);
  for (const player of state.players) graceEndsAt(state, player);
}

/** First upgraded observation gives legacy rooms one grace window, never a rolling one. */
export function initializeRecovery(state: ServerState, now: number): ServerState {
  validateObservation(state, now);
  if (state.recoveryInitializedAt !== undefined) return state;
  return {
    ...state,
    recoveryInitializedAt: now,
    players: state.players.map(player => ({ ...player, recovery: recoveryOf(player) })),
  };
}

export function recordOwnerHeartbeat(state: ServerState, ownerId: string, now: number): ServerState {
  const owner = state.players.find(player => player.id === ownerId);
  if (!owner || recoveryOf(owner).excluded) throw new RoomSeatUnavailableError();
  const next = initializeRecovery(state, now);
  // A backwards clock must not turn a future heartbeat into fresh presence.
  if (owner.lastSeenAt !== undefined && owner.lastSeenAt > now) return next;
  if (isConnected(owner, now, next.recoveryInitializedAt) &&
      owner.lastSeenAt !== undefined && now - owner.lastSeenAt < LOBBY_HEARTBEAT_MS) return next;
  return {
    ...next,
    players: next.players.map(player => player.id === ownerId ? { ...player, lastSeenAt: now } : player),
  };
}

/** Counts live original owners, even while their seats are bot-controlled. */
export function hasConnectedOwner(state: ServerState, now: number): boolean {
  validateObservation(state, now);
  return state.players.some(player => !recoveryOf(player).excluded &&
    isConnected(player, now, state.recoveryInitializedAt));
}

export function isSafeHandback(state: ServerState): boolean {
  if (state.gameStage === "stage:game-over") return true;
  return state.gameStage === "stage:in-game" && state.gameSubStage === "sub:playing" &&
    !state.publicCards?.some(card => card.isRevealed) &&
    !state.players.some(player => player.hand.some(card => card.isRevealed));
}

export function nextControlRevision(state: ServerState): number {
  const revision = state.revision ?? 0;
  if (!Number.isSafeInteger(revision) || revision < 0 || revision === Number.MAX_SAFE_INTEGER) {
    throw new RangeError("Controller revision exceeds safe integer range");
  }
  return revision + 1;
}

/** Pure reconciliation only; the repository will commit the next room revision. */
export function reconcileRecovery(state: ServerState, now: number): ServerState {
  let next = initializeRecovery(state, now);
  const safe = isSafeHandback(next);
  let clearBotDueAt = false;
  const players = next.players.map(player => {
    const recovery = recoveryOf(player);
    if (recovery.controller !== "bot" || !recovery.returnRequested) return player;
    if (recovery.excluded || !isConnected(player, now, next.recoveryInitializedAt)) {
      return { ...player, recovery: { ...recovery, returnRequested: false } };
    }
    if (!safe) return player;
    if (player.isPlaying) clearBotDueAt = true;
    const returned = {
      ...player,
      rematchReady: false,
      recovery: { ...recovery, controller: "human" as const, controlRevision: nextControlRevision(next), returnRequested: false },
    };
    delete returned.reaction;
    return returned;
  });
  if (players.some((player, index) => player !== next.players[index])) next = { ...next, players };
  if (clearBotDueAt) {
    next = { ...next };
    delete next.botDueAt;
  }

  // Handbacks above can make an owner eligible for this very election.
  const host = next.players.find(player => player.isHost);
  if (!host || now < graceEndsAt(next, host)) return next;
  const eligible = next.players.filter(player => player.id !== host.id &&
    recoveryOf(player).controller === "human" && !recoveryOf(player).excluded &&
    isConnected(player, now, next.recoveryInitializedAt)).sort((a, b) => a.seat - b.seat);
  const successor = eligible.find(player => player.seat > host.seat) ?? eligible[0];
  if (!successor) return next;
  return {
    ...next,
    players: next.players.map(player => ({ ...player, isHost: player.id === successor.id })),
  };
}
