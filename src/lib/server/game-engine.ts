import { randomBytes, randomInt } from "node:crypto";
import type { Card, ServerState } from "@/types";
import {
  allRevealedCards,
  findUnrevealedCardId,
  findWinner,
  getCurrentAndNextPlayer,
  isTurnOver,
  challengeSuccess,
  concealAllCards,
  removeTargetCards,
  sortByNumberAsc,
  type MinMax,
} from "@/lib/game-helper";
import { GAME_RULES } from "@/lib/rules";
import { BadRequestError, ConflictError, ForbiddenError, RoomSeatUnavailableError } from "./errors";
import { startBlocker } from "./lobby-state";
import { isConnected } from "./lobby-state";
import { finalizeRoundResult } from "./round-result";
import { recoveryOf, type ControlPrecondition } from "@/lib/room-recovery";
import { nextControlRevision, reconcileRecovery } from "./recovery-state";
import { applyRecoveryAction, type RecoveryIntent } from "./recovery-actions";
import { syncRevealChoice } from "./reveal-timer";
import { timerRevisionOf } from "@/lib/reveal-timer";

/**
 * Authorized game transitions.
 *
 * Pure, server-only game logic extracted from the route handlers. Every
 * function takes the authenticated acting player id and the current time as
 * explicit arguments, validates membership and turn rights before touching
 * state, and never mutates its input: callers receive a new state or an
 * `ApiError` the route layer maps to a safe response.
 *
 * The internal `Card` type keeps numeric values for game logic and bot
 * reasoning; the browser only ever receives the sanitized public projection
 * from `public-state.ts`, where hidden cards carry unpredictable opaque ids
 * without any value.
 */

export const SETTLE_DELAY_MS = 2000;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

/** A game-state conflict: the action does not apply to the current state. */
export { ConflictError } from "./errors";

/** Server-only authority; public input must never choose a bot context. */
export interface GameExecutionContext extends ControlPrecondition {
  kind: "human" | "bot";
}

export type GameAction =
  | RecoveryIntent
  | { type: "join"; name: string }
  | { type: "ready"; isReady: boolean; timerRevision: number }
  | { type: "start"; timerRevision: number }
  | { type: "rematch-ready"; roundNumber: number; isReady: boolean; timerRevision: number }
  | { type: "rematch-start"; roundNumber: number; timerRevision: number }
  | { type: "reveal-public"; cardId: string }
  | {
      type: "reveal-player";
      targetPlayerId: string;
      minMax: MinMax;
      /** Internal retry precondition; never accepted from public input. */
      selectedCardId?: string;
    }
  | { type: "chat"; message: string };

/**
 * Injectable randomness so tests stay deterministic. The defaults use
 * cryptographically strong randomness for card ids and shuffling; ids are
 * opaque and never derived from a card's value.
 */
export interface GameEngineDeps {
  generateCardId: () => string;
  shuffle: <T>(items: T[]) => T[];
  generateChoiceId?: () => string;
}

function cryptoShuffle<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(0, i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export const defaultGameEngineDeps: GameEngineDeps = {
  generateCardId: () => randomBytes(12).toString("hex"),
  shuffle: cryptoShuffle,
};

/**
 * Creates the initial lobby state. `cardDeck` stays empty: server decks are
 * built at start time with opaque ids, so no id-to-value mapping is ever
 * stored in a lobby that clients can poll.
 */
export function createGameState(
  gameId: string,
  hostPlayerId: string,
  hostName: string,
  now: number,
): ServerState {
  return {
    gameId,
    recoveryInitializedAt: now,
    revision: 0,
    revealTimerSeconds: 0,
    timerRevision: 0,
    roundNumber: 1,
    gameStage: "stage:lobby",
    gameSubStage: null,
    timestamp: now,
    players: [
      {
        id: hostPlayerId,
        name: hostName,
        seat: 1,
        isHost: true,
        isReady: false,
        lastSeenAt: now,
        recovery: { controller: "human", controlRevision: 0, returnRequested: false, excluded: false },
        isPlaying: false,
        isWinner: false,
        hand: [],
        collection: [],
      },
    ],
    cardDeck: [],
    publicCards: [],
    messages: [],
  };
}

/** Builds a shuffled deck with fresh opaque ids for the given rule set. */
function buildDeck(
  rule: { cards: Card[]; handNumber: number; publicNumber: number },
  deps: GameEngineDeps,
): Card[] {
  const cards: Card[] = rule.cards.map((ruleCard) => ({
    id: deps.generateCardId(),
    // rules.ts stores the number as a string cast to a number; derive the
    // real numeric value from the card id so ordering and win checks work.
    number: Number.parseInt(ruleCard.id.split("-")[0], 10),
    isRevealed: false,
  }));
  return deps.shuffle(cards);
}

/** Finds a member or throws: acting identity must be a room member. */
function requireMember(state: ServerState, playerId: string) {
  const member = state.players.find((player) => player.id === playerId);
  if (!member || recoveryOf(member).excluded) {
    throw new RoomSeatUnavailableError();
  }
  return member;
}

/** Reveals require an active game, the playing substage and the turn. */
function requireRevealTurn(state: ServerState, playerId: string): void {
  if (state.gameStage !== "stage:in-game") {
    throw new ConflictError("The game is not active");
  }
  if (state.gameSubStage !== "sub:playing") {
    throw new ConflictError("This round is over, please wait for the settlement");
  }
  const [currentPlayer] = getCurrentAndNextPlayer(state.players);
  if (currentPlayer.id !== playerId) {
    throw new ForbiddenError("Not your turn");
  }
}

function dealRound(next: ServerState, hostId: string, now: number, deps: GameEngineDeps): ServerState {
  const rule = GAME_RULES[next.players.length];
  if (!rule) throw new ConflictError("Unsupported player count");
  const deck = buildDeck(rule, deps);
  next.players = next.players.map((player, index) => {
    const dealt = {
      ...player,
      hand: deck.slice(index * rule.handNumber, (index + 1) * rule.handNumber).sort(sortByNumberAsc),
      collection: [], isPlaying: player.id === hostId, isWinner: false,
      isReady: false, rematchReady: false, wins: player.wins ?? 0,
    };
    delete dealt.reaction;
    return dealt;
  });
  next.publicCards = deck.slice(next.players.length * rule.handNumber);
  next.cardDeck = [];
  next.gameStage = "stage:in-game";
  next.gameSubStage = "sub:playing";
  next.timestamp = now;
  next.roundNumber ??= 1;
  delete next.roundResult;
  return next;
}

function requireResultRound(state: ServerState, roundNumber: number): void {
  if (state.gameStage !== "stage:game-over" || roundNumber !== (state.roundNumber ?? 1) || !state.roundResult) {
    throw new ConflictError("This result is no longer available. Refresh the room.");
  }
}

/**
 * Applies a validated action to a state. Returns a new state; the input is
 * never mutated. Throws `ApiError` subclasses for every denied transition so
 * the route layer can map them straight to a safe HTTP response.
 */
export function applyGameAction(
  state: ServerState,
  action: GameAction,
  playerId: string,
  now: number,
  deps: GameEngineDeps = defaultGameEngineDeps,
  context?: GameExecutionContext,
): ServerState {
  return syncRevealChoice(state, applyAction(state, action, playerId, now, deps, context), now,
    deps.generateChoiceId ?? (() => randomBytes(12).toString("hex")));
}

function applyAction(
  state: ServerState,
  action: GameAction,
  playerId: string,
  now: number,
  deps: GameEngineDeps = defaultGameEngineDeps,
  context?: GameExecutionContext,
): ServerState {
  if (action.type === "join") {
    if (context?.kind === "bot") throw new ForbiddenError("Bots cannot join");
    if (state.gameStage !== "stage:lobby") {
      throw new ConflictError("This game has already started");
    }
    if (state.players.some((player) => player.id === playerId)) {
      // Already a member: joining again is a no-op. Deliberate hardening
      // divergence from the legacy route, which rejected a full room before
      // this membership check, locking a member out of their own room.
      const next = structuredClone(state);
      next.players.find((player) => player.id === playerId)!.lastSeenAt = now;
      return next;
    }
    if (state.players.length >= MAX_PLAYERS) {
      throw new ConflictError("The room is full");
    }
    const next = structuredClone(state);
    next.players.push({
      id: playerId,
      name: action.name,
      seat: Array.from({ length: MAX_PLAYERS }, (_, index) => index + 1)
        .find(seat => !next.players.some(player => player.seat === seat))!,
      isHost: false,
      isReady: false,
      lastSeenAt: now,
      recovery: { controller: "human", controlRevision: nextControlRevision(state), returnRequested: false, excluded: false },
      isPlaying: false,
      isWinner: false,
      hand: [],
      collection: [],
    });
    return next;
  }

  // Cheap gates (membership) run against the input before the deep copy, so
  // rejected actions never pay for a clone.
  const originalMember = requireMember(state, playerId);
  const execution = context ?? { kind: "human", roundNumber: state.roundNumber ?? 1, controlRevision: recoveryOf(originalMember).controlRevision };
  const requireTokens = (current: ServerState) => {
    const player = requireMember(current, playerId);
    if (!Number.isSafeInteger(execution.roundNumber) || execution.roundNumber < 1 ||
        !Number.isSafeInteger(execution.controlRevision) || execution.controlRevision < 0 ||
        execution.roundNumber !== (current.roundNumber ?? 1) || execution.controlRevision !== recoveryOf(player).controlRevision) {
      throw new ConflictError("Seat control changed. Refresh the room.");
    }
    return player;
  };
  requireTokens(state);
  if (action.type === "ready" || action.type === "start" || action.type === "rematch-ready" || action.type === "rematch-start") {
    if (!Number.isSafeInteger(action.timerRevision) || action.timerRevision < 0 || action.timerRevision !== timerRevisionOf(state)) {
      throw new ConflictError("Timer configuration changed. Refresh the room before consenting.");
    }
  }
  if (action.type === "substitute-bot" || action.type === "request-control" || action.type === "remove-seat") {
    if (execution.kind !== "human") throw new ForbiddenError("Only humans can manage seat recovery");
    return applyRecoveryAction(state, action, playerId, execution, now);
  }
  const next = finalizeRoundResult(structuredClone(reconcileRecovery(state, now)));
  const member = requireTokens(next);
  const reveal = action.type === "reveal-public" || action.type === "reveal-player";
  if (execution.kind === "bot") {
    if (!reveal || recoveryOf(member).controller !== "bot") throw new ForbiddenError("Bot control is unavailable");
  } else if (execution.kind !== "human" || (action.type !== "chat" && recoveryOf(member).controller !== "human")) {
    throw new ForbiddenError("This seat is bot-controlled");
  }

  switch (action.type) {
    case "rematch-ready": {
      requireResultRound(next, action.roundNumber);
      const player = next.players.find(player => player.id === playerId)!;
      player.rematchReady = action.isReady;
      player.lastSeenAt = now;
      return next;
    }
    case "rematch-start": {
      requireResultRound(next, action.roundNumber);
      if (!member.isHost || !isConnected(member, now, next.recoveryInitializedAt)) throw new ForbiddenError("Only the connected human host can start a rematch");
      const participants = next.players.filter(player => !recoveryOf(player).excluded);
      if (participants.length < MIN_PLAYERS || participants.length > MAX_PLAYERS) throw new ConflictError("Requires two to six players");
      for (const player of participants) {
        if (recoveryOf(player).controller === "bot") continue;
        if (!isConnected(player, now, next.recoveryInitializedAt)) throw new ConflictError(`${player.name} is disconnected.`);
        if (!player.rematchReady) throw new ConflictError(`Waiting for ${player.name} to ready for rematch.`);
      }
      const roundNumber = (next.roundNumber ?? 1) + 1;
      if (!Number.isSafeInteger(roundNumber)) throw new ConflictError("Room round limit reached");
      next.roundNumber = roundNumber;
      next.players = participants;
      member.lastSeenAt = now;
      delete next.botDueAt;
      return dealRound(next, playerId, now, deps);
    }
    case "ready": {
      if (next.gameStage !== "stage:lobby") {
        throw new ConflictError("The game has already started");
      }
      if (member.isHost) throw new ForbiddenError("The host starts the game instead of readying up");
      const guest = next.players.find((player) => player.id === playerId)!;
      guest.isReady = action.isReady;
      guest.lastSeenAt = now;
      return next;
    }
    case "start": {
      if (!member.isHost || !isConnected(member, now, next.recoveryInitializedAt)) {
        throw new ForbiddenError("Only the host can start the game");
      }
      if (next.gameStage !== "stage:lobby") {
        // Deliberate hardening divergence from the legacy route, which only
        // rejected an in-game start and so allowed a restart from game-over;
        // only a lobby may start here.
        throw new ConflictError("The game has already started");
      }
      const playerCount = next.players.length;
      if (playerCount < MIN_PLAYERS || playerCount > MAX_PLAYERS) {
        throw new ConflictError("Requires two or more players");
      }
      const rule = GAME_RULES[playerCount];
      if (!rule) {
        throw new ConflictError("Unsupported player count");
      }
      const blocker = startBlocker(next, now);
      if (blocker) throw new ConflictError(blocker);
      next.players.find((player) => player.id === playerId)!.lastSeenAt = now;
      return dealRound(next, playerId, now, deps);
    }

    case "reveal-public": {
      requireRevealTurn(next, playerId);
      const cardToReveal = (next.publicCards ?? []).find((c) => c.id === action.cardId);
      if (!cardToReveal) {
        // Unknown targets never silently advance the game.
        throw new BadRequestError("Unknown card");
      }
      if (cardToReveal.isRevealed) {
        // Deliberate hardening divergence from the legacy route, which
        // silently allowed re-revealing an already-revealed public card.
        throw new ConflictError("Card already revealed");
      }
      cardToReveal.isRevealed = true;
      if (isTurnOver(next)) {
        next.gameSubStage = "sub:settling";
        next.timestamp = now;
      }
      return next;
    }

    case "reveal-player": {
      requireRevealTurn(next, playerId);
      const target = next.players.find((p) => p.id === action.targetPlayerId);
      if (!target) {
        throw new BadRequestError("Unknown target player");
      }
      const cardId = findUnrevealedCardId(target.hand, action.minMax);
      if (action.selectedCardId !== undefined && cardId !== action.selectedCardId) {
        throw new ConflictError("The selected card changed, please try again");
      }
      const targetCard = cardId
        ? target.hand.find((c) => c.id === cardId)
        : undefined;
      if (!cardId || !targetCard) {
        throw new ConflictError("No more cards to reveal");
      }
      targetCard.isRevealed = true;
      if (isTurnOver(next)) {
        next.gameSubStage = "sub:settling";
        next.timestamp = now;
      }
      return next;
    }

    case "chat": {
      next.messages.unshift({
        playerName: member.name,
        content: action.message,
        timestamp: now,
      });
      return next;
    }
  }
}

/**
 * Settles an overdue round. Any authenticated member's poll may call this —
 * a deliberate hardening divergence from the legacy flow, where only the
 * current player's client could drive settlement — so a disconnected
 * current player cannot stall the room.
 *
 * Returns a new state. Settlement happens at most once: while the state is
 * not settling, or before the two-second reveal delay elapses, the state is
 * returned unchanged.
 */
export function settleIfOverdue(
  state: ServerState,
  playerId: string,
  now: number,
  makeChoiceId: () => string = () => randomBytes(12).toString("hex"),
): ServerState {
  return syncRevealChoice(state, settle(state, playerId, now), now, makeChoiceId);
}

function settle(
  state: ServerState,
  playerId: string,
  now: number,
): ServerState {
  // Cheap gate (membership) runs against the input before the deep copy, so
  // a rejected poll never pays for a clone.
  requireMember(state, playerId);

  const next = structuredClone(state);

  if (next.gameStage === "stage:game-over") return finalizeRoundResult(next);
  if (next.gameStage !== "stage:in-game" || next.gameSubStage !== "sub:settling") {
    return next;
  }
  if (now - next.timestamp <= SETTLE_DELAY_MS) {
    return next;
  }

  // Settle exactly once: collect matching cards, detect a winner, conceal
  // the remaining cards and select the next player.
  const revealedCards = allRevealedCards(next);
  const [currentPlayer, nextPlayer] = getCurrentAndNextPlayer(next.players);

  if (challengeSuccess(revealedCards)) {
    removeTargetCards(next, revealedCards[0].number);
    currentPlayer.collection = [...currentPlayer.collection, ...revealedCards];
  }

  currentPlayer.isPlaying = false;
  nextPlayer.isPlaying = true;
  next.gameSubStage = "sub:playing";
  next.timestamp = now;
  concealAllCards(next);

  const winner = findWinner(next);
  if (winner) {
    next.gameStage = "stage:game-over";
    next.gameSubStage = null;
    next.players.forEach((player) => {
      player.isPlaying = false;
      if (player.id === winner.id) player.isWinner = true;
    });
  }

  return finalizeRoundResult(next);
}
