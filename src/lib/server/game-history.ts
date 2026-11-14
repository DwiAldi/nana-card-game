import type { GameEvent, GameEventData, GameHistory } from "@/types/game-events";
import { CARD_ID_PATTERN, PLAYER_ID_PATTERN } from "./validation";

export const MAX_GAME_EVENTS = 100;

export const createGameHistory = (): GameHistory => ({ sequence: 0, turn: 1, events: [] });

/** Mutates only the engine's cloned snapshot, inside its atomic transition. */
export function appendGameEvent(history: GameHistory, data: GameEventData, timestamp: number): void {
  if (!Number.isSafeInteger(history.sequence + 1)) throw new Error("Event sequence exhausted");
  history.sequence += 1;
  history.events.push({ ...data, sequence: history.sequence, turn: history.turn, timestamp });
  history.events = history.events.slice(-MAX_GAME_EVENTS);
}

/** Explicit whitelist; no object spread of externally supplied event data. */
function copyEvent(event: GameEvent): GameEvent {
  const base = { sequence: event.sequence, turn: event.turn, timestamp: event.timestamp };
  switch (event.type) {
    case "deal":
      return { ...base, type: event.type, actorPlayerId: event.actorPlayerId };
    case "reveal":
      return { ...base, type: event.type, actorPlayerId: event.actorPlayerId, cardId: event.cardId, number: event.number,
        ...(event.targetPlayerId === undefined ? {} : { targetPlayerId: event.targetPlayerId }) };
    case "set-collected":
      return { ...base, type: event.type, actorPlayerId: event.actorPlayerId, number: event.number, cardIds: [...event.cardIds] };
    case "challenge-failed":
      return { ...base, type: event.type, actorPlayerId: event.actorPlayerId };
    case "turn-changed":
      return { ...base, type: event.type, playerId: event.playerId };
    case "game-ended":
      return { ...base, type: event.type, winnerPlayerId: event.winnerPlayerId };
  }
}

export const toPublicHistory = (history: GameHistory): GameHistory => ({
  sequence: history.sequence,
  turn: history.turn,
  events: history.events.map(copyEvent),
});

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const onlyKeys = (value: Record<string, unknown>, allowed: string[]) =>
  Reflect.ownKeys(value).every(key => typeof key === "string" && allowed.includes(key));
const integer = (value: unknown, minimum: number): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= minimum;
const cardId = (value: unknown): value is string => typeof value === "string" && CARD_ID_PATTERN.test(value);
const cardNumber = (value: unknown): value is number => integer(value, 1) && value <= 12;

/** Closed storage schema. Invalid history rejects the whole room, not just its log. */
export function normalizeGameHistory(value: unknown, members: ReadonlySet<string>): GameHistory | null {
  if (!record(value) || !onlyKeys(value, ["sequence", "turn", "events"]) ||
      !integer(value.sequence, 0) || !integer(value.turn, 1) ||
      !Array.isArray(value.events) || value.events.length > MAX_GAME_EVENTS ||
      value.events.length > value.sequence ||
      (value.events.length === 0 && (value.sequence !== 0 || value.turn !== 1))) return null;
  const playerId = (id: unknown): id is string =>
    typeof id === "string" && PLAYER_ID_PATTERN.test(id) && members.has(id);
  const events: GameEvent[] = [];
  let previousTurn = 1;
  for (let i = 0; i < value.events.length; i++) {
    const item: unknown = value.events[i];
    if (!record(item) || !integer(item.sequence, 1) ||
        item.sequence !== value.sequence - value.events.length + i + 1 ||
        !integer(item.turn, previousTurn) || item.turn > value.turn || !integer(item.timestamp, 0)) return null;
    let fields: string[];
    switch (item.type) {
      case "deal":
      case "challenge-failed":
        if (!playerId(item.actorPlayerId)) return null;
        fields = ["actorPlayerId"];
        break;
      case "reveal":
        if (!playerId(item.actorPlayerId) || !cardId(item.cardId) || !cardNumber(item.number) ||
            (item.targetPlayerId !== undefined && !playerId(item.targetPlayerId))) return null;
        fields = ["actorPlayerId", "cardId", "number", "targetPlayerId"];
        break;
      case "set-collected":
        if (!playerId(item.actorPlayerId) || !cardNumber(item.number) ||
            !Array.isArray(item.cardIds) || item.cardIds.length !== 3 ||
            !item.cardIds.every(cardId) || new Set(item.cardIds).size !== 3) return null;
        fields = ["actorPlayerId", "number", "cardIds"];
        break;
      case "turn-changed":
        if (!playerId(item.playerId)) return null;
        fields = ["playerId"];
        break;
      case "game-ended":
        if (!playerId(item.winnerPlayerId)) return null;
        fields = ["winnerPlayerId"];
        break;
      default: return null;
    }
    if (!onlyKeys(item, ["sequence", "turn", "timestamp", "type", ...fields])) return null;
    // Every discriminant and field has been checked above.
    events.push(copyEvent(item as GameEvent));
    previousTurn = item.turn;
  }
  if (events.length && events[events.length - 1].turn !== value.turn) return null;
  return { sequence: value.sequence, turn: value.turn, events };
}
