import { randomBytes, randomInt } from "node:crypto";
import type { ServerState } from "@/types";
import { findUnrevealedCardId } from "@/lib/game-helper";
import { recoveryOf } from "@/lib/room-recovery";
import { applyGameAction, defaultGameEngineDeps, settleIfOverdue, type GameAction, type GameExecutionContext, type GameEngineDeps } from "./game-engine";
import { ApiError, ConflictError, RoomSeatUnavailableError } from "./errors";
import type { GameTransitionResult } from "./game-repository";
import { expireRevealChoice, syncRevealChoice } from "./reveal-timer";
import { timerRevisionOf, timerSecondsOf } from "@/lib/reveal-timer";
import { hasConnectedOwner, recordOwnerHeartbeat, reconcileRecovery } from "./recovery-state";
import { toPublicState } from "./public-state";
import { chooseBotReveal, type BotRevealIntent } from "./multiplayer-bot";
import { clearExpiredReactions } from "./reactions";
import { activityFingerprint } from "./room-activity";

export const BOT_REVEAL_DELAY_MS = 1000;

interface ReconciliationDeps {
  engineDeps?: GameEngineDeps;
  randomIndex?: (exclusiveMaximum: number) => number;
  makeChoiceId?: () => string;
  /** Displayed authority, not derived from the current server snapshot. */
  timerRevision?: number;
  choiceId?: string;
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
  choiceId?: string;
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
export function reconcileRoom(state: ServerState, ownerId: string, now: number | (() => number), options: RoomReconciliationOptions): ServerState {
  return createRoomReconciler(ownerId, now, options)(state);
}

/**
 * State-only compatibility adapter for direct callers. Atomic timed writes must
 * use createRoomCommand, which retains the TTL envelope and deferred rejection.
 * Reuse one closure for retries; no room or reveal history survives the request.
 */
export function createRoomReconciler(ownerId: string, readNow: number | (() => number), options: RoomReconciliationOptions): (state: ServerState) => ServerState {
  let rejection: ApiError | undefined;
  const transition = createRoomTransition(ownerId, readNow, options, error => { rejection = error; });
  return state => {
    rejection = undefined;
    const result = transition(state);
    if (rejection) throw rejection;
    return "state" in result ? result.state : result;
  };
}

/** Command core: each invocation is one watched attempt and one clock read. */
export function createRoomTransition(
  ownerId: string,
  readNow: number | (() => number),
  options: RoomReconciliationOptions,
  rejectAfterCommit: (error: ApiError) => void,
): (state: ServerState) => GameTransitionResult {
  if ((options.kind === "chat" && options.action.type !== "chat") ||
      (options.kind === "action" && !options.context)) {
    throw new ConflictError("Displayed game context is required. Refresh the room.");
  }
  let firstAttempt = true;
  let chatContext: GameExecutionContext | undefined;
  let botGuard: BotGuard | undefined;
  let humanGuard: { activeKey: string; selectedCardId?: string; choiceId?: string } | undefined;
  const makeId = options.makeChoiceId ?? (() => randomBytes(12).toString("hex"));
  return state => {
    const now = typeof readNow === "function" ? readNow() : readNow;
    const first = firstAttempt;
    firstAttempt = false;
    const owner = state.players.find(player => player.id === ownerId);
    if (!owner || recoveryOf(owner).excluded) throw new RoomSeatUnavailableError();
    if (options.kind === "chat") {
      chatContext ??= { kind: "human", roundNumber: state.roundNumber ?? 1, controlRevision: recoveryOf(owner).controlRevision };
    }
    const previousActive = activeKey(state);
    if (options.kind === "action" && (options.action.type === "reveal-public" || options.action.type === "reveal-player")) {
      const action = options.action;
      humanGuard ??= {
        activeKey: previousActive, choiceId: state.revealChoice?.id,
        selectedCardId: action.type === "reveal-player" && action.selectedCardId !== undefined
          ? action.selectedCardId : concreteTarget(state, action),
      };
    }
    let next = recordOwnerHeartbeat(clearExpiredReactions(state, now), ownerId, now);
    const settled = settleIfOverdue(next, ownerId, now, makeId);
    next = syncRevealChoice(settled, reconcileRecovery(settled, now), now, makeId);
    if (activeKey(next) !== previousActive || next.gameStage !== "stage:in-game" || next.gameSubStage !== "sub:playing") {
      next = withoutDeadline(next);
    }

    const timeout = expireRevealChoice(next, now, makeId);
    // Suppress only timeout/coordination activity, not substantive recovery
    // already reconciled in this attempt. Use the repository's exact policy.
    const timeoutWrite: GameTransitionResult = timeout.expired && activityFingerprint(state) === activityFingerprint(next)
      ? { state: timeout.state, preserveIdleExpiry: true } : timeout.state;
    if (timeout.expired) {
      next = timeout.state;
      if (options.kind === "poll") return timeoutWrite;
      // Chat can still apply independently of the expired turn. Every skipped
      // control intent must report a conflict, never a false success.
      if (options.action.type !== "chat") {
        rejectAfterCommit(new ConflictError("The turn expired. Refresh the room before retrying this action."));
        return timeoutWrite;
      }
    }

    if (options.kind !== "poll") {
      let action = options.action;
      if (action.type === "reveal-public" || action.type === "reveal-player") {
        if (humanGuard!.activeKey !== activeKey(next)) throw new ConflictError("The active turn changed. Refresh the room.");
        if (options.timerRevision !== timerRevisionOf(next)) throw new ConflictError("Timer configuration changed. Refresh the room.");
        if (timerSecondsOf(next) !== 0 && (!options.choiceId || options.choiceId !== next.revealChoice?.id || humanGuard!.choiceId !== next.revealChoice?.id)) {
          throw new ConflictError("Reveal choice changed. Refresh the room.");
        }
        if (action.type === "reveal-player") action = { ...action, selectedCardId: humanGuard!.selectedCardId };
      }
      const beforeAction = activeKey(next);
      const context = options.kind === "chat" ? chatContext! : options.context;
      let acted: ServerState;
      try {
        acted = applyGameAction(next, action, ownerId, now, { ...(options.engineDeps ?? defaultGameEngineDeps), generateChoiceId: makeId }, context);
      } catch (error) {
        if (!timeout.expired || !(error instanceof ApiError) || error.status >= 500) throw error;
        // A stale chat context cannot roll back due progress. Only prior
        // substantive recovery, not the rejected chat, can renew idle TTL.
        rejectAfterCommit(new ConflictError("The action context changed. Refresh the room."));
        return timeoutWrite;
      }
      next = syncRevealChoice(acted, reconcileRecovery(acted, now), now, makeId);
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
        action, selectedCardId, choiceId: next.revealChoice?.id,
      };
    }
    if (!botGuard || botGuard.actorId !== actor.id || botGuard.roundNumber !== (next.roundNumber ?? 1) ||
        botGuard.controlRevision !== recoveryOf(actor).controlRevision || botGuard.dueAt !== next.botDueAt ||
        concreteTarget(next, botGuard.action) !== botGuard.selectedCardId ||
        (timerSecondsOf(next) !== 0 && botGuard.choiceId !== next.revealChoice?.id)) return next;

    const action = botGuard.action.type === "reveal-player"
      ? { ...botGuard.action, selectedCardId: botGuard.selectedCardId } : botGuard.action;
    next = applyGameAction(next, action, actor.id, now, { ...(options.engineDeps ?? defaultGameEngineDeps), generateChoiceId: makeId }, {
      kind: "bot", roundNumber: botGuard.roundNumber, controlRevision: botGuard.controlRevision,
    });
    next = syncRevealChoice(next, reconcileRecovery(next, now), now, makeId);
    next = withoutDeadline(next);
    if (next.gameStage === "stage:in-game" && next.gameSubStage === "sub:playing" &&
        activeKey(next) === activeKey(state) && chooseBotReveal(toPublicState(next, actor.id, now), () => 0)) {
      next = { ...next, botDueAt: now + BOT_REVEAL_DELAY_MS };
    }
    return next;
  };
}
