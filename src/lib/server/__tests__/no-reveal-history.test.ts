import { expect, test } from "vitest";
import { applyGameAction, createGameState, settleIfOverdue, SETTLE_DELAY_MS } from "../game-engine";
import { normalizeGameState } from "../game-repository";
import { toPublicState } from "../public-state";

const HOST = "aa".repeat(16);
const GUEST = "bb".repeat(16);
const NOW = 1000;
const started = () => {
  let id = 0;
  let state = createGameState("memory1234", HOST, "Host", NOW);
  state = applyGameAction(state, { type: "join", name: "Guest" }, GUEST, NOW);
  state = applyGameAction(state, { type: "ready", timerRevision: 0, isReady: true }, GUEST, NOW);
  return applyGameAction(state, { type: "start", timerRevision: 0 }, HOST, NOW, {
    generateCardId: () => (++id).toString(16).padStart(24, "0"),
    shuffle: items => items,
  });
};

test("deal, reveals, and settlement do not record a history", () => {
  let state = started();
  expect(state).not.toHaveProperty("history");
  state = applyGameAction(state, { type: "reveal-player", targetPlayerId: HOST, minMax: "min" }, HOST, NOW);
  expect(state).not.toHaveProperty("history");
  expect(toPublicState(state, GUEST).players[0].hand[0]).toMatchObject({ isRevealed: true, number: 1 });
  state = applyGameAction(state, { type: "reveal-player", targetPlayerId: GUEST, minMax: "max" }, HOST, NOW);
  expect(state).not.toHaveProperty("history");
  state = settleIfOverdue(state, GUEST, NOW + SETTLE_DELAY_MS + 1);
  expect(state).not.toHaveProperty("history");
  const reconnected = toPublicState(state, GUEST);
  expect(reconnected).not.toHaveProperty("history");
  expect(reconnected.players[0].hand[0]).toEqual({ id: state.players[0].hand[0].id, isRevealed: false });
});

test("projection never sends a legacy reveal log, including currently concealed values", () => {
  const state = started();
  Object.assign(state, { history: { sequence: 1, turn: 1, events: [
    { type: "reveal", sequence: 1, turn: 1, timestamp: NOW, actorPlayerId: HOST, cardId: state.players[0].hand[0].id, number: 1 },
  ] } });
  for (const viewer of [HOST, GUEST]) expect(toPublicState(state, viewer)).not.toHaveProperty("history");
});

test("public reveals remain visible only until the challenge is concealed", () => {
  let state = started();
  const first = state.publicCards![0];
  const different = state.publicCards!.find(card => card.number !== first.number)!;
  state = applyGameAction(state, { type: "reveal-public", cardId: first.id }, HOST, NOW);
  const current = toPublicState(state, GUEST);
  expect(current.publicCards[0]).toMatchObject({ isRevealed: true, number: first.number });
  expect(current).not.toHaveProperty("history");
  state = applyGameAction(state, { type: "reveal-public", cardId: different.id }, HOST, NOW);
  state = settleIfOverdue(state, GUEST, NOW + SETTLE_DELAY_MS + 1);
  const concealed = toPublicState(state, GUEST);
  expect(concealed.publicCards.every(card => !card.isRevealed && card.number === undefined)).toBe(true);
  expect(concealed).not.toHaveProperty("history");
});

test("winning collections stay public without producing a historical log", () => {
  let state = started();
  state.players[0].hand = [{ id: "01".repeat(12), number: 7, isRevealed: false }];
  state.players[1].hand = [{ id: "02".repeat(12), number: 7, isRevealed: false }];
  state.publicCards = [{ id: "03".repeat(12), number: 7, isRevealed: false }];
  state = applyGameAction(state, { type: "reveal-player", targetPlayerId: HOST, minMax: "min" }, HOST, NOW);
  state = applyGameAction(state, { type: "reveal-player", targetPlayerId: GUEST, minMax: "min" }, HOST, NOW);
  state = applyGameAction(state, { type: "reveal-public", cardId: state.publicCards![0].id }, HOST, NOW);
  state = settleIfOverdue(state, GUEST, NOW + SETTLE_DELAY_MS + 1);
  expect(state.gameStage).toBe("stage:game-over");
  expect(state).not.toHaveProperty("history");
  const result = toPublicState(state, GUEST);
  expect(result.players[0].collection).toHaveLength(3);
  expect(result.players[0].collection.every(card => card.isRevealed && card.number === 7)).toBe(true);
  expect(result).not.toHaveProperty("history");
});

test.each([null, [], "old log", {
  sequence: 1, turn: 1, events: [{ type: "reveal", sequence: 1, turn: 1, timestamp: NOW, actorPlayerId: HOST, cardId: "11".repeat(12), number: 7 }],
}].map(history => ({ history })))("storage compatibility drops deprecated history regardless of its shape: $history", ({ history }) => {
  const clean = createGameState("memory1234", HOST, "Host", NOW);
  const normalized = normalizeGameState({ ...clean, history });
  expect(normalized).toEqual(clean);
  expect(normalized).not.toHaveProperty("history");
  expect(normalizeGameState({ ...clean, unexpected: history })).toBeNull();
});
