import { describe, expect, it, vi } from "vitest";
import { RedisGameRepository, normalizeGameState } from "@/lib/server/game-repository";
import { createGameState } from "../game-engine";

describe("persisted lobby compatibility", () => {
  it("accepts legacy rooms and new presence without trusting malformed fields", () => {
    const state = createGameState("room1234", "a".repeat(32), "Host", 1000);
    const legacy = structuredClone(state);
    delete legacy.players[0].isReady;
    delete legacy.players[0].lastSeenAt;
    expect(normalizeGameState(legacy)?.players[0].isReady).toBeUndefined();
    expect(normalizeGameState(state)?.players[0]).toMatchObject({ isReady: false, lastSeenAt: 1000 });
    expect(normalizeGameState({ ...state, players: [{ ...state.players[0], lastSeenAt: "1000" }] })).toBeNull();
    expect(normalizeGameState({ ...state, players: [{ ...state.players[0], isReady: "true" }] })).toBeNull();
  });
});

describe("authenticated lobby poll", () => {
  it("keeps fresh reads pure and heartbeats once every five seconds", async () => {
    const repository = new RedisGameRepository();
    let state = createGameState("room1234", "a".repeat(32), "Host", 1000);
    const reads = vi.spyOn(repository, "readGame");
    const transactions = vi.spyOn(repository, "updateGame").mockImplementation(async (_id, transition) => {
      state = await transition(structuredClone(state));
      return state;
    });
    const initial = structuredClone(state);
    await repository.pollGame("room1234", state.players[0].id, 5999);
    // Every poll now reconciles under WATCH (host/bot deadlines can change
    // independently). updateGame itself skips persistence for equal states.
    expect(transactions).toHaveBeenCalledTimes(1);
    expect(state).toEqual(initial);
    await repository.pollGame("room1234", state.players[0].id, 6000);
    expect(transactions).toHaveBeenCalledTimes(2);
    expect(state.players[0].lastSeenAt).toBe(6000);
    await repository.pollGame("room1234", state.players[0].id, 6001);
    expect(transactions).toHaveBeenCalledTimes(3);
    expect(state.players[0].lastSeenAt).toBe(6000);
    expect(reads).not.toHaveBeenCalled();
  });
});

describe("RedisGameRepository options", () => {
  it.each([
    { keyPrefix: "contains space:" },
    { keyPrefix: "slash/not-safe:" },
    { keyPrefix: `${"a".repeat(129)}:` },
  ])("rejects an unsafe key prefix: $keyPrefix", (options) => {
    expect(() => new RedisGameRepository(options)).toThrow(/key prefix/i);
  });

  it.each([
    { ttlSeconds: 0 },
    { ttlSeconds: -1 },
    { ttlSeconds: 1.5 },
    { ttlSeconds: Number.MAX_SAFE_INTEGER + 1 },
    { ttlSeconds: Number.MAX_SAFE_INTEGER },
    { maxRoomIdAttempts: 0 },
    { maxRoomIdAttempts: 1.5 },
    { maxUpdateAttempts: -1 },
    { maxUpdateAttempts: Number.POSITIVE_INFINITY },
  ])("rejects invalid bounded-integer options: $options", (options) => {
    expect(() => new RedisGameRepository(options)).toThrow(/positive safe integer/i);
  });

  it.each([{}, { keyPrefix: "game:" }, { keyPrefix: "nana-itest:run-123:" }])(
    "accepts existing safe prefix forms",
    (options) => {
      expect(() => new RedisGameRepository(options)).not.toThrow();
    },
  );
});
