import { beforeEach, expect, test, vi } from "vitest";
import { RedisGameRepository } from "../game-repository";
import { createGameState } from "../game-engine";
import { ForbiddenError } from "../errors";
import { createRoomCommand } from "../room-command";

const host = "aa".repeat(16), guest = "bb".repeat(16), choiceId = "cc".repeat(12);
function timedRoom() {
  const state = createGameState("room1234", host, "Host", 1000);
  state.gameStage = "stage:in-game"; state.gameSubStage = "sub:playing";
  state.revealTimerSeconds = 30; state.players[0].isPlaying = true;
  state.players.push({ ...structuredClone(state.players[0]), id: guest, name: "Guest", seat: 2, isHost: false, isPlaying: false });
  state.publicCards = [{ id: "ab".repeat(12), number: 5, isRevealed: false }];
  state.revealChoice = { id: choiceId, playerId: host, roundNumber: 1, controlRevision: 0, expiresAt: 31000, startedByTimeout: false };
  return state;
}
const timedReveal = { kind: "action" as const, action: { type: "reveal-public" as const, cardId: "ab".repeat(12) }, context: { kind: "human" as const, roundNumber: 1, controlRevision: 0 }, timerRevision: 0, choiceId };

const io = vi.hoisted(() => {
  const exec = vi.fn();
  const transaction = { set: vi.fn(), exec };
  const client = { watch: vi.fn(), get: vi.fn(), set: vi.fn(), multi: vi.fn() };
  return { exec, transaction, client, release: vi.fn() };
});
vi.mock("@/lib/redis", () => ({
  createIsolatedConnection: async () => ({ client: io.client, release: io.release }),
  getRedis: async () => io.client,
}));

beforeEach(() => {
  vi.clearAllMocks(); io.exec.mockReset();
  io.transaction.set.mockReturnValue(io.transaction);
  io.client.multi.mockReturnValue(io.transaction);
  io.client.get.mockResolvedValue(JSON.stringify(createGameState("room1234", "aa".repeat(16), "Host", 1000)));
});

test("retries a genuine WatchError from a different bundled Redis constructor", async () => {
  // Next's RSC bundle can have a different class identity than getRedis's client.
  // Redis's WatchError still inherits the generic Error.name, as in the live trace.
  const OtherWatchError = class WatchError extends Error {};
  const conflict = new OtherWatchError("One (or more) of the watched keys has been changed");
  expect(conflict.name).toBe("Error");
  io.exec.mockRejectedValueOnce(conflict).mockResolvedValueOnce([]);
  const repository = new RedisGameRepository();
  const next = await repository.updateGame("room1234", state => {
    state.messages.push({ playerName: "Host", content: "one message", timestamp: 1000 });
    return state;
  });
  expect(next.messages).toHaveLength(1);
  expect(io.exec).toHaveBeenCalledTimes(2);
  expect(io.release).toHaveBeenCalledTimes(2);
});

test("does not retry an unrelated Redis failure", async () => {
  io.exec.mockRejectedValueOnce(new Error("Connection unavailable"));
  const repository = new RedisGameRepository();
  await expect(repository.updateGame("room1234", state => {
    state.messages.push({ playerName: "Host", content: "not committed", timestamp: 1000 });
    return state;
  })).rejects.toThrow("Connection unavailable");
  expect(io.exec).toHaveBeenCalledTimes(1);
  expect(io.release).toHaveBeenCalledTimes(1);
});

test.each(["heartbeat", "schedule", "init", "history", "chat", "card"])("revision bumps exactly once with appropriate TTL for %s", async kind => {
  const state = createGameState("room1234", "aa".repeat(16), "Host", 1000);
  state.revision = 7;
  if (kind === "init") delete state.recoveryInitializedAt;
  if (kind === "card") state.publicCards = [{ id: "ab".repeat(12), number: 5, isRevealed: false }];
  io.client.get.mockResolvedValue(JSON.stringify(kind === "history" ? { ...state, history: [] } : state));
  const next = await new RedisGameRepository().updateGame("room1234", current => {
    current.revision = 500; // A transition is never the authority for the stored revision.
    if (kind === "heartbeat") current.players[0].lastSeenAt = 6000;
    if (kind === "schedule") current.botDueAt = 6000;
    if (kind === "init") current.recoveryInitializedAt = 6000;
    if (kind === "chat") current.messages.push({ playerName: "Host", content: "hello", timestamp: 6000 });
    if (kind === "card") current.publicCards![0].isRevealed = true;
    return current;
  });
  expect(next.revision).toBe(8);
  expect(io.transaction.set).toHaveBeenCalledTimes(1);
  expect(io.transaction.set.mock.calls[0][2]).toEqual({ expiration: ["chat", "card"].includes(kind) ? { type: "EX", value: 3600 } : "KEEPTTL" });
  expect(JSON.parse(io.transaction.set.mock.calls[0][1])).toEqual(next);
});

test("revision-only transitions are no-ops and revision overflow fails before writing", async () => {
  const repository = new RedisGameRepository();
  const next = await repository.updateGame("room1234", state => ({ ...state, revision: 999 }));
  expect(next.revision).toBe(0); expect(io.transaction.set).not.toHaveBeenCalled();
  const full = createGameState("room1234", "aa".repeat(16), "Host", 1000); full.revision = Number.MAX_SAFE_INTEGER;
  io.client.get.mockResolvedValue(JSON.stringify(full));
  await expect(repository.updateGame("room1234", state => ({ ...state, botDueAt: 6000 }))).rejects.toThrow();
  expect(io.transaction.set).not.toHaveBeenCalled();
});

test("unchanged heartbeats and real poll no-ops neither write nor bump revision", async () => {
  const repository = new RedisGameRepository();
  const state = await repository.pollGame("room1234", "aa".repeat(16), 5999);
  expect(state!.revision).toBe(0);
  expect(io.transaction.set).not.toHaveBeenCalled();
  expect(io.client.watch).toHaveBeenCalledTimes(1);
});

test.each([NaN, -1, 1.5, Number.MAX_SAFE_INTEGER])("creation with invalid/overflow clock %s never reaches SET", async now => {
  const repository = new RedisGameRepository({ now: () => now, generateRoomId: () => "room1234" });
  await expect(repository.createGame({ hostPlayerId: "aa".repeat(16), hostName: "Host" })).rejects.toThrow();
  expect(io.client.set).not.toHaveBeenCalled();
});

test("a genuinely legacy first poll initializes defaults and presence without renewing TTL", async () => {
  const legacy = createGameState("room1234", "aa".repeat(16), "Host", 1000);
  delete legacy.recoveryInitializedAt; delete legacy.revision; delete legacy.players[0].recovery;
  const original = structuredClone(legacy);
  io.client.get.mockResolvedValue(JSON.stringify(legacy));
  const next = await new RedisGameRepository().pollGame("room1234", "aa".repeat(16), 70_000);
  expect(next!.revision).toBe(1); expect(next!.recoveryInitializedAt).toBe(70_000);
  expect(next!.players[0].recovery!.controller).toBe("human");
  expect(io.transaction.set.mock.calls[0][2]).toEqual({ expiration: "KEEPTTL" });
  expect(legacy).toEqual(original);
});

test.each(["controller", "host", "readiness", "timestamp", "wins"])("activity fingerprint retains %s changes", async kind => {
  await new RedisGameRepository().updateGame("room1234", state => {
    if (kind === "controller") state.players[0].recovery!.controlRevision++;
    if (kind === "host") state.players[0].isHost = false;
    if (kind === "readiness") state.players[0].isReady = true;
    if (kind === "timestamp") state.timestamp++;
    if (kind === "wins") state.players[0].wins = 1;
    return state;
  });
  expect(io.transaction.set.mock.calls[0][2]).toEqual({ expiration: { type: "EX", value: 3600 } });
});

test("WATCH retry bumps from the latest stored revision, once, not per attempted write", async () => {
  const state = createGameState("room1234", "aa".repeat(16), "Host", 1000); state.revision = 7;
  io.client.get.mockResolvedValueOnce(JSON.stringify(state)).mockResolvedValueOnce(JSON.stringify({ ...state, revision: 8 }));
  io.exec.mockRejectedValueOnce(new (class WatchError extends Error {})()).mockResolvedValueOnce([]);
  const next = await new RedisGameRepository().updateGame("room1234", current => {
    current.messages.push({ playerName: "Host", content: "hello", timestamp: 1000 }); return current;
  });
  expect(next.revision).toBe(9); expect(next.messages).toHaveLength(1);
});

test("poll shares its bot guard across WATCH retries instead of revealing the next card", async () => {
  const host = "aa".repeat(16), bot = "bb".repeat(16);
  const state = createGameState("room1234", host, "Host", 1000);
  state.gameStage = "stage:in-game"; state.gameSubStage = "sub:playing"; state.botDueAt = 7000;
  state.players.push({ ...structuredClone(state.players[0]), id: bot, name: "Bot", seat: 2, isHost: false, isPlaying: true, recovery: { controller: "bot", controlRevision: 1, returnRequested: false, excluded: false } });
  state.publicCards = [{ id: "ab".repeat(12), number: 5, isRevealed: false }];
  const fresh = structuredClone(state); fresh.revision = 1; fresh.publicCards![0].isRevealed = true;
  fresh.publicCards!.push({ id: "ac".repeat(12), number: 9, isRevealed: false });
  io.client.get.mockResolvedValueOnce(JSON.stringify(state)).mockResolvedValueOnce(JSON.stringify(fresh));
  io.exec.mockRejectedValueOnce(new (class WatchError extends Error {})()).mockResolvedValueOnce([]);
  const next = await new RedisGameRepository().pollGame("room1234", host, 7000);
  expect(next!.publicCards![1].isRevealed).toBe(false);
  expect(next!.players[0].lastSeenAt).toBe(7000);
  expect(next!.revision).toBe(2);
});

test.each(["foreign", "excluded"])("%s poll cannot clean up legacy history or bump revision before authorization", async membership => {
  const host = "aa".repeat(16);
  const legacy = createGameState("room1234", host, "Host", 1000);
  delete legacy.recoveryInitializedAt;
  legacy.revision = 7;
  if (membership === "excluded") legacy.players[0].recovery!.excluded = true;
  else delete legacy.players[0].recovery;
  let stored = JSON.stringify({ ...legacy, history: ["deprecated history"] });
  const before = stored;
  io.client.get.mockImplementation(async () => stored);
  io.exec.mockImplementation(async () => {
    stored = io.transaction.set.mock.calls.at(-1)![1];
    return [];
  });
  const repository = new RedisGameRepository();
  await expect(repository.pollGame("room1234", membership === "excluded" ? host : "bb".repeat(16), 70_000)).rejects.toBeInstanceOf(ForbiddenError);
  expect(io.exec).not.toHaveBeenCalled();
  expect(io.transaction.set).not.toHaveBeenCalled();
  expect(stored).toBe(before);
  expect(JSON.parse(stored).revision).toBe(7);
  expect(io.client.watch).toHaveBeenCalledTimes(1);
});

test("missing-room poll returns null without writing; other storage errors propagate", async () => {
  const repository = new RedisGameRepository();
  io.client.get.mockResolvedValueOnce(null);
  expect(await repository.pollGame("room1234", "aa".repeat(16), 7000)).toBeNull();
  io.client.get.mockRejectedValueOnce(new Error("Connection unavailable"));
  await expect(repository.pollGame("room1234", "aa".repeat(16), 7000)).rejects.toThrow("Connection unavailable");
  expect(io.exec).not.toHaveBeenCalled();
});

test("explicit idle-expiry preservation unwraps before validation and serialization", async () => {
  const next = await new RedisGameRepository().updateGame("room1234", state => ({
    state: { ...state, timestamp: 9000 }, preserveIdleExpiry: true,
  }));
  expect(next.timestamp).toBe(9000); expect(next.revision).toBe(1);
  expect(io.transaction.set.mock.calls[0][2]).toEqual({ expiration: "KEEPTTL" });
  expect(JSON.parse(io.transaction.set.mock.calls[0][1])).toEqual(next);
  expect(next).not.toHaveProperty("preserveIdleExpiry");
});

test("an unchanged state in a write envelope still skips persistence and revision churn", async () => {
  const next = await new RedisGameRepository().updateGame("room1234", state => ({ state, preserveIdleExpiry: true }));
  expect(next.revision).toBe(0);
  expect(io.transaction.set).not.toHaveBeenCalled();
});

test("deadline bookkeeping alone preserves TTL, while timer configuration remains activity", async () => {
  io.client.get.mockResolvedValue(JSON.stringify(timedRoom()));
  await new RedisGameRepository().updateGame("room1234", state => ({ ...state, revealChoice: { ...state.revealChoice!, id: "dd".repeat(12) } }));
  expect(io.transaction.set.mock.calls[0][2]).toEqual({ expiration: "KEEPTTL" });
  io.client.get.mockResolvedValue(JSON.stringify(createGameState("room1234", host, "Host", 1000)));
  await new RedisGameRepository().updateGame("room1234", state => ({ ...state, revealTimerSeconds: 60, timerRevision: 1 }));
  expect(io.transaction.set.mock.calls[1][2]).toEqual({ expiration: { type: "EX", value: 3600 } });
});

test("poll reads a fresh production clock after WATCH retry and commits only one timeout with KEEPTTL", async () => {
  const state = timedRoom(); io.client.get.mockResolvedValue(JSON.stringify(state));
  io.exec.mockRejectedValueOnce(new (class WatchError extends Error {})()).mockResolvedValueOnce([]);
  const clock = vi.fn().mockReturnValueOnce(30999).mockReturnValueOnce(31000);
  const next = await new RedisGameRepository({ now: clock }).pollGame("room1234", host);
  expect(clock).toHaveBeenCalledTimes(2);
  expect(next!.revealChoice).toMatchObject({ playerId: guest, expiresAt: 61000, startedByTimeout: true });
  expect(next!.revision).toBe(1);
  expect(io.transaction.set.mock.calls.at(-1)![2]).toEqual({ expiration: "KEEPTTL" });
});

test("a reveal retry crossing expiry commits timeout before its provisional 409", async () => {
  io.client.get.mockResolvedValue(JSON.stringify(timedRoom()));
  io.exec.mockRejectedValueOnce(new (class WatchError extends Error {})()).mockResolvedValueOnce([]);
  const clock = vi.fn().mockReturnValueOnce(30999).mockReturnValueOnce(31000);
  const command = createRoomCommand(host, clock, timedReveal);
  const next = await new RedisGameRepository().updateGame("room1234", command.transition);
  expect(command.rejection()?.status).toBe(409);
  expect(next.players.map(p => p.isPlaying)).toEqual([false, true]);
  expect(next.publicCards![0].isRevealed).toBe(false);
  expect(next.revision).toBe(1);
  expect(io.transaction.set.mock.calls[0][2]).toEqual({ expiration: { type: "EX", value: 3600 } });
  expect(io.transaction.set.mock.calls[1][2]).toEqual({ expiration: "KEEPTTL" });
  expect(JSON.parse(io.transaction.set.mock.calls[1][1])).toEqual(next);
});

test("storage failure wins over a provisional late-reveal rejection", async () => {
  io.client.get.mockResolvedValue(JSON.stringify(timedRoom()));
  io.exec.mockRejectedValueOnce(new Error("Storage unavailable"));
  const command = createRoomCommand(host, 31000, timedReveal);
  await expect((async () => {
    const state = await new RedisGameRepository().updateGame("room1234", command.transition);
    const rejection = command.rejection(); if (rejection) throw rejection;
    return state;
  })()).rejects.toThrow("Storage unavailable");
  expect(io.exec).toHaveBeenCalledTimes(1);
});

test.each(["chat", "action"] as const)("accepted due %s writes timeout plus message atomically with ordinary TTL renewal", async kind => {
  const state = timedRoom(); state.players[1].recovery!.controller = "bot"; state.botDueAt = 1;
  io.client.get.mockResolvedValue(JSON.stringify(state));
  const action = { type: "chat" as const, message: "hello" };
  const options = kind === "chat" ? { kind, action } : { kind, action, context: timedReveal.context };
  const command = createRoomCommand(host, 31000, options);
  const next = await new RedisGameRepository().updateGame("room1234", command.transition);
  expect(command.rejection()).toBeUndefined();
  expect(next.messages).toEqual([{ playerName: "Host", content: "hello", timestamp: 31000 }]);
  expect(next.revision).toBe(1);
  expect(next.revealChoice).toMatchObject({ playerId: guest, expiresAt: 61000, startedByTimeout: true });
  expect(next.publicCards![0].isRevealed).toBe(false); expect(next.botDueAt).toBeUndefined();
  expect(io.transaction.set).toHaveBeenCalledTimes(1);
  expect(io.transaction.set.mock.calls[0][2]).toEqual({ expiration: { type: "EX", value: 3600 } });
  expect(JSON.parse(io.transaction.set.mock.calls[0][1])).toEqual(next);
});

test.each(["host-transfer", "handback"] as const)("%s plus timeout retains recovery activity TTL for polls and deferred intents", async recovery => {
  for (const intent of ["poll", "reveal", "stale-chat", "chat"] as const) {
    io.transaction.set.mockClear();
    const state = timedRoom(), now = 71000;
    if (recovery === "handback") {
      state.players[0].lastSeenAt = now; // Isolate handback from host election.
      state.players[1].recovery = { controller: "bot", controlRevision: 0, returnRequested: true, excluded: false };
    }
    io.client.get.mockResolvedValue(JSON.stringify(state));
    const options = intent === "poll" ? { kind: "poll" as const } : intent === "reveal" ? timedReveal : {
      kind: "action" as const, action: { type: "chat" as const, message: "hello" },
      context: { ...timedReveal.context, controlRevision: intent === "stale-chat" ? 99 : recovery === "handback" ? 1 : 0 },
    };
    const command = createRoomCommand(guest, () => now, options);
    const next = await new RedisGameRepository().updateGame("room1234", command.transition);
    expect(io.transaction.set.mock.calls[0][2], `${recovery}/${intent}`).toEqual({ expiration: { type: "EX", value: 3600 } });
    if (recovery === "host-transfer") expect(next.players.find(p => p.isHost)?.id).toBe(guest);
    else expect(next.players[1].recovery).toEqual({ controller: "human", controlRevision: 1, returnRequested: false, excluded: false });
    expect(next.revealChoice).toMatchObject({ playerId: guest, expiresAt: now + 30000, startedByTimeout: true });
    expect(next.players.map(p => p.isPlaying)).toEqual([false, true]);
    expect(next.publicCards![0].isRevealed).toBe(false);
    expect(next.messages).toHaveLength(intent === "chat" ? 1 : 0);
    expect(command.rejection()?.status).toBe(intent === "reveal" || intent === "stale-chat" ? 409 : undefined);
  }
});

test.each(["heartbeat", "legacy-defaults"] as const)("timeout plus %s alone still preserves idle expiry", async bookkeeping => {
  const state = timedRoom();
  if (bookkeeping === "legacy-defaults") {
    delete state.recoveryInitializedAt;
    state.players.forEach(player => { delete player.recovery; });
  }
  io.client.get.mockResolvedValue(JSON.stringify(state));
  const next = await new RedisGameRepository().pollGame("room1234", host, 71000);
  expect(next!.players[0].lastSeenAt).toBe(71000);
  expect(next!.revealChoice).toMatchObject({ playerId: guest, expiresAt: 101000 });
  if (bookkeeping === "legacy-defaults") expect(next!.players[0].recovery).toEqual({ controller: "human", controlRevision: 0, returnRequested: false, excluded: false });
  expect(io.transaction.set.mock.calls[0][2]).toEqual({ expiration: "KEEPTTL" });
});
