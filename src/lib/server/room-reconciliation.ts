import { randomInt } from "node:crypto";
import type { ServerState } from "@/types";
import { findUnrevealedCardId } from "@/lib/game-helper";
import { recoveryOf } from "@/lib/room-recovery";
import { applyGameAction, settleIfOverdue, type GameAction, type GameExecutionContext, type GameEngineDeps } from "./game-engine";
import { ConflictError, RoomSeatUnavailableError } from "./errors";
import { hasConnectedOwner, recordOwnerHeartbeat, reconcileRecovery } from "./recovery-state";
import { toPublicState } from "./public-state";
import { chooseBotReveal, type BotRevealIntent } from "./multiplayer-bot";
import { clearExpiredReactions } from "./reactions";

export const BOT_REVEAL_DELAY_MS = 1000;

interface ReconciliationDeps {
  engineDeps?: GameEngineDeps;
  randomIndex?: (exclusiveMaximum: number) => number;
}

export type RoomReconciliationOptions = ReconciliationDeps & (
  | { kind: "poll" }
  /** Trusted chat-only context derivation, pinned under WATCH on the first attempt. */
  | { kind: "chat"; action: Extract<GameAction, { type: "chat" }> }
  | { kind: "action"; action: GameAction; context: GameExecutionContext }
);

interface BotGuard {
  actorId: string;
  roundNumber: number;
  controlRevision: number;
  dueAt: number;
  action: BotRevealIntent;
  selectedCardId: string;
}

function activeKey(state: ServerState): string {
  const player = state.players.find(player => player.isPlaying);
  const recovery = player && recoveryOf(player);
  return JSON.stringify([state.roundNumber ?? 1, player?.id, recovery?.controller, recovery?.controlRevision, recovery?.excluded]);
}

function withoutDeadline(state: ServerState): ServerState {
  if (state.botDueAt === undefined) return state;
  const next = { ...state };
  delete next.botDueAt;
  return next;
}

function concreteTarget(state: ServerState, action: BotRevealIntent): string | undefined {
  if (action.type === "reveal-public") {
    return state.publicCards?.find(card => card.id === action.cardId && !card.isRevealed)?.id;
  }
  return findUnrevealedCardId(state.players.find(player => player.id === action.targetPlayerId)?.hand, action.minMax);
}

/** One-shot helper. For WATCH retries, create and reuse one request-scoped closure instead. */
export function reconcileRoom(state: ServerState, ownerId: string, now: number, options: RoomReconciliationOptions): ServerState {
  return createRoomReconciler(ownerId, now, options)(state);
}

/**
 * Construct ONCE per authenticated request, outside repository.updateGame.
 * Its only mutable state pins retry preconditions; no room or reveal history
 * survives the request. Structural transition signature avoids a repository cycle.
 */
export function createRoomReconciler(ownerId: string, now: number, options: RoomReconciliationOptions): (state: ServerState) => ServerState {
  if ((options.kind === "chat" && options.action.type !== "chat") ||
      (options.kind === "action" && !options.context)) {
    throw new ConflictError("Displayed game context is required. Refresh the room.");
  }
  let firstAttempt = true;
  let chatContext: GameExecutionContext | undefined;
  let botGuard: BotGuard | undefined;
  let humanGuard: { activeKey: string; selectedCardId?: string } | undefined;
  return state => {
    const first = firstAttempt;
    firstAttempt = false;
    const owner = state.players.find(player => player.id === ownerId);
    if (!owner || recoveryOf(owner).excluded) throw new RoomSeatUnavailableError();
    if (options.kind === "chat") {
      chatContext ??= { kind: "human", roundNumber: state.roundNumber ?? 1, controlRevision: recoveryOf(owner).controlRevision };
    }
    const previousActive = activeKey(state);
    let next = recordOwnerHeartbeat(clearExpiredReactions(state, now), ownerId, now);
    next = reconcileRecovery(settleIfOverdue(next, ownerId, now), now);
    if (activeKey(next) !== previousActive || next.gameStage !== "stage:in-game" || next.gameSubStage !== "sub:playing") {
      next = withoutDeadline(next);
    }

    if (options.kind !== "poll") {
      let action = options.action;
      if (action.type === "reveal-public" || action.type === "reveal-player") {
        humanGuard ??= {
          activeKey: activeKey(next),
          selectedCardId: action.type === "reveal-player" && action.selectedCardId !== undefined
            ? action.selectedCardId : concreteTarget(next, action),
        };
        if (humanGuard.activeKey !== activeKey(next)) throw new ConflictError("The active turn changed. Refresh the room.");
        if (action.type === "reveal-player") action = { ...action, selectedCardId: humanGuard.selectedCardId };
      }
      const beforeAction = activeKey(next);
      const context = options.kind === "chat" ? chatContext! : options.context;
      next = reconcileRecovery(applyGameAction(next, action, ownerId, now, options.engineDeps, context), now);
      return activeKey(next) !== beforeAction || next.gameStage !== "stage:in-game" || next.gameSubStage !== "sub:playing"
        ? withoutDeadline(next) : next;
    }

    const actor = next.players.find(player => player.isPlaying);
    if (next.gameStage !== "stage:in-game" || next.gameSubStage !== "sub:playing" ||
        !actor || recoveryOf(actor).controller !== "bot" || recoveryOf(actor).excluded) return withoutDeadline(next);
    // An original bot-seat owner with a live heartbeat is a human observer too.
    if (!hasConnectedOwner(next, now)) return withoutDeadline(next);
    const view = toPublicState(next, actor.id, now);
    if (!chooseBotReveal(view, () => 0)) return withoutDeadline(next);
    if (next.botDueAt === undefined) return { ...next, botDueAt: now + BOT_REVEAL_DELAY_MS };
    if (next.botDueAt > now) return next;

    if (first) {
      const action = chooseBotReveal(view, options.randomIndex ?? (maximum => randomInt(maximum)));
      const selectedCardId = action && concreteTarget(next, action);
      if (action && selectedCardId) botGuard = {
        actorId: actor.id, roundNumber: next.roundNumber ?? 1,
        controlRevision: recoveryOf(actor).controlRevision, dueAt: next.botDueAt,
        action, selectedCardId,
      };
    }
    if (!botGuard || botGuard.actorId !== actor.id || botGuard.roundNumber !== (next.roundNumber ?? 1) ||
        botGuard.controlRevision !== recoveryOf(actor).controlRevision || botGuard.dueAt !== next.botDueAt ||
        concreteTarget(next, botGuard.action) !== botGuard.selectedCardId) return next;

    const action = botGuard.action.type === "reveal-player"
      ? { ...botGuard.action, selectedCardId: botGuard.selectedCardId } : botGuard.action;
    next = applyGameAction(next, action, actor.id, now, options.engineDeps, {
      kind: "bot", roundNumber: botGuard.roundNumber, controlRevision: botGuard.controlRevision,
    });
    next = reconcileRecovery(next, now);
    next = withoutDeadline(next);
    if (next.gameStage === "stage:in-game" && next.gameSubStage === "sub:playing" &&
        activeKey(next) === activeKey(state) && chooseBotReveal(toPublicState(next, actor.id, now), () => 0)) {
      next = { ...next, botDueAt: now + BOT_REVEAL_DELAY_MS };
    }
    return next;
  };
}
