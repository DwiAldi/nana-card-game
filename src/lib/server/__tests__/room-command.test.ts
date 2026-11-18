import { expect, test, vi } from "vitest";
import type { ServerState } from "@/types";
import { createGameState, type GameAction } from "../game-engine";
import { createRoomCommand } from "../room-command";
import { applyReaction } from "../reactions";
import type { GameTransitionResult } from "../game-repository";

const host = "a".repeat(32), guest = "b".repeat(32);
const choiceId = "c".repeat(24);
const makeId = () => "d".repeat(24);
function room(): ServerState {
  const state = createGameState("room1234", host, "Host", 1000);
  state.players.push({ ...structuredClone(state.players[0]), id: guest, name: "Guest", seat: 2, isHost: false });
  state.gameStage = "stage:in-game"; state.gameSubStage = "sub:playing";
  state.revealTimerSeconds = 30; state.players[0].isPlaying = true;
  state.publicCards = [1, 2, 3].map(n => ({ id: String(n).repeat(24), number: 5, isRevealed: false }));
  state.revealChoice = { id: choiceId, playerId: host, roundNumber: 1, controlRevision: 0, expiresAt: 31000, startedByTimeout: false };
  return state;
}
const reveal = { kind: "action" as const, action: { type: "reveal-public" as const, cardId: "1".repeat(24) }, context: { kind: "human" as const, roundNumber: 1, controlRevision: 0 }, timerRevision: 0, choiceId, makeChoiceId: makeId };
function unwrap(result: GameTransitionResult): ServerState { return "state" in result ? result.state : result; }

test("exact deadline commits one timeout before rejecting a late reveal, preserving cleanup and heartbeat", async () => {
  const state = room(); state.publicCards![0].isRevealed = true;
  state.players[0].reaction = { id: "e".repeat(24), kind: "wow", expiresAt: 30000 };
  const before = structuredClone(state);
  const command = createRoomCommand(host, () => 31000, reveal);
  const result = await command.transition(state), next = unwrap(result);
  expect(result).toMatchObject({ preserveIdleExpiry: true });
  expect(command.rejection()?.status).toBe(409);
  expect(next.players.map(p => p.isPlaying)).toEqual([false, true]);
  expect(next.players[0].lastSeenAt).toBe(31000); expect(next.players[0].reaction).toBeUndefined();
  expect(next.publicCards!.every(c => !c.isRevealed)).toBe(true);
  expect(next.revealChoice).toMatchObject({ playerId: guest, expiresAt: 61000, startedByTimeout: true });
  expect(state).toEqual(before);
});

test("fresh retry clock expires a previously acceptable reveal; provisional rejection resets each attempt", async () => {
  let now = 30999; const clock = vi.fn(() => now);
  const command = createRoomCommand(host, clock, reveal);
  expect(unwrap(await command.transition(room())).publicCards![0].isRevealed).toBe(true);
  expect(command.rejection()).toBeUndefined();
  now = 31000;
  expect(unwrap(await command.transition(room())).publicCards![0].isRevealed).toBe(false);
  expect(command.rejection()?.status).toBe(409);
  now = 30999;
  await command.transition(room()); expect(command.rejection()).toBeUndefined();
  expect(clock).toHaveBeenCalledTimes(3);
});

test("accepted continuing reveal resets choice; invalid targets and missing/stale displayed tokens do not", async () => {
  const state = room();
  const next = unwrap(await createRoomCommand(host, 2000, reveal).transition(state));
  expect(next.revealChoice).toMatchObject({ id: makeId(), expiresAt: 32000 });
  for (const patch of [{ choiceId: undefined }, { choiceId: "f".repeat(24) }, { timerRevision: 1 }, { action: { ...reveal.action, cardId: "9".repeat(24) } }]) {
    await expect(Promise.resolve().then(() => createRoomCommand(host, 2000, { ...reveal, ...patch }).transition(state))).rejects.toThrow();
  }
  expect(state.revealChoice!.expiresAt).toBe(31000);
});

test("timed retry cannot reinterpret the same seat's next choice, while Off needs no choice authority", async () => {
  const command = createRoomCommand(host, 2000, reveal); await command.transition(room());
  const changed = room(); changed.revealChoice!.id = "f".repeat(24);
  await expect(Promise.resolve().then(() => command.transition(changed))).rejects.toThrow(/choice/i);
  const off = room(); off.revealTimerSeconds = 0; delete off.revealChoice;
  expect(unwrap(await createRoomCommand(host, 2000, { ...reveal, choiceId: undefined }).transition(off)).publicCards![0].isRevealed).toBe(true);
});

test("foreign and excluded owners cannot commit a due timeout", async () => {
  const state = room();
  await expect(Promise.resolve().then(() => createRoomCommand("f".repeat(32), 31000, reveal).transition(state))).rejects.toThrow();
  state.players[0].recovery!.excluded = true;
  await expect(Promise.resolve().then(() => createRoomCommand(host, 31000, reveal).transition(state))).rejects.toThrow();
});

test("long absence expires only once, without dispatching a due bot", async () => {
  const state = room(); state.players[1].recovery!.controller = "bot"; state.botDueAt = 1;
  const command = createRoomCommand(host, 900000, { kind: "poll", makeChoiceId: makeId });
  const next = unwrap(await command.transition(state));
  expect(next.revealChoice).toMatchObject({ playerId: guest, expiresAt: 930000 });
  expect(next.publicCards!.every(c => !c.isRevealed)).toBe(true); expect(next.botDueAt).toBeUndefined();
});

test.each(["chat", "action"] as const)("valid %s appends after one timeout without further gameplay and retains ordinary activity", async kind => {
  const state = room(); state.players[1].recovery!.controller = "bot"; state.botDueAt = 1;
  const action = { type: "chat" as const, message: "hi" }, makeChoiceId = vi.fn(makeId);
  const options = kind === "chat" ? { kind, action, makeChoiceId } : { kind, action, makeChoiceId, context: reveal.context };
  const command = createRoomCommand(host, 900000, options);
  const result = await command.transition(state), next = unwrap(result);
  expect(next.messages).toEqual([{ playerName: "Host", content: "hi", timestamp: 900000 }]);
  expect(command.rejection()).toBeUndefined();
  expect(result).not.toHaveProperty("preserveIdleExpiry");
  expect(next.revealChoice).toMatchObject({ playerId: guest, expiresAt: 930000, startedByTimeout: true });
  expect(next.players.map(p => p.isPlaying)).toEqual([false, true]);
  expect(next.publicCards!.every(c => !c.isRevealed)).toBe(true);
  expect(next.botDueAt).toBeUndefined(); expect(makeChoiceId).toHaveBeenCalledTimes(1);
  expect(state.messages).toEqual([]);
});

const deferredIntents: GameAction[] = [
  { type: "ready", timerRevision: 0, isReady: true }, { type: "start", timerRevision: 0 },
  { type: "rematch-ready", timerRevision: 0, roundNumber: 1, isReady: true }, { type: "rematch-start", timerRevision: 0, roundNumber: 1 },
  { type: "request-control" }, { type: "substitute-bot", targetPlayerId: guest, targetControlRevision: 0 },
  { type: "remove-seat", targetPlayerId: guest, targetControlRevision: 0 }, { type: "join", name: "Host" },
];
test.each(deferredIntents)("unapplied $type reports a deferred conflict instead of silently succeeding after timeout", async action => {
  const state = room();
  const command = createRoomCommand(host, 31000, { ...reveal, action });
  const result = await command.transition(state), next = unwrap(result);
  expect(command.rejection()?.status).toBe(409);
  expect(result).toMatchObject({ preserveIdleExpiry: true });
  expect(next.revealChoice).toMatchObject({ playerId: guest, expiresAt: 61000 });
  expect(next.players.map(p => p.isPlaying)).toEqual([false, true]);
  expect(next.players[0].isReady).toBe(false);
  expect(next.players[1].recovery).toEqual(state.players[1].recovery);
  expect(next.messages).toEqual([]);
});

test("a chat whose pinned context becomes stale defers 409 without rolling back the timeout", async () => {
  let now = 2000;
  const command = createRoomCommand(host, () => now, { kind: "chat", action: { type: "chat", message: "hi" }, makeChoiceId: makeId });
  await command.transition(room());
  const latest = room(); latest.players[0].recovery!.controlRevision = 1; latest.revealChoice!.controlRevision = 1;
  now = 31000;
  const result = await command.transition(latest);
  expect(command.rejection()?.status).toBe(409);
  expect(result).toMatchObject({ preserveIdleExpiry: true });
  expect(unwrap(result).messages).toEqual([]);
  expect(unwrap(result).revealChoice).toMatchObject({ playerId: guest, expiresAt: 61000 });
});

test("the isolated reaction transition bypasses even an overdue timed choice", () => {
  const state = room();
  const next = applyReaction(state, "nice", host, reveal.context, 31000, makeId);
  expect(next.revealChoice).toEqual(state.revealChoice);
  expect(next.players.map(p => p.isPlaying)).toEqual([true, false]);
  expect(next.players[0].reaction).toMatchObject({ kind: "nice" });
});

test("timed LOW/HIGH retries pin the concrete endpoint and reject instead of rebasing", async () => {
  const state = room();
  state.players[0].hand = [1, 2].map(n => ({ id: String(n + 3).repeat(24), number: n, isRevealed: false }));
  const command = createRoomCommand(host, 2000, { ...reveal, action: { type: "reveal-player", targetPlayerId: host, minMax: "min" } });
  await command.transition(state);
  const fresh = structuredClone(state); fresh.players[0].hand[0].isRevealed = true;
  await expect(Promise.resolve().then(() => command.transition(fresh))).rejects.toThrow(/selected card changed/i);
  expect(fresh.players[0].hand[1].isRevealed).toBe(false);
});

test("no-op presence and chat preserve current choice; chat remains ordinary activity", async () => {
  const state = room();
  const poll = unwrap(await createRoomCommand(host, 2000, { kind: "poll", makeChoiceId: makeId }).transition(state));
  expect(poll).toEqual(state);
  const result = await createRoomCommand(host, 2000, { kind: "chat", action: { type: "chat", message: "hi" }, makeChoiceId: makeId }).transition(state);
  expect(result).not.toHaveProperty("preserveIdleExpiry");
  expect(unwrap(result).revealChoice).toEqual(state.revealChoice);
});

test("settlement wins over an old deadline and starts a new valid interval", async () => {
  const state = room(); state.gameSubStage = "sub:settling"; delete state.revealChoice;
  state.publicCards!.forEach(c => { c.isRevealed = true; });
  const next = unwrap(await createRoomCommand(host, 31000, { kind: "poll", makeChoiceId: makeId }).transition(state));
  expect(next.players[0].collection).toHaveLength(3);
  expect(next.revealChoice).toMatchObject({ playerId: guest, expiresAt: 61000, startedByTimeout: false });
});

test("controller handback replaces choice binding without restarting deadline", async () => {
  const state = room(); state.players[0].isHost = false; state.players[1].isHost = true;
  state.players[0].recovery = { controller: "bot", controlRevision: 2, returnRequested: true, excluded: false };
  state.revealChoice!.controlRevision = 2;
  const next = unwrap(await createRoomCommand(host, 2000, { kind: "poll", makeChoiceId: makeId }).transition(state));
  expect(next.players[0].recovery!.controller).toBe("human");
  expect(next.revealChoice).toMatchObject({ id: makeId(), expiresAt: 31000, controlRevision: next.players[0].recovery!.controlRevision });
});

test("paced bots reveal against a valid current choice and never rebase onto another choice on retry", async () => {
  const state = room(); state.players[0].isHost = false; state.players[1].isHost = true;
  state.players[0].recovery = { controller: "bot", controlRevision: 2, returnRequested: false, excluded: false };
  state.revealChoice!.controlRevision = 2; state.botDueAt = 2000;
  const command = createRoomCommand(guest, 2000, { kind: "poll", randomIndex: () => 0, makeChoiceId: makeId });
  const next = unwrap(await command.transition(state));
  expect(next.publicCards![0].isRevealed).toBe(true);
  expect(next.revealChoice).toMatchObject({ id: makeId(), expiresAt: 32000 });
  expect(next.botDueAt).toBe(3000);
  const changed = structuredClone(state); changed.revealChoice!.id = "f".repeat(24);
  expect(unwrap(await command.transition(changed)).publicCards!.every(c => !c.isRevealed)).toBe(true);
});

test("recovery before a timely reveal cannot grant new displayed choice authority", async () => {
  const state = room(); state.players[0].isHost = false; state.players[1].isHost = true;
  state.players[0].recovery = { controller: "bot", controlRevision: 2, returnRequested: true, excluded: false };
  state.revealChoice!.controlRevision = 2;
  const command = createRoomCommand(host, 2000, { ...reveal, context: { ...reveal.context, controlRevision: 2 } });
  await expect(Promise.resolve().then(() => command.transition(state))).rejects.toThrow(/turn changed/i);
  expect(state.revealChoice!.expiresAt).toBe(31000);
});
