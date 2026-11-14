import { expect, test } from "vitest";
import { appendGameEvent, createGameHistory, MAX_GAME_EVENTS, normalizeGameHistory, toPublicHistory } from "../game-history";

const player = "aa".repeat(16);
const card = "bb".repeat(12);
const members = new Set([player]);

test("keeps a bounded contiguous suffix without reusing sequence keys", () => {
  const history = createGameHistory();
  for (let i = 0; i < MAX_GAME_EVENTS + 5; i++) {
    appendGameEvent(history, { type: "turn-changed", playerId: player }, 100);
  }
  expect(history.sequence).toBe(MAX_GAME_EVENTS + 5);
  expect(history.events).toHaveLength(MAX_GAME_EVENTS);
  expect(history.events[0].sequence).toBe(6);
  expect(normalizeGameHistory(history, members)).toEqual(history);
});

test("rejects unsafe sequence increments", () => {
  const history = createGameHistory();
  history.sequence = Number.MAX_SAFE_INTEGER;
  expect(() => appendGameEvent(history, { type: "turn-changed", playerId: player }, 100)).toThrow();
  expect(history.events).toEqual([]);
});

test("validates event fields, references, and ordering strictly", () => {
  const history = createGameHistory();
  appendGameEvent(history, { type: "reveal", actorPlayerId: player, targetPlayerId: player, cardId: card, number: 7 }, 100);
  expect(normalizeGameHistory(history, members)).toEqual(history);
  const invalid = [
    { ...history, token: "secret" },
    { ...history, sequence: 9 },
    { ...history, turn: 0 },
    { ...history, events: [{ ...history.events[0], number: 13 }] },
    { ...history, events: [{ ...history.events[0], actorPlayerId: "cc".repeat(16) }] },
    { ...history, events: [{ ...history.events[0], cardId: "7-a" }] },
    { ...history, events: [{ ...history.events[0], hiddenHand: [1, 2, 3] }] },
    { ...history, events: [{ ...history.events[0], type: "unknown" }] },
    { ...history, events: [{ ...history.events[0], timestamp: -1 }] },
    { ...history, events: [{ ...history.events[0], turn: 2 }] },
  ];
  for (const value of invalid) expect(normalizeGameHistory(value, members)).toBeNull();
});

test("public history copies only public fields and never aliases stored data", () => {
  const history = createGameHistory();
  appendGameEvent(history, { type: "set-collected", actorPlayerId: player, number: 7, cardIds: [card, "cc".repeat(12), "dd".repeat(12)] }, 100);
  Object.assign(history.events[0], { token: "secret", hiddenHand: [4, 5] });
  Object.assign(history, { deck: [9, 10] });
  const projected = toPublicHistory(history);
  expect(JSON.stringify(projected)).not.toMatch(/secret|token|hiddenHand|deck/);
  expect(projected.events).not.toBe(history.events);
  const event = projected.events[0];
  if (event.type !== "set-collected") throw new Error("Wrong event");
  event.cardIds.push("ee".repeat(12));
  const stored = history.events[0];
  if (stored.type !== "set-collected") throw new Error("Wrong stored event");
  expect(stored.cardIds).toHaveLength(3);
});

test("rejects oversized windows, sequence gaps, and malformed collection payloads", () => {
  const history = createGameHistory();
  appendGameEvent(history, { type: "turn-changed", playerId: player }, 100);
  appendGameEvent(history, { type: "reveal", actorPlayerId: player, cardId: card, number: 7 }, 100);
  const invalid = [
    { ...history, events: [...history.events].reverse() },
    { ...history, turn: 2 },
    { ...history, sequence: 101, events: Array.from({ length: 101 }, (_, i) => ({ ...history.events[0], sequence: i + 1 })) },
    { ...history, events: [history.events[0], { ...history.events[1], number: 0 }] },
    { ...history, events: [history.events[0], { ...history.events[1], targetPlayerId: "cc".repeat(16) }] },
    { sequence: 1, turn: 1, events: [{ sequence: 1, turn: 1, timestamp: 100, type: "set-collected", actorPlayerId: player, number: 7, cardIds: [card, card, card] }] },
  ];
  for (const value of invalid) expect(normalizeGameHistory(value, members)).toBeNull();
});
