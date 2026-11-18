import { expect, test } from "vitest";
import type { ServerState } from "@/types";
import { applyGameAction, createGameState } from "../game-engine";
import { createRoomReconciler, reconcileRoom, type RoomReconciliationOptions } from "../room-reconciliation";

const NOW = 70_000;
function room(): ServerState {
  let state = createGameState("botroom1", "host", "Host", 1000);
  state = applyGameAction(state, { type: "join", name: "Bot" }, "bot", 1000);
  state.gameStage = "stage:in-game"; state.gameSubStage = "sub:playing";
  state.players[0].lastSeenAt = NOW;
  state.players[1].isPlaying = true;
  state.players[1].recovery = { controller: "bot", controlRevision: 2, returnRequested: false, excluded: false };
  state.players[0].hand = [{ id: "foreign", number: 9, isRevealed: false }];
  state.players[1].hand = [{ id: "own", number: 5, isRevealed: false }];
  state.publicCards = [5, 5, 9].map((number, i) => ({ id: `public${i}`, number, isRevealed: false }));
  return state;
}
const poll = (state: ServerState, now = NOW, owner = "host") => reconcileRoom(state, owner, now, { kind: "poll", randomIndex: () => 0 });
const revealed = (state: ServerState) => [...state.publicCards!, ...state.players.flatMap(p => p.hand)].filter(c => c.isRevealed).length;

test("a chat-only factory derives context once and rejects changed control or round on retry", () => {
  const state = room();
  const chat = createRoomReconciler("bot", NOW, { kind: "chat", action: { type: "chat", message: "hello" } });
  expect(chat(state).messages[0].content).toBe("hello");
  const heartbeat = structuredClone(state); heartbeat.players[1].lastSeenAt = NOW;
  expect(chat(heartbeat).messages[0].content).toBe("hello");
  const control = structuredClone(state); control.players[1].recovery!.controlRevision++;
  expect(() => chat(control)).toThrow(/control changed/i);
  const round = structuredClone(state); round.roundNumber = 2;
  expect(() => chat(round)).toThrow(/control changed/i);
  expect(state.messages).toEqual([]);
});

test("chat-only authority cannot supply fallback context to game controls", () => {
  const state = room();
  // Type and runtime boundaries both forbid a context-free control action.
  // @ts-expect-error chat factories accept only chat actions
  const disguised: RoomReconciliationOptions = { kind: "chat", action: { type: "start", timerRevision: 0 } };
  // @ts-expect-error control factories require explicit displayed context
  const missing: RoomReconciliationOptions = { kind: "action", action: { type: "start", timerRevision: 0 } };
  expect(() => createRoomReconciler("host", NOW, disguised)(state)).toThrow(/context/i);
  expect(() => createRoomReconciler("host", NOW, missing)(state)).toThrow(/context/i);
});

test("schedules once, waits one second, reveals at most one per poll and preserves input", () => {
  const state = room(), before = structuredClone(state);
  const scheduled = poll(state); expect(scheduled.botDueAt).toBe(NOW + 1000); expect(state).toEqual(before);
  expect(poll(scheduled, NOW + 999).botDueAt).toBe(NOW + 1000);
  const one = poll(scheduled, NOW + 1000); expect(revealed(one)).toBe(1); expect(one.botDueAt).toBe(NOW + 2000);
  expect(revealed(poll(one, NOW + 1000))).toBe(1);
  const two = poll(one, NOW + 2000); expect(revealed(two)).toBe(2);
});

test("existing two-second settlement is separate from one-second bot reveals", () => {
  let state = room(); state.botDueAt = NOW;
  state.publicCards![0].isRevealed = true; state.publicCards![1].isRevealed = true;
  state = poll(state); expect(state.gameSubStage).toBe("sub:settling"); expect(state.botDueAt).toBeUndefined();
  expect(poll(state, NOW + 2000).gameSubStage).toBe("sub:settling");
  const settled = poll(state, NOW + 2001);
  expect(settled.gameSubStage).toBe("sub:playing"); expect(settled.players[0].isPlaying).toBe(true);
  expect(settled.players[1].collection).toHaveLength(3); expect(settled.botDueAt).toBeUndefined();
});

test("no live owner pauses; a sole returning bot owner can finish a partial challenge", () => {
  const state = room(); state.players[0].lastSeenAt = 1000; state.players[1].lastSeenAt = NOW + 100;
  state.botDueAt = NOW; state.publicCards![0].isRevealed = true;
  // Future heartbeat is not connected, including the polling owner's timestamp.
  expect(revealed(poll(state, NOW, "bot"))).toBe(1);
  state.players[1].lastSeenAt = 1000; state.players[1].recovery!.returnRequested = true;
  const next = poll(state, NOW, "bot");
  expect(revealed(next)).toBe(2); expect(next.players[1].recovery!.controller).toBe("bot");
});

test("handback precedes a due reveal and results never auto-rematch", () => {
  const state = room(); state.botDueAt = NOW; state.players[1].lastSeenAt = NOW; state.players[1].recovery!.returnRequested = true;
  const next = poll(state); expect(revealed(next)).toBe(0); expect(next.botDueAt).toBeUndefined();
  expect(next.players[1].recovery!.controller).toBe("human");
  state.gameStage = "stage:game-over"; state.players.forEach(p => { p.rematchReady = true; });
  expect(poll(state).gameStage).toBe("stage:game-over");
});

test("settlement exposes the earliest safe handback boundary without another bot move", () => {
  const state = room(); state.gameSubStage = "sub:settling"; state.timestamp = NOW - 2001;
  state.botDueAt = NOW; state.players[1].lastSeenAt = NOW; state.players[1].recovery!.returnRequested = true;
  state.publicCards![0].isRevealed = true; state.publicCards![2].isRevealed = true;
  const next = poll(state);
  expect(next.players[1].recovery).toMatchObject({ controller: "human", returnRequested: false });
  expect(next.players[0].isPlaying).toBe(true); expect(revealed(next)).toBe(0); expect(next.botDueAt).toBeUndefined();
});

test("settlement into another bot turn schedules a fresh second, not an immediate reveal", () => {
  const state = room(); state.gameSubStage = "sub:settling"; state.timestamp = NOW - 2001;
  state.botDueAt = NOW;
  state.players.push({ ...structuredClone(state.players[1]), id: "nextbot", seat: 3, isPlaying: false });
  state.publicCards![0].isRevealed = true; state.publicCards![2].isRevealed = true;
  const next = poll(state);
  expect(next.players[2].isPlaying).toBe(true); expect(revealed(next)).toBe(0); expect(next.botDueAt).toBe(NOW + 1000);
});

test("auth gates precede initialization or heartbeat, including excluded members", () => {
  const state = room(); delete state.recoveryInitializedAt;
  expect(() => poll(state, NOW, "missing")).toThrow();
  state.players[0].recovery!.excluded = true;
  expect(() => poll(state)).toThrow(); expect(state.recoveryInitializedAt).toBeUndefined();
});

test("legacy initialization, heartbeat throttle and host election run even on fresh polls", () => {
  const state = room(); delete state.recoveryInitializedAt;
  expect(poll(state).recoveryInitializedAt).toBe(NOW);
  const ready = room(); ready.players[1].recovery!.controller = "human"; ready.players[0].lastSeenAt = 1000;
  const next = poll(ready, NOW, "bot"); expect(next.players[1].isHost).toBe(true);
  expect(poll(next, NOW + 4999, "bot").players[1].lastSeenAt).toBe(NOW);
  expect(poll(next, NOW + 5000, "bot").players[1].lastSeenAt).toBe(NOW + 5000);
});

test("action path executes the guarded human action only, with no preceding bot move", () => {
  const state = room(); state.botDueAt = NOW;
  const next = reconcileRoom(state, "host", NOW, { kind: "action", action: { type: "chat", message: "hello" }, context: { kind: "human", roundNumber: 1, controlRevision: 0 } });
  expect(next.messages[0].content).toBe("hello"); expect(revealed(next)).toBe(0);
  expect(() => reconcileRoom(state, "host", NOW, { kind: "action", action: { type: "chat", message: "stale" }, context: { kind: "human", roundNumber: 2, controlRevision: 0 } })).toThrow();
});

test.each(["turn", "round", "control", "due", "card"])("WATCH retry skips stale %s bot work instead of revealing another card", change => {
  const state = room(); state.botDueAt = NOW;
  const reconcile = createRoomReconciler("host", NOW, { kind: "poll", randomIndex: () => 0 });
  expect(revealed(reconcile(state))).toBe(1);
  const fresh = structuredClone(state);
  if (change === "turn") { fresh.players[1].isPlaying = false; fresh.players[0].isPlaying = true; }
  if (change === "round") fresh.roundNumber = 2;
  if (change === "control") fresh.players[1].recovery!.controlRevision++;
  if (change === "due") fresh.botDueAt = NOW - 1;
  if (change === "card") fresh.publicCards![0].isRevealed = true;
  const before = revealed(fresh); expect(revealed(reconcile(fresh))).toBe(before);
});

test("retry pins a player endpoint's concrete card; same-target heartbeat/chat retry is safe", () => {
  const state = room(); state.botDueAt = NOW;
  state.players[0].hand.push({ id: "foreign2", number: 10, isRevealed: false });
  const reconcile = createRoomReconciler("host", NOW, { kind: "poll", randomIndex: () => 3 });
  const first = reconcile(state); expect(first.players[0].hand[0].isRevealed).toBe(true);
  const fresh = structuredClone(state); fresh.players[0].hand[0].isRevealed = true;
  expect(reconcile(fresh).players[0].hand[1].isRevealed).toBe(false);
  const chat = structuredClone(state); chat.messages.push({ playerName: "Host", content: "hello", timestamp: NOW });
  expect(reconcile(chat).players[0].hand[0].isRevealed).toBe(true);
});

test("requesting return during a partial challenge retains the current bot deadline", () => {
  const state = room(); state.botDueAt = NOW + 100;
  state.publicCards![0].isRevealed = true;
  const next = reconcileRoom(state, "bot", NOW, { kind: "action", action: { type: "request-control" }, context: { kind: "human", roundNumber: 1, controlRevision: 2 } });
  expect(next.players[1].recovery!.returnRequested).toBe(true);
  expect(next.botDueAt).toBe(NOW + 100);
});

test("human retry pins concrete min/max card and current turn; stale supplied card is rejected", () => {
  const state = room(); state.players[0].isPlaying = true; state.players[1].isPlaying = false;
  state.players[0].hand.push({ id: "foreign2", number: 10, isRevealed: false });
  const options = { kind: "action" as const, action: { type: "reveal-player" as const, targetPlayerId: "host", minMax: "min" as const }, context: { kind: "human" as const, roundNumber: 1, controlRevision: 0 }, timerRevision: 0 };
  const reconcile = createRoomReconciler("host", NOW, options);
  expect(reconcile(state).players[0].hand[0].isRevealed).toBe(true);
  const fresh = structuredClone(state); fresh.players[0].hand[0].isRevealed = true;
  expect(() => reconcile(fresh)).toThrow(/selected card changed/i);
  fresh.players[0].isPlaying = false; fresh.players[1].isPlaying = true;
  expect(() => reconcile(fresh)).toThrow(/active turn changed/i);
  expect(() => reconcileRoom(state, "host", NOW, { ...options, action: { ...options.action, selectedCardId: "stale" } })).toThrow(/selected card changed/i);
});

test.each([NaN, -1, 1.5, Number.MAX_SAFE_INTEGER])("invalid/overflow clock %s fails safely without mutation", now => {
  const state = room(), before = structuredClone(state);
  expect(() => poll(state, now)).toThrow(); expect(state).toEqual(before);
});

test("legacy state-returning reconciliation observes timed deadlines and never repairs a missing active choice", () => {
  const state = room(); state.revealTimerSeconds = 30;
  state.players[0].id = "a".repeat(32); state.players[1].id = "b".repeat(32);
  state.revealChoice = { id: "c".repeat(24), playerId: state.players[1].id, roundNumber: 1, controlRevision: 2, expiresAt: NOW + 30000, startedByTimeout: false };
  expect(poll(state, NOW, state.players[0].id).revealChoice).toEqual(state.revealChoice);
  const next = poll(state, NOW + 30000, state.players[0].id);
  expect(next.revealChoice).toMatchObject({ playerId: state.players[0].id, expiresAt: NOW + 60000 });
  expect(revealed(next)).toBe(0);
  delete state.revealChoice;
  expect(() => poll(state, NOW, state.players[0].id)).toThrow(/missing/i);
});
