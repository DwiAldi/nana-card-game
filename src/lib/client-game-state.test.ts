import { expect, test } from "vitest";
import type { PublicGameState } from "@/types";
import { acceptConfirmedState } from "./client-game-state";

const snapshot = (roundNumber: number, gameStage: PublicGameState["gameStage"]): PublicGameState => ({ gameId: "room1234", viewerId: "me", timestamp: 1, players: [], publicCards: [], messages: [], roundNumber, gameStage });
test("stored revisions and equal-revision projection times never go backwards", () => {
  const current = { ...snapshot(2, "stage:in-game"), revision: 8, serverNow: 2000 };
  for (const incoming of [
    { ...current, revision: 7 },
    { ...current, revision: undefined },
    { ...current, serverNow: 1999 },
    { ...current, serverNow: undefined },
    { ...current, roundNumber: 3, revision: 7 },
  ]) expect(acceptConfirmedState(current, incoming)).toBe(current);
  const fresh = { ...current, serverNow: 2001 };
  expect(acceptConfirmedState(current, fresh)).toBe(fresh);
});
test("delayed same-round and revisionless snapshots cannot restore old host, controller or exclusion", () => {
  const old = { ...snapshot(1, "stage:game-over"), revision: 4, serverNow: 1000, players: [
    { id: "oldhost", name: "Host", seat: 1, isHost: true, isReady: false, isConnected: false, isWinner: false, isPlaying: false, hand: [], collection: [], recovery: { controller: "human" as const, controlRevision: 1, excluded: false, returnRequested: false } },
  ] };
  const current = { ...old, revision: 5, serverNow: 2000, players: old.players.map(player => ({
    ...player, isHost: false, recovery: { ...player.recovery, controller: "bot" as const, controlRevision: 5, excluded: true },
  })) };
  expect(acceptConfirmedState(current, old)).toBe(current);
  expect(acceptConfirmedState(current, { ...old, revision: undefined, serverNow: 3000 })).toBe(current);
  const stalePresence = { ...current, serverNow: 1999, players: current.players.map(player => ({ ...player, isConnected: true })) };
  expect(acceptConfirmedState(current, stalePresence)).toBe(current);
  const nextRound = { ...snapshot(2, "stage:in-game"), revision: 6, serverNow: 3000 };
  expect(acceptConfirmedState(current, nextRound)).toBe(nextRound);
});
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
