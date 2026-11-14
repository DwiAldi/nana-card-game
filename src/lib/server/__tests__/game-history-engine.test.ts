import { expect, test } from "vitest";
import { applyGameAction, createGameState, settleIfOverdue, SETTLE_DELAY_MS } from "../game-engine";
import { normalizeGameState } from "../game-repository";
import { toPublicState } from "../public-state";

const P1 = "aa".repeat(16);
const P2 = "bb".repeat(16);
const NOW = 1000;
const started = () => {
  let nextId = 0;
  let state = createGameState("history123", P1, "Host", NOW);
  state = applyGameAction(state, { type: "join", name: "Guest" }, P2, NOW);
  state = applyGameAction(state, { type: "ready", isReady: true }, P2, NOW);
  return applyGameAction(state, { type: "start" }, P1, NOW, {
    generateCardId: () => (++nextId).toString(16).padStart(24, "0"),
    shuffle: items => items,
  });
};

test("deal and first turn are public facts without dealt values", () => {
  const state = started();
  expect(state.history?.events).toEqual([
    { sequence: 1, turn: 1, timestamp: NOW, type: "deal", actorPlayerId: P1 },
    { sequence: 2, turn: 1, timestamp: NOW, type: "turn-changed", playerId: P1 },
  ]);
  expect(JSON.stringify(state.history)).not.toMatch(/number|cardId|hand|deck/);
});

test("orders own, opponent, and public reveals by confirmation, not card-array order", () => {
  let state = started();
  state.players[0].hand = [{ id: "01".repeat(12), number: 7, isRevealed: false }];
  state.players[1].hand = [{ id: "02".repeat(12), number: 7, isRevealed: false }];
  state.publicCards = [{ id: "03".repeat(12), number: 7, isRevealed: false }];
  state = applyGameAction(state, { type: "reveal-player", targetPlayerId: P2, minMax: "min" }, P1, NOW);
  state = applyGameAction(state, { type: "reveal-public", cardId: "03".repeat(12) }, P1, NOW);
  state = applyGameAction(state, { type: "reveal-player", targetPlayerId: P1, minMax: "min" }, P1, NOW);
  expect(state.history?.events.slice(2).map(event => event.type === "reveal" ? [event.sequence, event.cardId, event.targetPlayerId] : null)).toEqual([
    [3, "02".repeat(12), P2], [4, "03".repeat(12), undefined], [5, "01".repeat(12), P1],
  ]);
  const settled = settleIfOverdue(state, P2, NOW + SETTLE_DELAY_MS + 1);
  expect(settled.history?.events.slice(-2).map(event => event.type)).toEqual(["set-collected", "game-ended"]);
  expect(settled.history?.events.at(-1)).toMatchObject({ winnerPlayerId: P1, turn: 1 });
  expect(settleIfOverdue(settled, P1, NOW + SETTLE_DELAY_MS + 5).history).toEqual(settled.history);
  expect(toPublicState(settled, P1).history).toEqual(toPublicState(settled, P2).history);
});

test("failed challenge records its actor then advances the turn once", () => {
  let state = started();
  state = applyGameAction(state, { type: "reveal-player", targetPlayerId: P1, minMax: "min" }, P1, NOW);
  state = applyGameAction(state, { type: "reveal-player", targetPlayerId: P2, minMax: "max" }, P1, NOW);
  const settled = settleIfOverdue(state, P2, NOW + SETTLE_DELAY_MS + 1);
  expect(settled.history?.events.slice(-2)).toEqual([
    { type: "challenge-failed", actorPlayerId: P1, turn: 1, sequence: 5, timestamp: NOW + SETTLE_DELAY_MS + 1 },
    { type: "turn-changed", playerId: P2, turn: 2, sequence: 6, timestamp: NOW + SETTLE_DELAY_MS + 1 },
  ]);
  expect(settleIfOverdue(settled, P2, NOW + SETTLE_DELAY_MS + 2)).toEqual(settled);
  expect(state.history?.sequence).toBe(4);
});

test("collecting a non-winning set records the set before the next turn", () => {
  let state = started();
  for (let i = 0; i < 3; i++) state = applyGameAction(state, { type: "reveal-player", targetPlayerId: P1, minMax: "min" }, P1, NOW);
  const settled = settleIfOverdue(state, P2, NOW + SETTLE_DELAY_MS + 1);
  expect(settled.history?.events.slice(-2).map(event => event.type)).toEqual(["set-collected", "turn-changed"]);
  expect(settled.history?.events.at(-2)).toMatchObject({ actorPlayerId: P1, number: 1 });
});

test("rejected actions and non-game actions never append events", () => {
  const state = started();
  const before = JSON.stringify(state);
  expect(() => applyGameAction(state, { type: "reveal-player", targetPlayerId: P1, minMax: "min" }, P2, NOW)).toThrow();
  expect(() => applyGameAction(state, { type: "reveal-public", cardId: "ff".repeat(12) }, P1, NOW)).toThrow();
  expect(JSON.stringify(state)).toBe(before);
  expect(applyGameAction(state, { type: "chat", message: "hello" }, P1, NOW).history).toEqual(state.history);
  expect(settleIfOverdue(state, P2, NOW).history).toEqual(state.history);
});

test("legacy rooms do not invent earlier reveals and begin history at the next boundary", () => {
  let state = started();
  delete state.history;
  expect(normalizeGameState(state)).not.toBeNull();
  expect(toPublicState(state, P1).history).toBeUndefined();
  state = applyGameAction(state, { type: "reveal-player", targetPlayerId: P1, minMax: "min" }, P1, NOW);
  expect(state.history).toBeUndefined();
  state = applyGameAction(state, { type: "reveal-player", targetPlayerId: P2, minMax: "max" }, P1, NOW);
  const settled = settleIfOverdue(state, P2, NOW + SETTLE_DELAY_MS + 1);
  expect(settled.history?.events).toEqual([
    { type: "turn-changed", playerId: P2, turn: 1, sequence: 1, timestamp: NOW + SETTLE_DELAY_MS + 1 },
  ]);
});

test("persistence keeps history and rejects unknown or malformed history", () => {
  const state = started();
  expect(normalizeGameState(state)?.history).toEqual(state.history);
  expect(normalizeGameState({ ...state, history: { ...state.history, secret: "no" } })).toBeNull();
  expect(normalizeGameState({ ...state, history: null })).toBeNull();
});

test("both viewer projections return independent whitelisted history", () => {
  const state = started();
  Object.assign(state.history!, { token: "hidden-secret" });
  Object.assign(state.history!.events[0], { hand: state.players[0].hand });
  const first = toPublicState(state, P1);
  const second = toPublicState(state, P2);
  expect(first.history).toEqual(second.history);
  expect(JSON.stringify(first.history)).not.toMatch(/hidden-secret|hand|number/);
  expect(first.history?.events).not.toBe(second.history?.events);
  expect(first.history?.events).not.toBe(state.history?.events);
});
