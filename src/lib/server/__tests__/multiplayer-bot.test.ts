import { expect, test } from "vitest";
import type { ServerState } from "@/types";
import { createGameState, applyGameAction } from "../game-engine";
import { toPublicState } from "../public-state";
import { chooseBotReveal } from "../multiplayer-bot";

function fixture(): ServerState {
  let state = createGameState("botroom1", "host", "Host", 1000);
  state = applyGameAction(state, { type: "join", name: "Bot" }, "bot", 1000);
  state.gameStage = "stage:in-game"; state.gameSubStage = "sub:playing";
  state.players[1].isPlaying = true;
  state.players[1].recovery = { controller: "bot", controlRevision: 1, returnRequested: false, excluded: false };
  state.players[0].hand = [1, 4, 9].map((number, i) => ({ id: `foreign${i}`, number, isRevealed: false }));
  state.players[1].hand = [2, 5, 8].map((number, i) => ({ id: `own${i}`, number, isRevealed: false }));
  state.publicCards = [{ id: "public", number: 5, isRevealed: false }, { id: "", number: 1, isRevealed: false }];
  return state;
}
const project = (state = fixture()) => toPublicState(state, "bot", 1000);

test.each(["human", "missing-recovery"])("no intent for a %s viewer even on their active turn", controller => {
  const view = project();
  if (controller === "human") view.players[1].recovery!.controller = "human";
  else delete view.players[1].recovery;
  expect(chooseBotReveal(view, () => 0)).toBeNull();
});

test.each(["lobby", "results", "settling", "out-of-turn"])("no intent while %s", kind => {
  const view = project();
  if (kind === "lobby") view.gameStage = "stage:lobby";
  if (kind === "results") view.gameStage = "stage:game-over";
  if (kind === "settling") view.gameSubStage = "sub:settling";
  if (kind === "out-of-turn") view.players[1].isPlaying = false;
  expect(chooseBotReveal(view, () => 0)).toBeNull();
});

test("enumerates only hidden public and min/max endpoints, deduplicating sole hidden cards", () => {
  const view = project(); view.players[1].hand = [view.players[1].hand[1]];
  const choices = Array.from({ length: 4 }, (_, i) => chooseBotReveal(view, max => { expect(max).toBe(4); return i; }));
  expect(choices).toEqual([
    { type: "reveal-public", cardId: "public" },
    { type: "reveal-player", targetPlayerId: "host", minMax: "min" },
    { type: "reveal-player", targetPlayerId: "host", minMax: "max" },
    { type: "reveal-player", targetPlayerId: "bot", minMax: "min" },
  ]);
});

test("prefers a matching known own legal endpoint, never an interior card", () => {
  const state = fixture(); state.publicCards![0].isRevealed = true;
  const view = project(state);
  expect(chooseBotReveal(view, () => 0)).toEqual({ type: "reveal-player", targetPlayerId: "host", minMax: "min" });
  view.players[1].hand[0].isRevealed = true;
  expect(chooseBotReveal(view, () => { throw new Error("should prefer known match"); })).toEqual({ type: "reveal-player", targetPlayerId: "bot", minMax: "min" });
});

test("matching own maximum is preferred and revealed/empty public slots are never candidates", () => {
  const state = fixture(); state.publicCards![0] = { id: "shown", number: 8, isRevealed: true };
  expect(chooseBotReveal(project(state), () => 0)).toEqual({ type: "reveal-player", targetPlayerId: "bot", minMax: "max" });
  state.players[1].hand = [];
  const view = project(state); view.players[0].hand[0].isRevealed = true;
  expect(chooseBotReveal(view, maximum => { expect(maximum).toBe(2); return 0; })).toEqual({ type: "reveal-player", targetPlayerId: "host", minMax: "min" });
});

test("empty hands and exhausted table are safe; invalid injected indexes fail closed", () => {
  const view = project(); view.players.forEach(p => { p.hand = []; }); view.publicCards = [];
  expect(chooseBotReveal(view, () => { throw new Error("no choices"); })).toBeNull();
  for (const index of [-1, 1.5, NaN, Infinity, 99]) expect(chooseBotReveal(project(), () => index)).toBeNull();
});

test("real projections are independent of foreign hidden values, immutable and without memory", () => {
  const first = fixture(), second = fixture();
  second.players[0].hand.forEach((card, i) => { card.number = [3, 6, 12][i]; });
  second.publicCards![0].number = 11;
  const a = project(first), b = project(second), before = structuredClone(a);
  expect(a).toEqual(b);
  expect(a.players[0].hand.every(card => !("number" in card))).toBe(true);
  for (let index = 0; index < 5; index++) expect(chooseBotReveal(a, () => index)).toEqual(chooseBotReveal(b, () => index));
  chooseBotReveal(project(), () => 4);
  expect(chooseBotReveal(a, () => 0)).toEqual({ type: "reveal-public", cardId: "public" });
  expect(a).toEqual(before); expect(a).not.toHaveProperty("history");
});
