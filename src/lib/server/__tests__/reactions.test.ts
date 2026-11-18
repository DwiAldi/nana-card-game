import { describe, expect, test } from "vitest";
import type { ServerState } from "@/types";
import { isReactionKind, REACTIONS, REACTION_DURATION_MS, type ReactionKind } from "@/lib/reactions";
import { recoveryOf } from "@/lib/room-recovery";
import { applyGameAction, createGameState, type GameAction } from "../game-engine";
import { applyReaction, clearExpiredReactions, ReactionCooldownError } from "../reactions";
import { normalizeGameState } from "../game-repository";
import { toPublicState } from "../public-state";
import { applyRecoveryAction } from "../recovery-actions";
import { reconcileRecovery } from "../recovery-state";
import { reconcileRoom } from "../room-reconciliation";

const NOW = 100_000, HOST = "a".repeat(32), GUEST = "b".repeat(32), ID = "0123456789abcdef01234567";
const tokens = (state: ServerState, id = GUEST) => ({ roundNumber: state.roundNumber ?? 1, controlRevision: recoveryOf(state.players.find(p => p.id === id)!).controlRevision });
function action(state: ServerState, intent: GameAction, id = HOST, now = NOW) {
  const next = applyGameAction(state, intent, id, now, undefined, intent.type === "join" ? undefined : { kind: "human", ...tokens(state, id) });
  return { ...next, revision: (state.revision ?? 0) + 1 };
}
function room() {
  return action(createGameState("reactions1", HOST, "Host", NOW), { type: "join", name: "Guest" }, GUEST);
}
const slot = (expiresAt = NOW + 3000) => ({ id: ID, kind: "nice" as const, expiresAt });
const send = (state: ServerState, now = NOW, kind: ReactionKind = "nice") => applyReaction(state, kind, GUEST, tokens(state), now, () => ID);
function denied(state: ServerState, run: () => unknown) {
  const before = structuredClone(state);
  expect(run).toThrow();
  expect(state).toEqual(before);
}

describe("ephemeral seat reactions", () => {
  test("closed client-safe palette", () => {
    expect(REACTION_DURATION_MS).toBe(3000);
    expect(REACTIONS).toEqual({ nice: { emoji: "👏", caption: "Nice one!" }, laugh: { emoji: "😂", caption: "Haha" }, wow: { emoji: "😮", caption: "Wow!" }, think: { emoji: "🤔", caption: "Thinking…" }, oops: { emoji: "😅", caption: "Oops" }, love: { emoji: "❤️", caption: "Love it" } });
    for (const value of ["constructor", "toString", "__proto__", "unknown", null, {}, []]) expect(isReactionKind(value)).toBe(false);
    for (const value of Object.keys(REACTIONS)) expect(isReactionKind(value)).toBe(true);
  });
  test.each(["stage:lobby", "stage:in-game", "stage:game-over"] as const)("all six kinds work out of turn in %s", stage => {
    for (const kind of Object.keys(REACTIONS) as ReactionKind[]) {
      const state = room(); state.gameStage = stage; state.players[0].isPlaying = true;
      const before = structuredClone(state), next = send(state, NOW, kind);
      expect(next).toEqual({ ...state, players: [state.players[0], { ...state.players[1], reaction: { id: ID, kind, expiresAt: NOW + 3000 } }] });
      expect(state).toEqual(before);
    }
  });
  test.each(["foreign", "excluded", "bot", "future", "stage", "round", "control", "bad-round", "bad-control"])("rejects %s authority without cleanup", failure => {
    const state = room(); state.players[0].reaction = slot(NOW);
    const expected = tokens(state); let actor = GUEST;
    if (failure === "foreign") actor = "foreign";
    if (failure === "excluded") state.players[1].recovery!.excluded = true;
    if (failure === "bot") state.players[1].recovery!.controller = "bot";
    if (failure === "future") state.players[1].lastSeenAt = NOW + 1;
    if (failure === "stage") state.gameStage = "stage:unknown";
    if (failure === "round") expected.roundNumber++;
    if (failure === "control") expected.controlRevision++;
    if (failure === "bad-round") expected.roundNumber = NaN;
    if (failure === "bad-control") expected.controlRevision = -1;
    denied(state, () => applyReaction(state, "nice", actor, expected, NOW, () => ID));
  });
  test.each([-1, NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1, Number.MAX_SAFE_INTEGER - 2999, Number.MAX_SAFE_INTEGER])("rejects invalid/overflow time %s immutably", now => {
    const state = room(); denied(state, () => send(state, now));
  });
  test.each(["constructor", "__proto__", "toString", "other", null, [], {}].map(value => [value]))("rejects invalid kind %s", kind => {
    const state = room(); denied(state, () => send(state, NOW, kind as ReactionKind));
  });
  test.each(["", "a".repeat(23), "a".repeat(25), "A".repeat(24), "g".repeat(24)])("rejects invalid id %s", id => {
    const state = room(); denied(state, () => applyReaction(state, "nice", GUEST, tokens(state), NOW, () => id));
  });
  test("cooldown rounds up, rejects 2999 ms, permits exact 3000 ms, and replaces rather than appends", () => {
    const first = send(room()); first.players[0].reaction = slot(NOW);
    for (const [elapsed, seconds] of [[0, 3], [1, 3], [1000, 2], [2999, 1]]) {
      const before = structuredClone(first);
      try { send(first, NOW + elapsed); expect.fail("must reject"); } catch (error) {
        expect(error).toBeInstanceOf(ReactionCooldownError);
        expect(error).toMatchObject({ status: 429, retryAfterSeconds: seconds });
      }
      expect(first).toEqual(before);
    }
    const next = send(first, NOW + 3000, "love");
    expect(next.players[1].reaction).toEqual({ id: ID, kind: "love", expiresAt: NOW + 6000 });
    expect(next.players[0]).not.toHaveProperty("reaction");
    expect(next.messages).toEqual(first.messages); expect(next).not.toHaveProperty("history");
  });
  test.each(["sub:settling", "sub:playing"] as const)("send never reconciles overdue %s, expired host or due bot", substage => {
    const state = action(room(), { type: "join", name: "Bot owner" }, "third");
    state.gameStage = "stage:in-game"; state.gameSubStage = substage; state.timestamp = 1;
    state.players[0].lastSeenAt = 1; state.recoveryInitializedAt = 1;
    state.players[2].recovery!.controller = "bot"; state.players[2].isPlaying = true;
    state.botDueAt = 2; state.players[1].wins = 5; state.players[1].rematchReady = true;
    state.publicCards = [{ id: "public", number: 7, isRevealed: substage === "sub:settling" }];
    const before = structuredClone(state), next = send(state);
    expect(next).toEqual({ ...before, players: before.players.map(p => p.id === GUEST ? { ...p, reaction: slot() } : p) });
    expect(state).toEqual(before);
  });
  test("heartbeat and legacy initialization are the only other send changes", () => {
    const state = room(); delete state.recoveryInitializedAt; delete state.players[1].recovery;
    state.players[1].lastSeenAt = NOW - 20_000;
    const next = send(state);
    expect(next.recoveryInitializedAt).toBe(NOW);
    expect(next.players[1].lastSeenAt).toBe(NOW);
    expect(next.players[1].recovery).toEqual(recoveryOf(state.players[1]));
  });
  test("cleanup is immutable, bounded to slots and idempotent", () => {
    const state = room(); state.players[0].reaction = slot(NOW); state.players[1].reaction = slot();
    const before = structuredClone(state), next = clearExpiredReactions(state, NOW);
    expect(next.players[0]).not.toHaveProperty("reaction"); expect(next.players[1].reaction).toEqual(slot());
    expect(clearExpiredReactions(next, NOW)).toBe(next); expect(state).toEqual(before);
  });
  test.each(["poll", "action"] as const)("authenticated %s pipeline cleans expired slots only after membership", kind => {
    const state = room(); state.players[0].reaction = slot(NOW);
    const options = kind === "poll" ? { kind } : { kind, action: { type: "ready" as const, timerRevision: 0, isReady: true }, context: { kind: "human" as const, ...tokens(state) } };
    denied(state, () => reconcileRoom(state, "foreign", NOW, options));
    expect(reconcileRoom(state, GUEST, NOW, options).players[0]).not.toHaveProperty("reaction");
  });
});

describe("reaction storage and public boundary", () => {
  test("legacy absence and all valid kinds normalize to fresh objects", () => {
    expect(normalizeGameState(room())?.players[0]).not.toHaveProperty("reaction");
    for (const kind of Object.keys(REACTIONS) as ReactionKind[]) {
      const state = room(); state.players[0].reaction = { ...slot(3000), kind };
      const normalized = normalizeGameState(state)!;
      expect(normalized.players[0].reaction).toEqual(state.players[0].reaction);
      expect(normalized.players[0].reaction).not.toBe(state.players[0].reaction);
    }
  });
  test.each([[], null, { ...slot(), caption: "injected" }, { ...slot(), senderId: HOST }, { ...slot(), kind: "constructor" }, { ...slot(), kind: "__proto__" }, { ...slot(), kind: "unknown" }, { ...slot(), id: "A".repeat(24) }, { ...slot(), expiresAt: 2999 }, { ...slot(), expiresAt: 3.5 }, { ...slot(), expiresAt: Number.MAX_SAFE_INTEGER + 1 }, Object.assign(Object.create({ injected: true }), slot()), JSON.parse('{"id":"0123456789abcdef01234567","kind":"nice","expiresAt":103000,"__proto__":{}}')].map(value => [value]))("schema rejects malformed slot %#", reaction => {
    const state = room(); Object.assign(state.players[0], { reaction });
    expect(normalizeGameState(state)).toBeNull();
  });
  test.each(["live", "expired", "disconnected", "future", "bot", "excluded"])("projection handles %s with fresh whitelisted fields and private hands", condition => {
    const state = room(); const player = state.players[1]; player.reaction = slot();
    player.hand = [{ id: "secret", number: 7, isRevealed: false }];
    Object.assign(player.reaction, { caption: "injected", senderId: HOST, history: [7] });
    if (condition === "expired") player.reaction.expiresAt = NOW;
    if (condition === "disconnected") { player.lastSeenAt = 0; state.recoveryInitializedAt = 0; }
    if (condition === "future") player.lastSeenAt = NOW + 1;
    if (condition === "bot") player.recovery!.controller = "bot";
    if (condition === "excluded") player.recovery!.excluded = true;
    const view = toPublicState(state, HOST, NOW);
    if (condition === "live") { expect(view.players[1].reaction).toEqual(slot()); expect(view.players[1].reaction).not.toBe(player.reaction); }
    else expect(view.players[1]).not.toHaveProperty("reaction");
    expect(view.players[1].hand).toEqual([{ id: "secret", isRevealed: false }]);
    expect(view).not.toHaveProperty("history"); expect(view).not.toHaveProperty("cardDeck");
    expect(player.reaction).toHaveProperty("caption");
  });
});

describe("reaction lifecycle", () => {
  test("fresh initial deal and rematch clear slots", () => {
    let state = send(room()); state = action(state, { type: "ready", timerRevision: 0, isReady: true }, GUEST);
    state = action(state, { type: "start", timerRevision: 0 }); expect(state.players.every(p => !p.reaction)).toBe(true);
    state = send(state); state.gameStage = "stage:game-over";
    state.roundResult = { roundNumber: 1, winnerId: HOST, reason: "sevens" };
    state = action(state, { type: "rematch-ready", timerRevision: 0, roundNumber: 1, isReady: true });
    state = action(state, { type: "rematch-ready", timerRevision: 0, roundNumber: 1, isReady: true }, GUEST);
    state = action(state, { type: "rematch-start", timerRevision: 0, roundNumber: 1 }); expect(state.players.every(p => !p.reaction)).toBe(true);
  });
  test.each(["substitute-bot", "remove-seat"] as const)("%s clears target without clearing host slot", type => {
    const state = room(); state.players.forEach(p => { p.reaction = slot(); });
    state.gameStage = type === "substitute-bot" ? "stage:in-game" : "stage:game-over";
    state.players[1].lastSeenAt = 0; state.recoveryInitializedAt = 0;
    const next = applyRecoveryAction(state, { type, targetPlayerId: GUEST, targetControlRevision: tokens(state).controlRevision }, HOST, tokens(state, HOST), NOW);
    expect(next.players[1]).not.toHaveProperty("reaction"); expect(next.players[0].reaction).toEqual(slot());
    expect(state.players[1].reaction).toEqual(slot());
  });
  test("lobby removal drops the slot along with the seat", () => {
    const state = room(); state.players[1].reaction = slot(); state.players[1].lastSeenAt = 0; state.recoveryInitializedAt = 0;
    const next = applyRecoveryAction(state, { type: "remove-seat", targetPlayerId: GUEST, targetControlRevision: tokens(state).controlRevision }, HOST, tokens(state, HOST), NOW);
    expect(next.players.map(p => p.id)).toEqual([HOST]); expect(state.players[1].reaction).toEqual(slot());
  });
  test("safe human handback clears its slot; host election alone preserves slots", () => {
    const state = room(); state.gameStage = "stage:in-game"; state.gameSubStage = "sub:playing";
    state.players.forEach(p => { p.reaction = slot(); });
    state.players[1].recovery = { ...recoveryOf(state.players[1]), controller: "bot", returnRequested: true };
    const next = reconcileRecovery(state, NOW);
    expect(next.players[1]).not.toHaveProperty("reaction"); expect(next.players[0].reaction).toEqual(slot());
    const election = room(); election.players.forEach(p => { p.reaction = slot(); });
    election.players[0].lastSeenAt = 0; election.recoveryInitializedAt = 0;
    const transferred = reconcileRecovery(election, NOW);
    expect(transferred.players[1].isHost).toBe(true); expect(transferred.players.map(p => p.reaction)).toEqual([slot(), slot()]);
  });
});
