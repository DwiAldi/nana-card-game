import { describe, expect, it } from "vitest";
import type { Player, ServerState } from "@/types";
import { recoveryOf } from "@/lib/room-recovery";
import { ForbiddenError } from "../errors";
import { initializeRecovery, recordOwnerHeartbeat, graceEndsAt, reconcileRecovery, hasConnectedOwner, isSafeHandback } from "../recovery-state";

const T0 = 100_000;
const player = (seat: number, extra: Partial<Player> = {}): Player => ({
  id: `owner-${seat}`, name: `Player ${seat}`, seat, lastSeenAt: T0,
  hand: [], collection: [], recovery: recoveryOf({}), ...extra,
});
const fixture = (): ServerState => ({
  gameId: "recovery", gameStage: "stage:in-game", gameSubStage: "sub:playing",
  timestamp: 123, recoveryInitializedAt: T0, revision: 7, botDueAt: T0 + 1000,
  players: [player(1, { isHost: true }), player(2, { isPlaying: true })],
  messages: [{ playerName: "Host", timestamp: 123, content: "hello" }], publicCards: [],
});
const pending = (): ServerState => {
  const state = fixture();
  state.players[1].recovery = { ...recoveryOf({}), controller: "bot", controlRevision: 4, returnRequested: true };
  state.players[1].rematchReady = true;
  return state;
};
const card = (isRevealed: boolean) => ({ id: "card", number: 7, isRevealed });

describe("recovery observation and heartbeat", () => {
  it("initializes a legacy observation once without changing gameplay", () => {
    const legacy = fixture();
    delete legacy.recoveryInitializedAt;
    legacy.players.forEach(p => { delete p.recovery; p.lastSeenAt = 1; });
    const before = structuredClone(legacy);
    const initialized = initializeRecovery(legacy, T0);
    expect(initialized).toEqual({ ...legacy, recoveryInitializedAt: T0, players: legacy.players.map(p => ({ ...p, recovery: recoveryOf({}) })) });
    expect(graceEndsAt(initialized, initialized.players[0])).toBe(T0 + 60_000);
    expect(reconcileRecovery(initialized, T0 + 59_999).players[0].isHost).toBe(true);
    expect(initializeRecovery(initialized, T0 + 50_000)).toEqual(initialized);
    expect(legacy).toEqual(before);
    initialized.players[0].recovery!.excluded = true;
    expect(initialized.players[1].recovery!.excluded).toBe(false);
  });

  it.each([14_999, 15_000])("observes the exact connected threshold at %s", elapsed => {
    expect(hasConnectedOwner(fixture(), T0 + elapsed)).toBe(elapsed < 15_000);
  });

  it("does not count future timestamps or excluded owners", () => {
    const state = fixture();
    expect(hasConnectedOwner(state, T0 - 1)).toBe(false);
    state.players.forEach(p => { p.recovery!.excluded = true; });
    expect(hasConnectedOwner(state, T0)).toBe(false);
  });

  it("counts the sole live owner even while their bot awaits handback", () => {
    const state = pending();
    state.recoveryInitializedAt = 0;
    state.players[0].lastSeenAt = 0;
    expect(hasConnectedOwner({ ...state, players: [state.players[0]] }, T0)).toBe(false);
    expect(hasConnectedOwner(state, T0 + 14_999)).toBe(true);
    expect(hasConnectedOwner(state, T0 + 15_000)).toBe(false);
  });

  it.each([4999, 5000, 15_000])("throttles writes but records reconnection at %s", elapsed => {
    const state = fixture();
    const before = structuredClone(state);
    const next = recordOwnerHeartbeat(state, "owner-2", T0 + elapsed);
    expect(next).toEqual({ ...state, players: [state.players[0], { ...state.players[1], lastSeenAt: elapsed < 5000 ? T0 : T0 + elapsed }] });
    expect(state).toEqual(before);
  });

  it("updates a disconnected owner even inside the throttle after clock reversal", () => {
    const state = fixture();
    state.recoveryInitializedAt = T0 + 1000;
    const next = recordOwnerHeartbeat(state, "owner-2", T0 + 500);
    expect(next.players[1].lastSeenAt).toBe(T0 + 500);
    expect(hasConnectedOwner(next, T0 + 500)).toBe(false);
  });

  it("never rewrites a future heartbeat backwards or makes it connected", () => {
    const state = fixture();
    state.players.forEach(p => { p.lastSeenAt = T0 + 1000; });
    expect(recordOwnerHeartbeat(state, "owner-2", T0)).toEqual(state);
    expect(hasConnectedOwner(state, T0)).toBe(false);
  });

  it.each(["missing", "owner-2"])("rejects absent/excluded owner %s immutably", owner => {
    const state = fixture();
    state.players[1].recovery!.excluded = true;
    const before = structuredClone(state);
    expect(() => recordOwnerHeartbeat(state, owner, T0 + 5000)).toThrow(ForbiddenError);
    expect(state).toEqual(before);
  });

  it.each([-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, Number.MAX_SAFE_INTEGER - 59_999])("rejects invalid/overflowing observation times %s immutably", now => {
    const state = fixture();
    const before = structuredClone(state);
    for (const operation of [initializeRecovery, reconcileRecovery, hasConnectedOwner]) {
      expect(() => operation(state, now)).toThrow(RangeError);
    }
    expect(() => recordOwnerHeartbeat(state, "owner-2", now)).toThrow(RangeError);
    expect(state).toEqual(before);
  });

  it("rejects invalid/overflowing effective baselines without mutation", () => {
    for (const value of [-1, NaN, Number.MAX_SAFE_INTEGER]) {
      const state = fixture();
      state.players[1].lastSeenAt = value;
      const before = structuredClone(state);
      expect(() => graceEndsAt(state, state.players[1])).toThrow(RangeError);
      expect(() => reconcileRecovery(state, T0)).toThrow(RangeError);
      expect(state).toEqual(before);
    }
  });
});

describe("host ownership", () => {
  it.each([59_999, 60_000])("transfers only at the grace deadline %s", elapsed => {
    const state = fixture();
    state.players[1].lastSeenAt = T0 + elapsed;
    const next = reconcileRecovery(state, T0 + elapsed);
    expect(next.players.map(p => p.isHost === true)).toEqual(elapsed < 60_000 ? [true, false] : [false, true]);
    expect(next).toEqual({ ...state, players: state.players.map((p, i) => ({ ...p, ...(elapsed < 60_000 ? {} : { isHost: i === 1 }) })) });
  });

  it("uses seat cycle order across gaps and skips bots, excluded and disconnected owners", () => {
    const state = fixture();
    state.players = [player(12), player(1), player(5, { isHost: true, lastSeenAt: 0 }),
      player(6, { recovery: { ...recoveryOf({}), controller: "bot" } }),
      player(7, { recovery: { ...recoveryOf({}), excluded: true } }), player(8, { lastSeenAt: 0 })];
    state.recoveryInitializedAt = 0;
    expect(reconcileRecovery(state, T0).players.filter(p => p.isHost).map(p => p.seat)).toEqual([12]);
    state.players[0].lastSeenAt = 0;
    expect(reconcileRecovery(state, T0).players.filter(p => p.isHost).map(p => p.seat)).toEqual([1]);
  });

  it("waits without a successor and never invents an absent host", () => {
    const state = fixture();
    expect(reconcileRecovery(state, T0 + 60_000)).toEqual(state);
    state.players.forEach(p => { p.isHost = false; });
    expect(reconcileRecovery(state, T0)).toEqual(state);
  });

  it("heartbeat cancels election before transfer but never steals it back after", () => {
    const state = fixture();
    state.players[1].lastSeenAt = T0 + 60_000;
    expect(reconcileRecovery(recordOwnerHeartbeat(state, "owner-1", T0 + 60_000), T0 + 60_000).players[0].isHost).toBe(true);
    const transferred = reconcileRecovery(state, T0 + 60_000);
    const returned = reconcileRecovery(recordOwnerHeartbeat(transferred, "owner-1", T0 + 60_000), T0 + 60_000);
    expect(returned.players.map(p => p.isHost)).toEqual([false, true]);
  });
});

describe("safe human handback", () => {
  it.each(["hand", "public", "settling", "lobby"])("keeps live pending returns during %s", kind => {
    const state = pending();
    if (kind === "hand") state.players[0].hand = [card(true)];
    if (kind === "public") state.publicCards = [card(true)];
    if (kind === "settling") state.gameSubStage = "sub:settling";
    if (kind === "lobby") state.gameStage = "stage:lobby";
    expect(isSafeHandback(state)).toBe(false);
    expect(reconcileRecovery(state, T0)).toEqual(state);
  });

  it.each(["playing", "results"])("hands back at %s, preserving identity/gameplay and clearing active bot due time", kind => {
    const state = pending();
    state.players[1].hand = [card(false)];
    state.players[1].collection = [card(true)];
    state.players[1].wins = 3;
    if (kind === "results") { state.gameStage = "stage:game-over"; state.gameSubStage = "sub:settling"; state.publicCards = [card(true)]; }
    const before = structuredClone(state);
    expect(isSafeHandback(state)).toBe(true);
    const next = reconcileRecovery(state, T0);
    const expected = structuredClone(state);
    delete expected.botDueAt;
    expected.players[1].recovery = { ...recoveryOf({}), controlRevision: 8 };
    expected.players[1].rematchReady = false;
    expect(next).toEqual(expected);
    expect(state).toEqual(before);
  });

  it("retains another seat's bot deadline", () => {
    const state = pending();
    state.players[1].isPlaying = false;
    expect(reconcileRecovery(state, T0).botDueAt).toBe(state.botDueAt);
  });

  it("clears stale pending return without granting human control", () => {
    const state = pending();
    state.gameSubStage = "sub:settling";
    const next = reconcileRecovery(state, T0 + 15_000);
    expect(next.players[1].recovery).toEqual({ ...state.players[1].recovery, returnRequested: false });
    expect(next.botDueAt).toBe(state.botDueAt);
    expect(next.players[1].rematchReady).toBe(true);
  });

  it("resolves handback before choosing an eligible new host", () => {
    const state = pending();
    state.players[1].lastSeenAt = T0 + 60_000;
    const next = reconcileRecovery(state, T0 + 60_000);
    expect(next.players[1]).toMatchObject({ isHost: true, recovery: { controller: "human", controlRevision: 8 } });
    expect(next.players[0].isHost).toBe(false);
  });

  it("uses legacy revision zero and rejects revision overflow immutably", () => {
    const state = pending();
    delete state.revision;
    expect(reconcileRecovery(state, T0).players[1].recovery!.controlRevision).toBe(1);
    state.revision = Number.MAX_SAFE_INTEGER;
    const before = structuredClone(state);
    expect(() => reconcileRecovery(state, T0)).toThrow(RangeError);
    expect(state).toEqual(before);
  });

  it("never hands control to an excluded returning owner", () => {
    const state = pending();
    state.gameStage = "stage:game-over";
    state.players[1].recovery!.excluded = true;
    expect(reconcileRecovery(state, T0).players[1].recovery).toEqual({ ...state.players[1].recovery, returnRequested: false });
  });
});
