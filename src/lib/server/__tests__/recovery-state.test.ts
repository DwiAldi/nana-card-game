import { describe, expect, it } from "vitest";
import { applyGameAction, createGameState, settleIfOverdue, SETTLE_DELAY_MS } from "../game-engine";
import { normalizeGameState } from "../game-repository";
import { toPublicState } from "../public-state";
import { storageFailureMessage, toErrorResponse } from "../errors";

const HOST = "a1".repeat(16);
const GUEST = "b2".repeat(16);
const T0 = 1_700_000_000_000;
const human = () => ({ controller: "human", controlRevision: 0, returnRequested: false, excluded: false });
const fixture = () => applyGameAction(
  createGameState("recover123", HOST, "Host", T0),
  { type: "join", name: "Guest" }, GUEST, T0,
);
const explicit = () => {
  const state = fixture();
  Object.assign(state, { recoveryInitializedAt: T0, revision: 0, botDueAt: T0 + 1000 });
  state.players.forEach(player => Object.assign(player, { recovery: human() }));
  return state;
};

describe("recovery storage contracts", () => {
  it("initializes new rooms and joined humans explicitly", () => {
    const state = fixture();
    expect(state).toMatchObject({ recoveryInitializedAt: T0, revision: 0 });
    expect(state.players.map(player => Reflect.get(player, "recovery"))).toEqual([human(), { ...human(), controlRevision: 1 }]);
  });

  it("round-trips the explicit closed recovery contract", () => {
    expect(normalizeGameState(explicit())).toEqual(explicit());
  });

  it("accepts legacy rooms without adding stored recovery fields", () => {
    const state = fixture();
    for (const key of ["revision", "recoveryInitializedAt", "botDueAt"]) Reflect.deleteProperty(state, key);
    state.players.forEach(player => Reflect.deleteProperty(player, "recovery"));
    expect(normalizeGameState(state)).toEqual(state);
  });

  it.each([
    { ...human(), extra: true }, { ...human(), token: "secret" },
    { ...human(), controller: "robot" }, { ...human(), controller: null },
    { ...human(), returnRequested: true }, { ...human(), excluded: "yes" },
    { ...human(), returnRequested: 1 }, { controller: "human" }, null, [],
  ])("rejects invalid recovery records %#", recovery => {
    const state = explicit();
    Object.assign(state.players[1], { recovery });
    expect(normalizeGameState(state)).toBeNull();
  });

  it.each([-1, 0.5, Number.MAX_SAFE_INTEGER + 1, Infinity, NaN])("rejects invalid revisions/times %s", value => {
    for (const key of ["revision", "recoveryInitializedAt", "botDueAt"]) {
      expect(normalizeGameState(Object.assign(explicit(), { [key]: value }))).toBeNull();
    }
    const state = explicit();
    Object.assign(state.players[1], { recovery: { ...human(), controlRevision: value } });
    expect(normalizeGameState(state)).toBeNull();
  });

  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])("rejects nonpositive/unsafe rounds %s", roundNumber => {
    expect(normalizeGameState(Object.assign(explicit(), { roundNumber }))).toBeNull();
  });

  it("allows bot pending returns, but never a bot host", () => {
    const state = explicit();
    Object.assign(state.players[1], { recovery: { ...human(), controller: "bot", returnRequested: true } });
    expect(normalizeGameState(state)).toEqual(state);
    state.players[1].isHost = true;
    expect(normalizeGameState(state)).toBeNull();
  });

  it("allows exclusions only in lobby/results, preserving completed seats", () => {
    const state = explicit();
    Object.assign(state.players[1], { recovery: { ...human(), excluded: true } });
    expect(normalizeGameState(state)).toEqual(state);
    state.gameStage = "stage:game-over";
    expect(normalizeGameState(state)).toEqual(state);
    state.gameStage = "stage:in-game";
    expect(normalizeGameState(state)).toBeNull();
  });

  it("preserves an excluded finished winner's result, winning cards and wins", () => {
    let state = applyGameAction(explicit(), { type: "ready", timerRevision: 0, isReady: true }, GUEST, T0);
    state = applyGameAction(state, { type: "start", timerRevision: 0 }, HOST, T0);
    state.players[0].wins = 2;
    state.players[0].hand = [];
    state.players[1].hand = [];
    state.publicCards = [1, 2, 3].map(id => ({ id: id.toString(16).padStart(24, "0"), number: 7, isRevealed: true }));
    state.gameSubStage = "sub:settling";
    state = settleIfOverdue(state, GUEST, T0 + SETTLE_DELAY_MS + 1);
    expect(state.gameStage).toBe("stage:game-over");
    state.players[0].recovery!.excluded = true;
    expect(normalizeGameState(state)).toEqual(state);
    const projected = toPublicState(state, GUEST, T0 + 3000);
    expect(projected.roundResult).toEqual({ roundNumber: 1, winnerId: HOST, reason: "sevens" });
    expect(projected.players[0]).toMatchObject({ isWinner: true, wins: 3, recovery: { excluded: true } });
    expect(projected.players[0].collection).toEqual(state.players[0].collection);
    expect(projected.players[0].collection.map(card => card.number)).toEqual([7, 7, 7]);
  });
});

describe("recovery public projection", () => {
  it("maps only approved recovery facts and uses projection time", () => {
    const state = explicit();
    Object.assign(state, { token: "room-secret", serverNow: 1 });
    Object.assign(state.players[1], { token: "player-secret", recovery: { ...human(), token: "seat-secret", arbitrary: 42 } });
    const projected = toPublicState(state, HOST, T0 + 10);
    expect(projected).toMatchObject({ revision: 0, serverNow: T0 + 10 });
    expect(projected.players[1]).toMatchObject({ recovery: human(), graceEndsAt: T0 + 60_000 });
    expect(Reflect.get(projected.players[1], "recovery")).toEqual(human());
    const json = JSON.stringify(projected);
    for (const key of ["secret", "arbitrary", "token", "lastSeenAt", "botDueAt", "recoveryInitializedAt"]) expect(json).not.toContain(key);
    expect(Reflect.get(state, "serverNow")).toBe(1);
  });

  it.each(["stage:lobby", "stage:in-game", "stage:game-over"])("derives presence in %s", gameStage => {
    const state = explicit();
    state.gameStage = gameStage as typeof state.gameStage;
    expect(toPublicState(state, HOST, T0 + 14_999).players[1].isConnected).toBe(true);
    expect(toPublicState(state, HOST, T0 + 15_000).players[1].isConnected).toBe(false);
  });

  it("uses the one-time observation baseline for old heartbeats and missing ones", () => {
    const state = explicit();
    state.players[0].lastSeenAt = T0 - 100_000;
    delete state.players[1].lastSeenAt;
    const projected = toPublicState(state, HOST, T0);
    for (const player of projected.players) expect(player).toMatchObject({ isConnected: true, graceEndsAt: T0 + 60_000 });
    state.players[1].lastSeenAt = T0 + 5000;
    expect(toPublicState(state, HOST, T0 + 5000).players[1]).toMatchObject({ graceEndsAt: T0 + 65_000 });
  });

  it("projects legacy defaults without mutating or sharing recovery objects", () => {
    const state = fixture();
    Reflect.deleteProperty(state, "recoveryInitializedAt");
    state.players.forEach(player => { Reflect.deleteProperty(player, "recovery"); delete player.lastSeenAt; });
    const projected = toPublicState(state, HOST, T0);
    expect(projected.players[0]).toMatchObject({ recovery: human(), isConnected: false, graceEndsAt: 60_000 });
    const recovery = projected.players[0].recovery!;
    recovery.excluded = true;
    expect(Reflect.get(projected.players[1], "recovery")).toEqual(human());
    expect(state.players[0]).not.toHaveProperty("recovery");
  });

  it.each([Number.MAX_SAFE_INTEGER - 59_999, Number.MAX_SAFE_INTEGER - 1, Number.MAX_SAFE_INTEGER])("rejects overflowing grace deadlines for heartbeat %s", lastSeenAt => {
    const state = explicit();
    state.players[1].lastSeenAt = lastSeenAt;
    expect(normalizeGameState(state)).not.toBeNull();
    expect(() => toPublicState(state, HOST, T0)).toThrow(RangeError);
  });

  it("preserves the complete grace window at the safe integer boundary", () => {
    const state = explicit();
    state.players[1].lastSeenAt = Number.MAX_SAFE_INTEGER - 60_000;
    expect(toPublicState(state, HOST, T0).players[1].graceEndsAt).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("maps an overflowing observation baseline to a generic 503", async () => {
    const state = explicit();
    Object.assign(state, { recoveryInitializedAt: Number.MAX_SAFE_INTEGER - 1 });
    let error: unknown;
    try { toPublicState(state, HOST, T0); } catch (caught) { error = caught; }
    expect(error).toBeInstanceOf(RangeError);
    const response = toErrorResponse(error);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: storageFailureMessage });
  });
});
