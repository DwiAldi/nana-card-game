import type { ServerState } from "@/types";
import { recoveryOf, type ControlPrecondition } from "@/lib/room-recovery";
import {
  isRevealTimerSeconds,
  timerDeadline,
  timerRevisionOf,
  timerSecondsOf,
  type RevealChoice,
  type RevealTimerSeconds,
  type TimerConfigPrecondition,
} from "@/lib/reveal-timer";
import { concealAllCards, getCurrentAndNextPlayer } from "@/lib/game-helper";
import { BadRequestError, ConflictError, ForbiddenError, RoomSeatUnavailableError } from "./errors";
import { isConnected } from "./lobby-state";

/** Validates displayed consent tokens even when saving an unchanged value. */
export function configureRevealTimer(
  state: ServerState,
  actorId: string,
  seconds: RevealTimerSeconds,
  expected: ControlPrecondition & TimerConfigPrecondition,
  now: number,
): ServerState {
  timerDeadline(now, 0);
  const actor = state.players.find(player => player.id === actorId);
  if (!actor || recoveryOf(actor).excluded) throw new RoomSeatUnavailableError();
  if (!actor.isHost || recoveryOf(actor).controller !== "human" || !isConnected(actor, now, state.recoveryInitializedAt)) {
    throw new ForbiddenError("Only the connected human host can configure the timer");
  }
  if (state.gameStage !== "stage:lobby" && state.gameStage !== "stage:game-over") throw new ConflictError("Timer changes require lobby or results");
  if (!isRevealTimerSeconds(seconds)) throw new BadRequestError("Invalid reveal timer duration");
  if (!Number.isSafeInteger(expected.roundNumber) || expected.roundNumber < 1 ||
      !Number.isSafeInteger(expected.controlRevision) || expected.controlRevision < 0 ||
      !Number.isSafeInteger(expected.timerRevision) || expected.timerRevision < 0 ||
      expected.roundNumber !== (state.roundNumber ?? 1) ||
      expected.controlRevision !== recoveryOf(actor).controlRevision ||
      expected.timerRevision !== timerRevisionOf(state)) throw new ConflictError("Timer or seat control changed. Refresh the room.");
  if (seconds === timerSecondsOf(state)) return state;
  const revision = timerRevisionOf(state);
  if (!Number.isSafeInteger(revision) || revision < 0 || revision === Number.MAX_SAFE_INTEGER) throw new ConflictError("Timer revision limit reached");
  return {
    ...state, revealTimerSeconds: seconds, timerRevision: revision + 1,
    players: state.players.map(player => {
      const recovery = recoveryOf(player);
      if (recovery.excluded || recovery.controller === "bot" || (state.gameStage === "stage:lobby" && player.isHost)) return player;
      return { ...player, isReady: false, rematchReady: false };
    }),
  };
}

function acceptsReveal(state: ServerState): boolean {
  return state.gameStage === "stage:in-game" && state.gameSubStage === "sub:playing" && timerSecondsOf(state) !== 0;
}

function choiceFor(state: ServerState, expiresAt: number, startedByTimeout: boolean, makeId: () => string): RevealChoice {
  const active = state.players.filter(player => player.isPlaying);
  if (active.length !== 1 || recoveryOf(active[0]).excluded) throw new ConflictError("No active reveal seat");
  const roundNumber = state.roundNumber ?? 1;
  const controlRevision = recoveryOf(active[0]).controlRevision;
  if (!Number.isSafeInteger(roundNumber) || roundNumber < 1 || !Number.isSafeInteger(controlRevision) || controlRevision < 0 ||
      !Number.isSafeInteger(expiresAt) || expiresAt < 0) throw new RangeError("Invalid reveal choice binding");
  const id = makeId();
  if (typeof id !== "string" || !/^[a-f0-9]{24}$/.test(id)) throw new RangeError("Reveal choice id must be opaque");
  return { id, playerId: active[0].id, roundNumber, controlRevision, expiresAt, startedByTimeout };
}

/** Only a concrete false-to-true card change counts, never timestamp/revision churn. */
function hasContinuingReveal(before: ServerState, after: ServerState): boolean {
  const cardsOf = (state: ServerState) => [...state.players.flatMap(player => player.hand), ...(state.publicCards ?? [])]
    .filter(card => card.id !== "");
  const oldCards = cardsOf(before);
  const newCards = cardsOf(after);
  if (oldCards.length !== newCards.length) return false;
  const oldById = new Map(oldCards.map(card => [card.id, card]));
  let revealed = 0;
  for (const card of newCards) {
    const old = oldById.get(card.id);
    if (!old || old.number !== card.number || (old.isRevealed && !card.isRevealed)) return false;
    if (!old.isRevealed && card.isRevealed) revealed++;
  }
  return revealed === 1;
}

/** Call only across an authoritative, accepted engine/recovery transition. Never repairs on observation. */
export function syncRevealChoice(
  before: ServerState,
  after: ServerState,
  now: number,
  makeId: () => string,
): ServerState {
  if (acceptsReveal(before) && (!before.revealChoice || (acceptsReveal(after) && !after.revealChoice))) {
    throw new ConflictError("Active reveal choice is missing. Refresh the room.");
  }
  if (!acceptsReveal(after)) {
    if (!after.revealChoice) return after;
    const next = { ...after };
    delete next.revealChoice;
    return next;
  }
  const current = after.players.find(player => player.isPlaying);
  const previous = before.players.find(player => player.isPlaying);
  const newInterval = !acceptsReveal(before) || current?.id !== previous?.id ||
    (before.roundNumber ?? 1) !== (after.roundNumber ?? 1) || hasContinuingReveal(before, after);
  if (newInterval) {
    return { ...after, revealChoice: choiceFor(after, timerDeadline(now, timerSecondsOf(after))!, false, makeId) };
  }
  const choice = before.revealChoice;
  if (!choice) throw new ConflictError("Active reveal choice is missing. Refresh the room.");
  if (current && choice.controlRevision !== recoveryOf(current).controlRevision) {
    return { ...after, revealChoice: choiceFor(after, choice.expiresAt, choice.startedByTimeout, makeId) };
  }
  return after;
}

/** Expires at most one choice, without ever entering the successful-set path. */
export function expireRevealChoice(
  state: ServerState,
  now: number,
  makeId: () => string,
): { state: ServerState; expired: boolean } {
  if (!acceptsReveal(state)) return { state, expired: false };
  if (!state.revealChoice) throw new ConflictError("Active reveal choice is missing. Refresh the room.");
  const active = state.players.filter(player => player.isPlaying);
  const choice = state.revealChoice;
  if (active.length !== 1 || choice.playerId !== active[0].id || recoveryOf(active[0]).excluded ||
      choice.roundNumber !== (state.roundNumber ?? 1) || choice.controlRevision !== recoveryOf(active[0]).controlRevision ||
      !Number.isSafeInteger(choice.expiresAt) || choice.expiresAt < timerSecondsOf(state) * 1000) {
    throw new ConflictError("Reveal choice changed. Refresh the room.");
  }
  // Validate arithmetic before cloning or advancing any seat.
  const expiresAt = timerDeadline(now, timerSecondsOf(state))!;
  if (now < state.revealChoice.expiresAt) return { state, expired: false };
  const next = structuredClone(state);
  const [current, following] = getCurrentAndNextPlayer(next.players);
  current.isPlaying = false;
  following.isPlaying = true;
  concealAllCards(next);
  next.timestamp = now;
  delete next.botDueAt;
  next.revealChoice = choiceFor(next, expiresAt, true, makeId);
  return { state: next, expired: true };
}
