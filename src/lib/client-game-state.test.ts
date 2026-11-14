import { expect, test } from "vitest";
import type { PublicGameState } from "@/types";
import { acceptConfirmedState } from "./client-game-state";

const snapshot = (roundNumber: number, gameStage: PublicGameState["gameStage"]): PublicGameState => ({ gameId: "room1234", viewerId: "me", timestamp: 1, players: [], publicCards: [], messages: [], roundNumber, gameStage });
test("a delayed result response cannot replace an already-started rematch", () => {
  const playing = snapshot(2, "stage:in-game");
  expect(acceptConfirmedState(playing, snapshot(1, "stage:game-over"))).toBe(playing);
});
test("an old playing snapshot cannot reopen a completed round", () => {
  const result = snapshot(2, "stage:game-over");
  expect(acceptConfirmedState(result, snapshot(2, "stage:in-game"))).toBe(result);
});
test("new rounds and same-stage confirmed readiness updates are accepted", () => {
  const next = snapshot(2, "stage:in-game");
  expect(acceptConfirmedState(snapshot(1, "stage:game-over"), next)).toBe(next);
  const vote = snapshot(2, "stage:game-over");
  expect(acceptConfirmedState(snapshot(2, "stage:game-over"), vote)).toBe(vote);
  expect(acceptConfirmedState(undefined, next)).toBe(next);
});
