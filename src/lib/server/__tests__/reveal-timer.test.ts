import { describe, expect, it, vi } from "vitest";
import type { ServerState } from "@/types";
import { configureRevealTimer, expireRevealChoice, syncRevealChoice } from "../reveal-timer";
import { applyGameAction, createGameState, settleIfOverdue } from "../game-engine";

const host = "a".repeat(32);
const guest = "b".repeat(32);
const id = () => "c".repeat(24);
const expected = { roundNumber: 1, controlRevision: 0, timerRevision: 0 };
function lobby(): ServerState {
  const state = createGameState("room1234", host, "Host", 1000);
  state.players.push({ ...structuredClone(state.players[0]), id: guest, name: "Guest", seat: 2, isHost: false, isReady: true, rematchReady: true });
  return state;
}
function playing(): ServerState {
  const state = lobby();
  state.revealTimerSeconds = 30;
  state.gameStage = "stage:in-game";
  state.gameSubStage = "sub:playing";
  state.players[0].isPlaying = true;
  state.publicCards = [1, 2, 3].map(n => ({ id: String(n).repeat(24), number: 5, isRevealed: false }));
  state.revealChoice = { id: "d".repeat(24), playerId: host, roundNumber: 1, controlRevision: 0, expiresAt: 31000, startedByTimeout: false };
  return state;
}

describe("configureRevealTimer", () => {
  it("changes only config and participating human consent, preserving lobby host semantics", () => {
    const state = lobby();
    state.players[0].isReady = true;
    const original = structuredClone(state);
    const next = configureRevealTimer(state, host, 30, expected, 1000);
    expect(next).toEqual({ ...original, revealTimerSeconds: 30, timerRevision: 1, players: [original.players[0], { ...original.players[1], isReady: false, rematchReady: false }] });
    expect(state).toEqual(original);
  });
  it("same value and legacy Off are identity no-ops", () => {
    const state = lobby();
    delete state.revealTimerSeconds;
    delete state.timerRevision;
    expect(configureRevealTimer(state, host, 0, expected, 1000)).toBe(state);
    expect(state.players[1].isReady).toBe(true);
  });
  it("clears host consent at results but preserves bots and excluded seats", () => {
    const state = lobby();
    state.gameStage = "stage:game-over";
    state.players[0].rematchReady = true;
    state.players[1].recovery!.controller = "bot";
    const next = configureRevealTimer(state, host, 60, expected, 1000);
    expect(next.players[0].rematchReady).toBe(false);
    expect(next.players[1]).toEqual(state.players[1]);
    state.players[1].recovery!.controller = "human";
    state.players[1].recovery!.excluded = true;
    expect(configureRevealTimer(state, host, 90, expected, 1000).players[1]).toEqual(state.players[1]);
  });
  it("rejects membership, host, connection, controller, stage and stale tokens", () => {
    expect(() => configureRevealTimer(lobby(), "f".repeat(32), 30, expected, 1000)).toThrow();
    expect(() => configureRevealTimer(lobby(), guest, 30, expected, 1000)).toThrow();
    expect(() => configureRevealTimer(lobby(), host, 30, expected, 100000)).toThrow();
    expect(() => configureRevealTimer(playing(), host, 30, expected, 1000)).toThrow();
    for (const key of ["roundNumber", "controlRevision", "timerRevision"] as const) {
      expect(() => configureRevealTimer(lobby(), host, 30, { ...expected, [key]: 99 }, 1000)).toThrow();
      expect(() => configureRevealTimer(lobby(), host, 30, { ...expected, [key]: NaN }, 1000)).toThrow();
    }
    for (const patch of [{ controller: "bot" as const }, { excluded: true }]) {
      const state = lobby();
      Object.assign(state.players[0].recovery!, patch);
      expect(() => configureRevealTimer(state, host, 30, expected, 1000)).toThrow();
    }
    expect(() => configureRevealTimer(lobby(), host, 1 as 30, expected, 1000)).toThrow();
    const state = lobby(); state.timerRevision = Number.MAX_SAFE_INTEGER;
    expect(() => configureRevealTimer(state, host, 30, { ...expected, timerRevision: state.timerRevision! }, 1000)).toThrow();
  });
});

describe("pure reveal choice lifecycle", () => {
  it("does not mint on observations and rejects a missing active choice", () => {
    const state = playing(); const makeId = vi.fn(id);
    expect(syncRevealChoice(state, structuredClone(state), 2000, makeId).revealChoice).toEqual(state.revealChoice);
    delete state.revealChoice;
    expect(() => syncRevealChoice(state, structuredClone(state), 2000, makeId)).toThrow();
    expect(makeId).not.toHaveBeenCalled();
  });
  it("resets only for accepted continuing card reveals, not revision/time/chat changes", () => {
    const state = playing();
    const unrelated = { ...state, revision: 10, timestamp: 2000, messages: [{ playerName: "Host", content: "hi", timestamp: 2000 }] };
    expect(syncRevealChoice(state, unrelated, 2000, id).revealChoice).toEqual(state.revealChoice);
    const revealed = applyGameAction(state, { type: "reveal-public", cardId: state.publicCards![0].id }, host, 2000);
    expect(syncRevealChoice(state, revealed, 2000, id).revealChoice).toEqual({ ...state.revealChoice, id: id(), expiresAt: 32000, startedByTimeout: false });
    expect(() => applyGameAction(revealed, { type: "reveal-public", cardId: state.publicCards![0].id }, host, 3000)).toThrow();
    expect(state.revealChoice!.expiresAt).toBe(31000);
  });
  it("clears at settlement/results/Off and starts on deal or settled next seat", () => {
    const state = playing();
    const inactive: ServerState[] = [{ ...state, gameSubStage: "sub:settling" }, { ...state, gameStage: "stage:game-over" }, { ...state, revealTimerSeconds: 0 }];
    for (const after of inactive) expect(syncRevealChoice(state, after, 2000, id).revealChoice).toBeUndefined();
    const before = lobby(); before.revealTimerSeconds = 30;
    expect(syncRevealChoice(before, state, 2000, id).revealChoice!.expiresAt).toBe(32000);
    const settling: ServerState = { ...state, gameSubStage: "sub:settling" }; delete settling.revealChoice;
    const settled = settleIfOverdue(settling, host, 4000, id);
    expect(settled.revealChoice).toMatchObject({ id: id(), playerId: guest, expiresAt: 34000 });
    expect(syncRevealChoice(settling, settled, 4000, id).revealChoice).toMatchObject({ playerId: guest, expiresAt: 34000, startedByTimeout: false });
  });
  it("controller replacement rotates the token without extending or losing timeout flag", () => {
    const state = playing(); state.revealChoice!.startedByTimeout = true;
    const after = structuredClone(state); after.players[0].recovery!.controlRevision = 5;
    expect(syncRevealChoice(state, after, 2000, id).revealChoice).toEqual({ ...state.revealChoice, id: id(), controlRevision: 5 });
  });
  it("expires exactly at deadline, conceals without collection and anchors one interval at actual now", () => {
    const state = playing(); state.publicCards![0].isRevealed = true; state.publicCards![1].isRevealed = true;
    state.botDueAt = 2000; state.players[0].wins = 4;
    const original = structuredClone(state);
    expect(expireRevealChoice(state, 30999, id)).toEqual({ state, expired: false });
    for (const now of [31000, 900000]) {
      const result = expireRevealChoice(state, now, id);
      expect(result.expired).toBe(true);
      expect(result.state.players.map(p => p.isPlaying)).toEqual([false, true]);
      expect(result.state.publicCards!.every(c => !c.isRevealed)).toBe(true);
      expect(result.state.players[0].collection).toEqual([]);
      expect(result.state.players[0].wins).toBe(4);
      expect(result.state.botDueAt).toBeUndefined();
      expect(result.state.revealChoice).toMatchObject({ playerId: guest, expiresAt: now + 30000, startedByTimeout: true });
    }
    expect(state).toEqual(original);
  });
  it("never expires settlement, results or Off", () => {
    const state = playing();
    const inactive: ServerState[] = [{ ...state, gameSubStage: "sub:settling" }, { ...state, gameStage: "stage:game-over" }, { ...state, revealTimerSeconds: 0 }];
    for (const other of inactive) expect(expireRevealChoice(other, 999999, id)).toEqual({ state: other, expired: false });
  });
  it("rejects a missing active choice on a continuing reveal without minting or mutation", () => {
    const before = playing(); delete before.revealChoice;
    const after = structuredClone(before); after.publicCards![0].isRevealed = true;
    const original = structuredClone(after);
    const makeId = vi.fn(id);
    expect(() => syncRevealChoice(before, after, 2000, makeId)).toThrow();
    expect(makeId).not.toHaveBeenCalled();
    expect(after).toEqual(original);
    expect(before.revealChoice).toBeUndefined();
    expect(() => applyGameAction(before, { type: "reveal-public", cardId: before.publicCards![0].id }, host, 2000)).toThrow(/missing/i);
  });
  it("rejects expiry of a missing active choice without minting or mutation", () => {
    const state = playing(); delete state.revealChoice;
    const original = structuredClone(state);
    const makeId = vi.fn(id);
    expect(() => expireRevealChoice(state, 99999, makeId)).toThrow();
    expect(makeId).not.toHaveBeenCalled();
    expect(state).toEqual(original);
  });
  it("rejects dropping the current choice during active-to-active observation or reveal", () => {
    const before = playing();
    const observed = structuredClone(before); delete observed.revealChoice;
    const revealed = applyGameAction(before, { type: "reveal-public", cardId: before.publicCards![0].id }, host, 2000);
    delete revealed.revealChoice;
    const makeId = vi.fn(id);
    for (const after of [observed, revealed]) expect(() => syncRevealChoice(before, after, 2000, makeId)).toThrow();
    expect(makeId).not.toHaveBeenCalled();
  });
  it("rejects unsafe times and generated ids without mutation", () => {
    const state = playing(); const original = structuredClone(state);
    expect(() => expireRevealChoice(state, Number.MAX_SAFE_INTEGER, id)).toThrow();
    expect(() => expireRevealChoice(state, 31000, () => "not-opaque")).toThrow();
    expect(state).toEqual(original);
  });
  it("rejects stale choice bindings rather than expiring a different incarnation", () => {
    for (const patch of [{ playerId: guest }, { roundNumber: 2 }, { controlRevision: 4 }, { expiresAt: NaN }]) {
      const state = playing(); Object.assign(state.revealChoice!, patch);
      expect(() => expireRevealChoice(state, 31000, id)).toThrow();
    }
  });
  it("rejects invalid configuration clocks even on a same-value update", () => {
    for (const now of [NaN, Infinity, -1, 1000.5]) expect(() => configureRevealTimer(lobby(), host, 0, expected, now)).toThrow();
  });
  it("starts a fresh deal and does not mutate either transition snapshot", () => {
    const state = lobby(); state.revealTimerSeconds = 60;
    let serial = 0;
    const dealt = applyGameAction(state, { type: "start", timerRevision: 0 }, host, 2000, { generateCardId: () => (++serial).toString(16).padStart(24, "0"), shuffle: items => items, generateChoiceId: id });
    expect(dealt.revealChoice).toEqual({ id: id(), playerId: host, roundNumber: 1, controlRevision: 0, expiresAt: 62000, startedByTimeout: false });
    const original = structuredClone(dealt);
    expect(syncRevealChoice(state, dealt, 2000, id).revealChoice).toEqual({ id: id(), playerId: host, roundNumber: 1, controlRevision: 0, expiresAt: 62000, startedByTimeout: false });
    expect(dealt).toEqual(original);
    expect(state.revealChoice).toBeUndefined();
  });
  it("keeps a completed winning set in normal settlement, never timeout", () => {
    const state = playing(); state.publicCards!.forEach(card => { card.number = 7; card.isRevealed = true; });
    state.gameSubStage = "sub:settling";
    const stopped = syncRevealChoice(playing(), state, 2000, id);
    expect(stopped.revealChoice).toBeUndefined();
    expect(expireRevealChoice(stopped, 99999, id)).toEqual({ state: stopped, expired: false });
    const settled = settleIfOverdue(stopped, host, 4000);
    const result = syncRevealChoice(stopped, settled, 4000, id);
    expect(result.gameStage).toBe("stage:game-over");
    expect(result.players[0].collection).toHaveLength(3);
    expect(result.players[0].wins).toBe(1);
    expect(result.revealChoice).toBeUndefined();
  });
  it("wraps an empty challenge normally and conceals hand cards on a partial timeout", () => {
    const state = playing(); state.players[0].isPlaying = false; state.players[1].isPlaying = true;
    state.revealChoice!.playerId = guest;
    expect(expireRevealChoice(state, 31000, id).state.revealChoice!.playerId).toBe(host);
    state.players[0].hand = [{ id: "e".repeat(24), number: 3, isRevealed: true }];
    expect(expireRevealChoice(state, 31000, id).state.players[0].hand[0].isRevealed).toBe(false);
  });
  it("resets the interval flag on the next accepted reveal, not on polling or controller replacement", () => {
    const expired = expireRevealChoice(playing(), 31000, id).state;
    const changed = applyGameAction(expired, { type: "reveal-public", cardId: expired.publicCards![0].id }, guest, 32000);
    const makeId = vi.fn(() => "e".repeat(24));
    const synced = syncRevealChoice(expired, changed, 32000, makeId);
    expect(synced.revealChoice).toMatchObject({ id: "e".repeat(24), expiresAt: 62000, startedByTimeout: false });
    expect(syncRevealChoice(synced, structuredClone(synced), 33000, makeId)).toEqual(synced);
    expect(makeId).toHaveBeenCalledTimes(1);
  });
  it("continues resetting after differently numbered collected cards leave repeated empty slots", () => {
    const state = playing();
    state.publicCards!.push({ id: "", number: 2, isRevealed: false }, { id: "", number: 3, isRevealed: false });
    const revealed = applyGameAction(state, { type: "reveal-public", cardId: state.publicCards![0].id }, host, 2000);
    expect(syncRevealChoice(state, revealed, 2000, id).revealChoice!.expiresAt).toBe(32000);
  });
});
