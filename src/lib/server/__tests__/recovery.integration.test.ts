import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createClient, type RedisClientType } from "redis";
import type { ServerState } from "@/types";
import { closeRedis } from "@/lib/redis";
import { recoveryOf } from "@/lib/room-recovery";
import { RedisGameRepository, type GameTransition } from "../game-repository";
import { applyGameAction, type GameAction, type GameExecutionContext } from "../game-engine";
import { createRoomReconciler } from "../room-reconciliation";
import { toPublicState } from "../public-state";

// Never fall back to the application's database. Every key belongs to this run.
const URL = process.env.TEST_REDIS_URL?.trim();
const PREFIX = `nana-recovery-itest:${randomUUID()}:`;
const T0 = 1_700_000_000_000, NOW = T0 + 70_000;
const H = "a1".repeat(16), G = "b2".repeat(16), C = "c3".repeat(16);
const card = (id: number, number: number, isRevealed = false) => ({ id: id.toString(16).padStart(24, "0"), number, isRevealed });
let admin: RedisClientType, repo: RedisGameRepository;
const key = (id: string) => `${PREFIX}game:${id}`;
const read = async (id: string) => (await repo.readGame(id))!;
const context = (s: ServerState, owner: string): GameExecutionContext => ({ kind: "human", roundNumber: s.roundNumber ?? 1, controlRevision: recoveryOf(s.players.find(p => p.id === owner)!).controlRevision });
const factory = (s: ServerState, owner: string, action: GameAction, now = NOW) => createRoomReconciler(owner, now, { kind: "action", action, context: context(s, owner), timerRevision: s.timerRevision ?? 0 });
const act = async (id: string, owner: string, action: GameAction, now = NOW) => repo.updateGame(id, factory(await read(id), owner, action, now));
const manage = (s: ServerState, type: "substitute-bot" | "remove-seat", target = G): GameAction => ({ type, targetPlayerId: target, targetControlRevision: recoveryOf(s.players.find(p => p.id === target)!).controlRevision });
const poll = (id: string, owner = H, now = NOW) => repo.updateGame(id, createRoomReconciler(owner, now, { kind: "poll", randomIndex: () => 0 }));
const reveals = (s: ServerState) => [...s.publicCards!, ...s.players.flatMap(p => p.hand)].filter(c => c.isRevealed);

async function seed(stage: ServerState["gameStage"] = "stage:in-game", bot = false) {
  let s = await repo.createGame({ hostPlayerId: H, hostName: "Host" });
  s.recoveryInitializedAt = T0;
  for (const [id, name] of [[G, "Guest"], [C, "Third"]]) s = applyGameAction(s, { type: "join", name }, id, T0);
  s.gameStage = stage; s.gameSubStage = stage === "stage:lobby" ? null : "sub:playing";
  s.players.forEach((p, i) => {
    p.lastSeenAt = i === 0 ? NOW : T0; p.isPlaying = i === 1;
    p.hand = [card(10 + i * 2, 8 + i), card(11 + i * 2, 9 + i)];
    p.wins = 0;
  });
  s.publicCards = [card(1, 5), card(2, 5), card(3, 5), card(4, 9)];
  if (bot) s.players[1].recovery = { controller: "bot", controlRevision: 2, returnRequested: false, excluded: false };
  await admin.set(key(s.gameId), JSON.stringify(s), { expiration: { type: "PX", value: 20_000 } });
  return s;
}

// Pause after the first watched read/transition, never by guessing scheduler timing.
function paused(id: string, transition: GameTransition) {
  let release!: () => void, reached!: () => void, attempts = 0;
  let firstRead: ServerState | undefined;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const ready = new Promise<void>(resolve => { reached = resolve; });
  const result = repo.updateGame(id, async s => {
    attempts++;
    if (attempts === 1) firstRead = structuredClone(s);
    const next = await transition(s);
    if (attempts === 1) { reached(); await gate; }
    return next;
  });
  // Attach immediately so deliberately rejected requests cannot go unhandled.
  const outcome = result.then(value => ({ value, error: undefined }), (error: unknown) => ({ value: undefined, error }));
  return { ready: Promise.race([ready, outcome.then(result => { if (result.error) throw result.error; })]), release, outcome, attempts: () => attempts, firstRead: () => firstRead };
}

/** All requests must WATCH/read/prepare the identical old state before any EXEC.
 * Releasing in order then forces every loser to encounter a real WATCH conflict,
 * with exactly one retry against the committed state. Factories are supplied once
 * per request, not reconstructed by this helper or the repository retry callback.
 */
async function contend(baseline: ServerState, transitions: GameTransition[]) {
  const requests = transitions.map(transition => paused(baseline.gameId, transition));
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.all(requests.map(request => request.ready)),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Concurrent watched reads did not reach the barrier")), 2000); }),
    ]);
    for (const request of requests) {
      expect(request.firstRead()).toEqual(baseline);
      expect(request.attempts()).toBe(1);
    }
    const outcomes = [];
    for (const request of requests) {
      request.release();
      outcomes.push(await request.outcome);
    }
    expect(requests.map(request => request.attempts())).toEqual(transitions.map((_, index) => index === 0 ? 1 : 2));
    return outcomes;
  } finally {
    clearTimeout(timer);
    // Also drain the clients on assertion failure or barrier timeout.
    requests.forEach(request => request.release());
    await Promise.all(requests.map(request => request.outcome));
  }
}

beforeAll(async () => {
  if (!URL) return;
  vi.stubEnv("REDIS_URL", URL);
  admin = createClient({ url: URL, socket: { connectTimeout: 5000, reconnectStrategy: () => false } });
  admin.on("error", () => {});
  await admin.connect();
  repo = new RedisGameRepository({ keyPrefix: PREFIX, now: () => NOW });
});
afterAll(async () => {
  if (!URL) return;
  try {
    const keys: string[] = [];
    for await (const batch of admin.scanIterator({ MATCH: `${PREFIX}*`, COUNT: 200 })) keys.push(...batch);
    if (keys.length) await admin.del(keys);
  } finally { await admin.close(); await closeRedis(); vi.unstubAllEnvs(); }
});
if (!URL) it.skip("recovery integration requires explicit disposable TEST_REDIS_URL", () => {});

(URL ? describe : describe.skip)("real Redis recovery serialization", () => {
  it.each(["stage:lobby", "stage:in-game", "stage:game-over"] as const)("%s heartbeat commits presence/revision, preserves game clock and declining TTL", async stage => {
    const s = await seed(stage);
    const before = await admin.pTTL(key(s.gameId));
    const next = await poll(s.gameId, G);
    expect(next.players[1].lastSeenAt).toBe(NOW);
    expect(next.revision).toBe(s.revision! + 1); expect(next.timestamp).toBe(s.timestamp);
    expect(await admin.pTTL(key(s.gameId))).toBeGreaterThan(0);
    expect(await admin.pTTL(key(s.gameId))).toBeLessThanOrEqual(before);
    expect((await poll(s.gameId, G, NOW + 4999)).revision).toBe(next.revision);
    expect((await poll(s.gameId, G, NOW + 5000)).revision).toBe(next.revision! + 1);
  });

  it("scheduling and concurrent one-time legacy observation keep TTL and give every old seat full grace", async () => {
    const s = await seed(); delete s.recoveryInitializedAt;
    s.players.forEach(p => { p.lastSeenAt = T0; delete p.recovery; });
    await admin.set(key(s.gameId), JSON.stringify(s), { expiration: { type: "PX", value: 20_000 } });
    const ttl = await admin.pTTL(key(s.gameId));
    const observations = await contend(s, [G, C, G].map(owner => createRoomReconciler(owner, NOW, { kind: "poll" })));
    expect(observations.every(result => result.error === undefined)).toBe(true);
    const observed = await read(s.gameId);
    expect(observed.recoveryInitializedAt).toBe(NOW); expect(observed.players[0].isHost).toBe(true);
    expect(observed.revision).toBe(s.revision! + 2); // one marker + two distinct heartbeats
    expect(toPublicState(observed, G, NOW).players.every(p => p.graceEndsAt === NOW + 60_000)).toBe(true);
    expect((await poll(s.gameId, G, NOW + 10_000)).recoveryInitializedAt).toBe(NOW);
    const observedTtl = await admin.pTTL(key(s.gameId));
    expect(observedTtl).toBeGreaterThan(0); expect(observedTtl).toBeLessThanOrEqual(ttl);
    const bot = await seed("stage:in-game", true), before = await admin.pTTL(key(bot.gameId));
    const scheduled = await poll(bot.gameId);
    expect(scheduled.botDueAt).toBe(NOW + 1000); expect(scheduled.timestamp).toBe(bot.timestamp);
    const scheduledTtl = await admin.pTTL(key(bot.gameId));
    expect(scheduledTtl).toBeGreaterThan(0); expect(scheduledTtl).toBeLessThanOrEqual(before);
  });

  it.each(["chat", "reveal"])("real %s activity renews EX", async kind => {
    const s = await seed();
    await act(s.gameId, kind === "chat" ? H : G, kind === "chat" ? { type: "chat", message: "actual activity" } : { type: "reveal-public", cardId: s.publicCards![0].id });
    expect(await admin.pTTL(key(s.gameId))).toBeGreaterThan(3_500_000);
    expect(await admin.pTTL(key(s.gameId))).toBeLessThanOrEqual(3_600_000);
  });

  it("reconnect committed before substitution makes its WATCH retry reject", async () => {
    const s = await seed(), pending = paused(s.gameId, factory(s, H, manage(s, "substitute-bot")));
    await pending.ready;
    try { await poll(s.gameId, G); } finally { pending.release(); }
    expect((await pending.outcome).error).toBeInstanceOf(Error); expect(pending.attempts()).toBe(2);
    const next = await read(s.gameId);
    expect(next.players[1].recovery!.controller).toBe("human"); expect(next.players[1].hand).toEqual(s.players[1].hand);
  });

  it("substitution committed first survives owner polling; only explicit request hands back", async () => {
    const s = await seed(); await act(s.gameId, H, manage(s, "substitute-bot"));
    const observed = await poll(s.gameId, G);
    expect(observed.players[1].recovery!.controller).toBe("bot");
    const returned = await act(s.gameId, G, { type: "request-control" });
    expect(returned.players[1].recovery).toMatchObject({ controller: "human", returnRequested: false });
    expect(returned.players[1].hand).toEqual(s.players[1].hand);
  });

  it("old host management paused before election loses authority; concurrent election chooses one next seat", async () => {
    const s = await seed(), pending = paused(s.gameId, factory(s, H, manage(s, "substitute-bot")));
    await pending.ready;
    try {
      // Both successors already live: election ordering cannot depend on which poll arrives first.
      const fresh = await read(s.gameId); fresh.players[1].lastSeenAt = NOW + 60_000; fresh.players[2].lastSeenAt = NOW + 60_000;
      await admin.set(key(s.gameId), JSON.stringify(fresh), { expiration: "KEEPTTL" });
      const elections = await contend(fresh, [G, C, G].map(owner => createRoomReconciler(owner, NOW + 60_000, { kind: "poll" })));
      expect(elections.every(result => result.error === undefined)).toBe(true);
      expect((await read(s.gameId)).revision).toBe(fresh.revision! + 1);
    } finally { pending.release(); }
    expect((await pending.outcome).error).toBeInstanceOf(Error);
    const next = await read(s.gameId);
    expect(next.players.filter(p => p.isHost).map(p => p.id)).toEqual([G]);
    expect(next.players.find(p => p.isPlaying)!.id).toBe(G);
    expect((await poll(s.gameId, H, NOW + 60_001)).players.find(p => p.isHost)!.id).toBe(G);
  });

  it("many polls of one due bot commit exactly one reveal and one next deadline", async () => {
    const s = await seed("stage:in-game", true); s.botDueAt = NOW;
    await admin.set(key(s.gameId), JSON.stringify(s), { expiration: "KEEPTTL" });
    const duePolls = await contend(s, Array.from({ length: 5 }, () => createRoomReconciler(H, NOW, { kind: "poll", randomIndex: () => 0 })));
    expect(duePolls.every(result => result.error === undefined)).toBe(true);
    const next = await read(s.gameId);
    expect(reveals(next)).toHaveLength(1); expect(next.botDueAt).toBe(NOW + 1000);
    expect(next.players.map(p => p.wins)).toEqual([0, 0, 0]); expect(next.revision).toBe(s.revision! + 1);
  });

  it.each([[false, "public"], [true, "public"], [false, "player"], [true, "player"]] as const)("bot WATCH retry pins selected concrete card (changed: %s, endpoint: %s)", async (changed, endpoint) => {
    const s = await seed("stage:in-game", true); s.botDueAt = NOW;
    await admin.set(key(s.gameId), JSON.stringify(s), { expiration: "KEEPTTL" });
    let decisions = 0;
    const reconcile = createRoomReconciler(H, NOW, { kind: "poll", randomIndex: () => { decisions++; return endpoint === "player" ? 4 : 0; } });
    const pending = paused(s.gameId, reconcile); await pending.ready;
    try {
      if (changed) await repo.updateGame(s.gameId, state => {
        (endpoint === "player" ? state.players[0].hand[0] : state.publicCards![0]).isRevealed = true;
        return state;
      });
      else await act(s.gameId, H, { type: "chat", message: "force unrelated WATCH retry" });
    } finally { pending.release(); }
    expect((await pending.outcome).error).toBeUndefined(); expect(pending.attempts()).toBe(2); expect(decisions).toBe(1);
    const next = await read(s.gameId);
    expect(reveals(next).map(c => c.id)).toEqual([endpoint === "player" ? s.players[0].hand[0].id : s.publicCards![0].id]);
    expect(next.publicCards![1].isRevealed).toBe(false);
    expect(next.players[0].hand[1].isRevealed).toBe(false);
    expect(next.botDueAt).toBe(changed ? NOW : NOW + 1000);
  });

  it("delayed human reveal cannot cross substitution plus handback even when human again", async () => {
    const s = await seed(), pending = paused(s.gameId, factory(s, G, { type: "reveal-public", cardId: s.publicCards![0].id }));
    await pending.ready;
    try {
      await act(s.gameId, H, manage(s, "substitute-bot"));
      await act(s.gameId, G, { type: "request-control" });
    } finally { pending.release(); }
    expect((await pending.outcome).error).toBeInstanceOf(Error);
    const next = await read(s.gameId);
    expect(next.players[1].recovery!.controller).toBe("human");
    expect(next.players[1].recovery!.controlRevision).toBeGreaterThan(s.players[1].recovery!.controlRevision);
    expect(reveals(next)).toHaveLength(0);
  });

  it("sole live bot owner drives partial challenge, then exactly one handback before any further move", async () => {
    const s = await seed("stage:in-game", true); s.players[0].lastSeenAt = T0;
    s.publicCards![0].isRevealed = true; s.botDueAt = NOW + 1000;
    await admin.set(key(s.gameId), JSON.stringify(s), { expiration: "KEEPTTL" });
    const requested = await act(s.gameId, G, { type: "request-control" });
    expect(requested.players[1].recovery!.returnRequested).toBe(true); expect(requested.botDueAt).toBe(NOW + 1000);
    expect(reveals(await poll(s.gameId, G, NOW + 1000))).toHaveLength(2);
    expect((await poll(s.gameId, G, NOW + 2000)).gameSubStage).toBe("sub:settling");
    const settled = await poll(s.gameId, G, NOW + 4001);
    expect(settled.players[1].collection).toHaveLength(3);
    expect(settled.players[1].recovery).toMatchObject({ controller: "human", returnRequested: false });
    expect(settled.botDueAt).toBeUndefined(); expect(reveals(settled)).toHaveLength(0);
    expect((await poll(s.gameId, G, NOW + 5000)).players[1].recovery!.controlRevision).toBe(settled.players[1].recovery!.controlRevision);
  });

  it("no authenticated requests means no autonomous bot progress or expiry renewal", async () => {
    const s = await seed("stage:in-game", true); s.players.forEach(p => { p.lastSeenAt = T0; }); s.botDueAt = NOW;
    await admin.set(key(s.gameId), JSON.stringify(s), { expiration: { type: "PX", value: 20_000 } });
    const ttl = await admin.pTTL(key(s.gameId));
    // Pure repository reads do not forge an authenticated observer heartbeat.
    expect(await read(s.gameId)).toEqual(s); expect(await read(s.gameId)).toEqual(s);
    expect(await admin.pTTL(key(s.gameId))).toBeLessThanOrEqual(ttl);
  });

  it("lobby removal/rejoin allocates unique seat and fresh token; old membership cannot act", async () => {
    const s = await seed("stage:lobby"), old = factory(s, G, { type: "ready", timerRevision: 0, isReady: true });
    await act(s.gameId, H, manage(s, "remove-seat"));
    await expect(poll(s.gameId, G)).rejects.toThrow();
    const rejoined = await repo.updateGame(s.gameId, state => applyGameAction(state, { type: "join", name: "Again" }, G, NOW));
    expect(rejoined.players.map(p => p.seat)).toEqual([1, 3, 2]);
    expect(new Set(rejoined.players.map(p => p.seat)).size).toBe(3);
    expect(rejoined.players[2].recovery!.controlRevision).toBeGreaterThan(s.players[1].recovery!.controlRevision);
    await expect(repo.updateGame(s.gameId, old)).rejects.toThrow(/control changed/i);
  });

  it.each(["return", "exclusion"] as const)("rematch WATCH retry serializes %s before Start without double score/deal", async kind => {
    const s = await seed("stage:game-over", true);
    s.players[2].lastSeenAt = NOW;
    s.players.forEach(p => { p.rematchReady = true; });
    s.players[1].isWinner = true; s.players[1].wins = 1;
    s.players[1].collection = [card(30, 7, true), card(31, 7, true), card(32, 7, true)];
    s.roundResult = { roundNumber: 1, winnerId: G, reason: "sevens" };
    await admin.set(key(s.gameId), JSON.stringify(s), { expiration: "KEEPTTL" });
    const pending = paused(s.gameId, factory(s, H, { type: "rematch-start", timerRevision: 0, roundNumber: 1 }));
    await pending.ready;
    try {
      if (kind === "return") await act(s.gameId, G, { type: "request-control" });
      else {
        const excluded = await act(s.gameId, H, manage(s, "remove-seat"));
        expect(excluded.roundResult).toEqual(s.roundResult);
        expect(excluded.players[1].collection).toEqual(s.players[1].collection);
        expect(toPublicState(excluded, H, NOW).players[1]).toMatchObject({ isWinner: true, wins: 1, recovery: { excluded: true } });
        await expect(poll(s.gameId, G)).rejects.toThrow();
      }
    } finally { pending.release(); }
    const outcome = await pending.outcome;
    if (kind === "return") {
      expect(outcome.error).toBeInstanceOf(Error);
      const returned = await read(s.gameId);
      expect(returned.roundNumber).toBe(1); expect(returned.players[1].rematchReady).toBe(false);
      expect(returned.players[1].wins).toBe(1);
      await act(s.gameId, G, { type: "rematch-ready", timerRevision: 0, roundNumber: 1, isReady: true });
    } else expect(outcome.error).toBeUndefined();
    if (kind === "return") {
      const latest = await read(s.gameId);
      const starts = await contend(latest, [1, 2].map(() => factory(latest, H, { type: "rematch-start", timerRevision: 0, roundNumber: 1 })));
      expect(starts.filter(result => result.error === undefined)).toHaveLength(1);
      expect(starts[1].error).toBeInstanceOf(Error);
      expect((await read(s.gameId)).revision).toBe(latest.revision! + 1);
    }
    const next = await read(s.gameId);
    expect(next.roundNumber).toBe(2); expect(next.roundResult).toBeUndefined();
    expect(next.players.map(p => p.id)).toEqual(kind === "return" ? [H, G, C] : [H, C]);
    expect(next.players.find(p => p.id === G)?.wins ?? 1).toBe(1);
    const oldIds = new Set(s.players.flatMap(p => [...p.hand, ...p.collection]).concat(s.publicCards!).map(c => c.id));
    expect(next.players.flatMap(p => p.hand).every(c => !oldIds.has(c.id) && !c.isRevealed)).toBe(true);
    await expect(act(s.gameId, H, manage(s, "remove-seat"))).rejects.toThrow();
    expect((await read(s.gameId)).roundNumber).toBe(2);
  });

  it.each(["return", "exclusion"] as const)("Start committed first rejects delayed result-screen %s without a second deal", async kind => {
    const s = await seed("stage:game-over", true);
    s.players[2].lastSeenAt = NOW; s.players.forEach(p => { p.rematchReady = true; });
    s.players[1].isWinner = true; s.players[1].wins = 1;
    s.players[1].collection = [card(30, 7, true), card(31, 7, true), card(32, 7, true)];
    s.roundResult = { roundNumber: 1, winnerId: G, reason: "sevens" };
    await admin.set(key(s.gameId), JSON.stringify(s), { expiration: "KEEPTTL" });
    const delayed = factory(s, kind === "return" ? G : H, kind === "return" ? { type: "request-control" } : manage(s, "remove-seat"));
    const started = await act(s.gameId, H, { type: "rematch-start", timerRevision: 0, roundNumber: 1 });
    await expect(repo.updateGame(s.gameId, delayed)).rejects.toThrow(/changed/i);
    expect(await read(s.gameId)).toEqual(started);
    expect(started.roundNumber).toBe(2); expect(started.players[1].wins).toBe(1);
  });

  it("projection stays private and revisions monotonic; spoofed control and malformed storage fail closed", async () => {
    const s = await seed(), one = await poll(s.gameId, G), two = await act(s.gameId, H, { type: "chat", message: "hello" });
    expect([s.revision, one.revision, two.revision]).toEqual([0, 1, 2]);
    const view = toPublicState(two, H, NOW);
    for (const field of ["history", "cardDeck", "session", "botDueAt", "recoveryInitializedAt"]) expect(view).not.toHaveProperty(field);
    expect(view.players[1].hand.every(c => c.number === undefined)).toBe(true);
    expect(view.players[0].hand.every(c => c.number !== undefined)).toBe(true);
    const raw = await admin.get(key(s.gameId));
    const spoof = createRoomReconciler(G, NOW, { kind: "action", action: manage(two, "substitute-bot", C), context: context(two, G) });
    await expect(repo.updateGame(s.gameId, spoof)).rejects.toThrow(/host/i);
    expect(await admin.get(key(s.gameId))).toBe(raw);
    const bad = JSON.stringify({ ...two, players: two.players.map((p, i) => i === 1 ? { ...p, recovery: { ...p.recovery, controlRevision: -1 } } : p) });
    await admin.set(key(s.gameId), bad, { expiration: "KEEPTTL" });
    await expect(poll(s.gameId)).rejects.toThrow(); expect(await admin.get(key(s.gameId))).toBe(bad);
  });
});
