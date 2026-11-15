import type { ServerState } from "@/types";
import { isReactionKind, REACTION_DURATION_MS, type ReactionKind } from "@/lib/reactions";
import { recoveryOf, type ControlPrecondition } from "@/lib/room-recovery";
import { ApiError, BadRequestError, ConflictError, ForbiddenError, RoomSeatUnavailableError } from "./errors";
import { isConnected } from "./lobby-state";
import { recordOwnerHeartbeat } from "./recovery-state";

export class ReactionCooldownError extends ApiError {
  readonly retryAfterSeconds: number;

  constructor(remaining: number) {
    super(429, "Please wait before reacting again.");
    this.name = "ReactionCooldownError";
    this.retryAfterSeconds = Math.max(1, Math.min(Number.MAX_SAFE_INTEGER,
      Number.isFinite(remaining) ? Math.ceil(remaining / 1000) : 1));
  }
}

/** Bounded slot cleanup only: never reconcile gameplay or keep a reaction log. */
export function clearExpiredReactions(state: ServerState, now: number): ServerState {
  const players = state.players.map(player => {
    if (!player.reaction || player.reaction.expiresAt > now) return player;
    const next = { ...player };
    delete next.reaction;
    return next;
  });
  return players.some((player, index) => player !== state.players[index]) ? { ...state, players } : state;
}

/** Dedicated social transition. Authority is checked before heartbeat or cleanup. */
export function applyReaction(
  state: ServerState,
  kind: ReactionKind,
  actorId: string,
  expected: ControlPrecondition,
  now: number,
  generateId: () => string,
): ServerState {
  const actor = state.players.find(player => player.id === actorId);
  if (!actor || recoveryOf(actor).excluded) throw new RoomSeatUnavailableError();
  const recovery = recoveryOf(actor);
  if (!Number.isSafeInteger(expected.roundNumber) || expected.roundNumber < 1 ||
      !Number.isSafeInteger(expected.controlRevision) || expected.controlRevision < 0 ||
      expected.roundNumber !== (state.roundNumber ?? 1) || expected.controlRevision !== recovery.controlRevision) {
    throw new ConflictError("Seat control changed. Refresh the room.");
  }
  if (recovery.controller !== "human") throw new ForbiddenError("Only human-controlled seats can react");
  if (!["stage:lobby", "stage:in-game", "stage:game-over"].includes(state.gameStage)) {
    throw new ConflictError("Reactions are unavailable in this stage");
  }
  if (!isReactionKind(kind)) throw new BadRequestError("Unknown reaction");
  if (!Number.isSafeInteger(now) || now < 0 || now > Number.MAX_SAFE_INTEGER - REACTION_DURATION_MS) {
    throw new RangeError("Reaction deadline exceeds safe timestamp range");
  }
  if (actor.lastSeenAt !== undefined && actor.lastSeenAt > now) {
    throw new ForbiddenError("Seat presence is not current");
  }
  if (actor.reaction && actor.reaction.expiresAt > now) {
    throw new ReactionCooldownError(actor.reaction.expiresAt - now);
  }
  const id = generateId();
  if (typeof id !== "string" || !/^[a-f0-9]{24}$/.test(id)) throw new TypeError("Invalid reaction id");
  const present = recordOwnerHeartbeat(state, actorId, now);
  const owner = present.players.find(player => player.id === actorId)!;
  if (!isConnected(owner, now, present.recoveryInitializedAt)) throw new ForbiddenError("Seat is disconnected");
  const next = clearExpiredReactions(present, now);
  return {
    ...next,
    players: next.players.map(player => player.id === actorId
      ? { ...player, reaction: { id, kind, expiresAt: now + REACTION_DURATION_MS } } : player),
  };
}
