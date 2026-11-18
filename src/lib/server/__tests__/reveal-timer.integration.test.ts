import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createClient, type RedisClientType } from "redis";
import type { ServerState } from "@/types";
import { closeRedis } from "@/lib/redis";
import { recoveryOf } from "@/lib/room-recovery";
import { timerRevisionOf, type RevealTimerSeconds } from "@/lib/reveal-timer";
import { findUnrevealedCardId } from "@/lib/game-helper";
import { RedisGameRepository, type GameTransition } from "../game-repository";
import { unwrapRoomWrite } from "../game-repository";
import { ConflictError } from "../errors";
import { applyGameAction, type GameAction } from "../game-engine";
import { configureRevealTimer } from "../reveal-timer";
import { createRoomCommand } from "../room-command";
import { createGameApi } from "../game-api";
import { hashSessionToken, InMemorySessionStore, issueSession } from "../session";

// Deliberate opt-in: never fall back to the application's REDIS_URL.
const URL = process.env.TEST_REDIS_URL?.trim();
const PREFIX = `nana-timer-itest:${randomUUID()}:`;
const T0 = 1_700_000_000_000, DEADLINE = T0 + 30_000;
const H = "a".repeat(32), G = "b".repeat(32), C = "c".repeat(32);
const CHOICE = "d".repeat(24);
const key = (s: ServerState) => `${PREFIX}game:${s.gameId}`;
const card = (id: number, number: number, isRevealed = false) => ({ id: id.toString(16).padStart(24, "0"), number, isRevealed });
const control = (s: ServerState, owner = H) => ({ roundNumber: s.roundNumber ?? 1, controlRevision: recoveryOf(s.players.find(p => p.id === owner)!).controlRevision });
const consent = (s: ServerState, owner = H) => ({ ...control(s, owner), timerRevision: timerRevisionOf(s) });
let admin: RedisClientType, repo: RedisGameRepository;
const read = async (s: ServerState) => (await repo.readGame(s.gameId))!;
async function store(s: ServerState) { await admin.set(key(s), JSON.stringify(s), { expiration: { type: "PX", value: 20_000 } }); }

async function seed(stage: ServerState["gameStage"] = "stage:in-game") {
  let s = await repo.createGame({ hostPlayerId: H, hostName: "Host" });
  for (const [id, name] of [[G, "Guest"], [C, "Third"]]) s = applyGameAction(s, { type: "join", name }, id, T0);
  s.gameStage = stage; s.gameSubStage = stage === "stage:in-game" ? "sub:playing" : null;
  s.players.forEach((p, i) => { p.lastSeenAt = T0; p.isPlaying = stage === "stage:in-game" && i === 0; p.isReady = true; p.rematchReady = true; p.wins = 0; p.hand = stage === "stage:lobby" ? [] : [card(10 + i, 9)]; });
  s.publicCards = stage === "stage:lobby" ? [] : [card(1, 5), card(2, 5), card(3, 5), card(4, 9)];
  if (stage === "stage:in-game") {
    s.revealTimerSeconds = 30;
    s.revealChoice = { id: CHOICE, playerId: H, ...control(s), expiresAt: DEADLINE, startedByTimeout: false };
  }
  if (stage === "stage:game-over") {
    s.players[0].collection = [card(30, 7, true), card(31, 7, true), card(32, 7, true)];
    s.players[0].isWinner = true; s.players[0].wins = 1;
    s.roundResult = { roundNumber: 1, winnerId: H, reason: "sevens" };
  }
  await store(s); return s;
}

function action(s: ServerState, owner: string, intent: GameAction, clock: number | (() => number) = T0) {
  return createRoomCommand(owner, clock, { kind: "action", action: intent, context: { kind: "human", ...control(s, owner) }, timerRevision: timerRevisionOf(s), choiceId: s.revealChoice?.id });
}
function config(s: ServerState, seconds: RevealTimerSeconds): GameTransition {
  const expected = consent(s);
  return current => configureRevealTimer(current, H, seconds, expected, T0);
}
const reveal = (s: ServerState, index = 0, clock: number | (() => number) = T0) => action(s, H, { type: "reveal-public", cardId: s.publicCards![index].id }, clock);
async function commit(s: ServerState, command: ReturnType<typeof createRoomCommand>) {
  const next = await repo.updateGame(s.gameId, command.transition);
  const rejection = command.rejection();
  if (rejection) throw rejection;
  return next;
}

// Both candidates are computed against the same actual WATCH read; release in
// a selected order, and assert the exact retry count, not eventual convergence.
function paused(s: ServerState, transition: GameTransition) {
  let release!: () => void, reached!: () => void, attempts = 0;
  let firstRead: ServerState | undefined;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const ready = new Promise<void>(resolve => { reached = resolve; });
  const outcome = repo.updateGame(s.gameId, async current => {
    attempts++; if (attempts === 1) firstRead = structuredClone(current);
    const candidate = await transition(current);
    if (attempts === 1) { reached(); await gate; }
    return candidate;
  }).then(value => ({ value, error: undefined }), (error: unknown) => ({ value: undefined, error }));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const waiting = Promise.race([ready, outcome.then(result => { if (result.error) throw result.error; }), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("WATCH read barrier timed out")), 2000); })]);
  void waiting.catch(() => undefined);
  return { release: () => { clearTimeout(timer); release(); }, ready: waiting, outcome, attempts: () => attempts, firstRead: () => firstRead };
}
async function contend(s: ServerState, transitions: GameTransition[]) {
  const requests = transitions.map(transition => paused(s, transition));
  try {
    await Promise.all(requests.map(r => r.ready));
    for (const request of requests) { expect(request.firstRead()).toEqual(s); expect(request.attempts()).toBe(1); }
    const results = [];
    for (const request of requests) { request.release(); results.push(await request.outcome); }
    expect(requests.map(r => r.attempts())).toEqual(transitions.map((_, i) => i === 0 ? 1 : 2));
    return results;
  } finally { requests.forEach(r => r.release()); await Promise.all(requests.map(r => r.outcome)); }
}

beforeAll(async () => {
  if (!URL) return;
  vi.stubEnv("REDIS_URL", URL);
  admin = createClient({ url: URL, socket: { connectTimeout: 5000, reconnectStrategy: () => false } });
  admin.on("error", () => {}); await admin.connect();
  repo = new RedisGameRepository({ keyPrefix: PREFIX, now: () => T0 });
});
afterAll(async () => {
  if (!URL) return;
  try {
    if (admin?.isReady) {
      const keys: string[] = [];
      for await (const batch of admin.scanIterator({ MATCH: `${PREFIX}*`, COUNT: 200 })) keys.push(...batch);
      if (keys.length) await admin.del(keys);
    }
  } finally { if (admin?.isOpen) await admin.close(); await closeRedis(); vi.unstubAllEnvs(); }
});

(URL ? describe : describe.skip)("real Redis reveal timer ordering", () => {
  it.each([["stage:lobby", true], ["stage:lobby", false], ["stage:game-over", true], ["stage:game-over", false]] as const)("configuration versus Ready in %s (configuration first %s) binds displayed consent", async (stage, configFirst) => {
    const s = await seed(stage); s.players[1].isReady = false; s.players[1].rematchReady = false; await store(s);
    const ready = action(s, G, stage === "stage:lobby" ? { type: "ready", isReady: true, timerRevision: 0 } : { type: "rematch-ready", roundNumber: 1, isReady: true, timerRevision: 0 });
    const results = await contend(s, configFirst ? [config(s, 30), ready.transition] : [ready.transition, config(s, 30)]);
    expect(results[0].error).toBeUndefined();
    if (configFirst) expect(results[1].error).toBeInstanceOf(Error); else expect(results[1].error).toBeUndefined();
    const next = await read(s);
    expect(next.timerRevision).toBe(1); expect(next.revealTimerSeconds).toBe(30); expect(next.players[1].isReady).toBe(false);
    expect(next.players[1].rematchReady).toBe(false);
    expect(next.revision).toBe(s.revision! + (configFirst ? 1 : 2));
    expect(next.publicCards).toEqual(s.publicCards); expect(next.messages).toEqual(s.messages);
  });
  it.each(["stage:lobby", "stage:game-over"] as const)("away and back invalidates delayed %s consent", async stage => {
    const s = await seed(stage);
    const intent: GameAction = stage === "stage:lobby" ? { type: "ready", isReady: true, timerRevision: 0 } : { type: "rematch-ready", roundNumber: 1, isReady: true, timerRevision: 0 };
    s.players[1].isReady = false; s.players[1].rematchReady = false; await store(s);
    const pending = paused(s, action(s, G, intent).transition);
    try {
      await pending.ready; expect(pending.firstRead()).toEqual(s);
      const changed = await repo.updateGame(s.gameId, config(s, 30));
      const back = await repo.updateGame(s.gameId, config(changed, 0));
      expect(back.timerRevision).toBe(2);
    } finally { pending.release(); await pending.outcome; }
    expect(pending.attempts()).toBe(2); expect((await pending.outcome).error).toBeInstanceOf(Error);
    const next = await read(s); expect(next.revision).toBe(s.revision! + 2); expect(next.revealTimerSeconds).toBe(0);
    expect(next.players[1]).toMatchObject({ isReady: false, rematchReady: false });
  });
  it.each(["stage:lobby", "stage:game-over"] as const)("configuration versus deal in %s has exactly one valid ordering", async stage => {
    for (const configFirst of [true, false]) {
      const s = await seed(stage);
      const start = action(s, H, stage === "stage:lobby" ? { type: "start", timerRevision: 0 } : { type: "rematch-start", roundNumber: 1, timerRevision: 0 });
      const results = await contend(s, configFirst ? [config(s, 30), start.transition] : [start.transition, config(s, 30)]);
      expect(results[0].error).toBeUndefined(); expect(results[1].error).toBeInstanceOf(Error);
      const next = await read(s); expect(next.revision).toBe(s.revision! + 1);
      expect(next.gameStage).toBe(configFirst ? stage : "stage:in-game");
      expect(next.revealTimerSeconds).toBe(configFirst ? 30 : 0); expect(next.timerRevision).toBe(configFirst ? 1 : 0);
      expect(next).not.toHaveProperty("revealChoice");
      if (stage === "stage:game-over") expect(next.players[0].wins).toBe(1);
    }
  });
  it("two due polls expire one choice once, no second timeout/bot reveal, preserving declining TTL", async () => {
    const s = await seed(); s.publicCards![0].isRevealed = true;
    s.players[1].recovery!.controller = "bot"; await store(s);
    const ttl = await admin.pTTL(key(s));
    const commands = [H, C].map(owner => createRoomCommand(owner, () => DEADLINE, { kind: "poll" }));
    const results = await contend(s, commands.map(command => command.transition));
    expect(results.every(r => !r.error)).toBe(true);
    const next = await read(s);
    expect(next.revision).toBe(s.revision! + 2); // expiry, then independent bot scheduling only
    expect(next.revealChoice).toMatchObject({ playerId: G, expiresAt: DEADLINE + 30_000, startedByTimeout: true });
    expect(next.revealChoice!.id).not.toBe(CHOICE); expect(results[1].value!.revealChoice!.id).toBe(results[0].value!.revealChoice!.id);
    expect(next.publicCards!.every(c => !c.isRevealed)).toBe(true); expect(next.messages).toEqual(s.messages);
    expect(next.players.map(p => p.collection)).toEqual(s.players.map(p => p.collection));
    const after = await admin.pTTL(key(s)); expect(after).toBeGreaterThan(0); expect(after).toBeLessThanOrEqual(ttl);
    const again = await repo.pollGame(s.gameId, C, () => DEADLINE);
    expect(again!.revision).toBe(next.revision); expect(again!.revealChoice).toEqual(next.revealChoice);
  });
  it("accepted before-deadline reveal beats later timeout and starts exactly one new interval", async () => {
    const s = await seed();
    const accepted = reveal(s, 0, () => DEADLINE - 1), poll = createRoomCommand(C, () => DEADLINE, { kind: "poll" });
    const results = await contend(s, [accepted.transition, poll.transition]);
    expect(results.every(r => !r.error)).toBe(true);
    const next = await read(s); expect(next.revision).toBe(s.revision! + 2); // reveal then observer heartbeat
    expect(next.publicCards!.filter(c => c.isRevealed)).toEqual([s.publicCards![0]].map(c => ({ ...c, isRevealed: true })));
    expect(next.revealChoice).toMatchObject({ playerId: H, expiresAt: DEADLINE - 1 + 30_000, startedByTimeout: false });
    expect(results[1].value!.revealChoice).toEqual(results[0].value!.revealChoice);
    expect(await admin.pTTL(key(s))).toBeGreaterThan(3_500_000);
  });
  it("timeout winning first cannot reinterpret the old reveal", async () => {
    const s = await seed(), late = reveal(s, 0, () => DEADLINE - 1);
    const poll = createRoomCommand(C, () => DEADLINE, { kind: "poll" });
    const results = await contend(s, [poll.transition, late.transition]);
    expect(results[0].error).toBeUndefined(); expect(results[1].error).toBeInstanceOf(Error);
    const next = await read(s); expect(next.revision).toBe(s.revision! + 1); expect(next.players.find(p => p.isPlaying)!.id).toBe(G);
    expect(next.publicCards).toEqual(s.publicCards); expect(next.revealChoice!.expiresAt).toBe(DEADLINE + 30_000);
  });
  it("retry reads a fresh decision clock crossing deadline and commits expiry before rejecting intent", async () => {
    const s = await seed(); let now = DEADLINE - 1, reads = 0;
    const command = reveal(s, 0, () => { reads++; return now; });
    const pending = paused(s, command.transition);
    try {
      await pending.ready; expect(reads).toBe(1);
      await repo.updateGame(s.gameId, current => ({ ...current, messages: [{ playerName: "Guest", content: "concurrent", timestamp: T0 }] }));
      now = DEADLINE;
    } finally { pending.release(); await pending.outcome; }
    expect(pending.attempts()).toBe(2); expect(reads).toBe(2); expect((await pending.outcome).error).toBeUndefined();
    expect(command.rejection()?.status).toBe(409);
    const next = await read(s); expect(next.revision).toBe(s.revision! + 2); expect(next.publicCards).toEqual(s.publicCards);
    expect(next.revealChoice).toMatchObject({ playerId: G, expiresAt: DEADLINE + 30_000 });
  });
  it("two reveals of one displayed choice cannot reveal a second card after retry", async () => {
    const s = await seed(), first = reveal(s), second = reveal(s, 1);
    const results = await contend(s, [first.transition, second.transition]);
    expect(results[0].error).toBeUndefined(); expect(results[1].error).toBeInstanceOf(Error);
    const next = await read(s); expect(next.revision).toBe(s.revision! + 1);
    expect(next.publicCards!.map(c => c.isRevealed)).toEqual([true, false, false, false]);
    expect(next.revealChoice).toMatchObject({ playerId: H, expiresAt: DEADLINE, startedByTimeout: false });
    expect(next.revealChoice!.id).not.toBe(CHOICE);
  });
  it.each(["min", "max"] as const)("human %s WATCH retry pins its automatically captured endpoint even with timer Off", async minMax => {
    const s = await seed(); s.revealTimerSeconds = 0; delete s.revealChoice;
    s.players[1].hand = [card(80, 5), card(81, 5), card(82, 5)];
    await store(s);
    const originalId = s.players[1].hand[minMax === "min" ? 0 : 2].id;
    const nextId = s.players[1].hand[1].id;
    const intent = { type: "reveal-player", targetPlayerId: G, minMax } as const;
    expect(intent).not.toHaveProperty("selectedCardId");
    expect(findUnrevealedCardId(s.players[1].hand, minMax)).toBe(originalId);
    const command = action(s, H, intent);
    const watchedReads: ServerState[] = [], candidates: ServerState[] = [];
    const pending = paused(s, async current => {
      watchedReads.push(structuredClone(current));
      const candidate = await command.transition(current);
      candidates.push(structuredClone(unwrapRoomWrite(candidate)));
      return candidate;
    });
    let winner!: ServerState, winnerAttempts = 0;
    try {
      await pending.ready;
      expect(pending.attempts()).toBe(1); expect(pending.firstRead()).toEqual(s);
      expect(watchedReads).toEqual([s]); expect(candidates).toHaveLength(1);
      expect(candidates[0].players[1].hand).toEqual(s.players[1].hand.map(c => ({ ...c, isRevealed: c.id === originalId })));
      expect(candidates[0].gameSubStage).toBe("sub:playing");
      expect(await read(s)).toEqual(s); // first candidate has not committed
      const competing = action(s, H, intent); // another human command, also no manual target token
      winner = await repo.updateGame(s.gameId, current => { winnerAttempts++; return competing.transition(current); });
      expect(competing.rejection()).toBeUndefined(); expect(winnerAttempts).toBe(1);
      expect(winner.revision).toBe(s.revision! + 1);
      expect(winner.players[1].hand).toEqual(candidates[0].players[1].hand);
      expect(findUnrevealedCardId(winner.players[1].hand, minMax)).toBe(nextId);
      expect(winner.players[1].hand.find(c => c.id === nextId)!.isRevealed).toBe(false);
      expect(winner.gameSubStage).toBe("sub:playing");
      expect(control(winner)).toEqual(control(s)); expect(winner.players.find(p => p.isPlaying)!.id).toBe(H);
      expect(winner).not.toHaveProperty("revealChoice"); // no choice/controller/turn guard can mask target pinning
    } finally { pending.release(); await pending.outcome; }
    const outcome = await pending.outcome;
    expect(pending.attempts()).toBe(2); expect(watchedReads).toEqual([s, winner]);
    expect(findUnrevealedCardId(watchedReads[0].players[1].hand, minMax)).toBe(originalId);
    expect(findUnrevealedCardId(watchedReads[1].players[1].hand, minMax)).toBe(nextId);
    const next = await read(s);
    expect(next.players[1].hand.filter(c => c.isRevealed).map(c => c.id)).toEqual([originalId]);
    expect(next.players[1].hand.find(c => c.id === nextId)!.isRevealed).toBe(false);
    expect(next.revision).toBe(s.revision! + 1); expect(next).toEqual(winner);
    expect(outcome.error).toBeInstanceOf(ConflictError);
    expect((outcome.error as Error).message).toMatch(/selected card changed/i);
    expect(outcome.value).toBeUndefined(); expect(candidates).toHaveLength(1);
    expect(command.rejection()).toBeUndefined(); // transition itself rejected before any retry write
    expect(s.players[1].hand.every(c => !c.isRevealed)).toBe(true);
  });
  it("old choice is rejected in the same player's later turn, even with fresh turn/controller tokens", async () => {
    const s = await seed(); let next = s;
    for (let index = 1; index <= 3; index++) next = await commit(next, createRoomCommand(H, () => T0 + index * 30_000, { kind: "poll" }));
    expect(next.revealChoice!.playerId).toBe(H); expect(next.revision).toBe(s.revision! + 3);
    const stale = createRoomCommand(H, () => T0 + 90_001, { kind: "action", action: { type: "reveal-public", cardId: s.publicCards![0].id }, context: { kind: "human", ...control(next) }, timerRevision: 0, choiceId: CHOICE });
    await expect(commit(next, stale)).rejects.toThrow(/choice/i);
    expect(await read(s)).toEqual(next);
  });
  it("partial-challenge handback versus substitution invalidates delayed LOW/HIGH without extending choice", async () => {
    const s = await seed(); s.players[0].lastSeenAt = T0 - 70_000;
    s.recoveryInitializedAt = T0 - 100_000;
    s.publicCards![0].isRevealed = true; await store(s);
    const pending = paused(s, action(s, H, { type: "reveal-player", targetPlayerId: G, minMax: "min" }).transition);
    try {
      await pending.ready;
      const bot = await commit(s, action(s, G, { type: "substitute-bot", targetPlayerId: H, targetControlRevision: control(s).controlRevision }));
      expect(bot.revealChoice).toMatchObject({ expiresAt: DEADLINE, playerId: H }); expect(bot.revealChoice!.id).not.toBe(CHOICE);
      const requested = await commit(bot, action(bot, H, { type: "request-control" }, DEADLINE - 1));
      expect(requested.players[0].recovery).toMatchObject({ controller: "bot", returnRequested: true });
      expect(requested.revealChoice).toEqual(bot.revealChoice);
    } finally { pending.release(); await pending.outcome; }
    expect(pending.attempts()).toBe(2); expect((await pending.outcome).error).toBeInstanceOf(Error);
    const next = await read(s); expect(next.revision).toBe(s.revision! + 2); expect(next.players[1].hand).toEqual(s.players[1].hand);
    expect(next.publicCards).toEqual(s.publicCards);
    const expired = await commit(next, createRoomCommand(G, () => DEADLINE, { kind: "poll" }));
    expect(expired.revealChoice).toMatchObject({ playerId: G, expiresAt: DEADLINE + 30_000 });
    expect(expired.players[0].recovery!.controller).toBe("bot");
    const handed = await repo.pollGame(s.gameId, H, () => DEADLINE + 1);
    expect(handed!.players[0].recovery!.controller).toBe("human"); expect(handed!.revealChoice).toEqual(expired.revealChoice);
  });
  it("automatic timeout and heartbeat preserve TTL; real chat and genuine config renew it", async () => {
    const s = await seed(); let ttl = await admin.pTTL(key(s));
    const present = await repo.pollGame(s.gameId, G, () => T0 + 5000);
    let after = await admin.pTTL(key(s)); expect(after).toBeGreaterThan(0); expect(after).toBeLessThanOrEqual(ttl); ttl = after;
    expect(present!.revealChoice).toEqual(s.revealChoice);
    const expired = await repo.pollGame(s.gameId, H, () => DEADLINE);
    after = await admin.pTTL(key(s)); expect(after).toBeGreaterThan(0); expect(after).toBeLessThanOrEqual(ttl);
    expect(expired!.revision).toBe(s.revision! + 2);
    await commit(expired!, createRoomCommand(H, () => DEADLINE, { kind: "chat", action: { type: "chat", message: "real activity" } }));
    expect(await admin.pTTL(key(s))).toBeGreaterThan(3_500_000);
    const lobby = await seed("stage:lobby");
    await repo.updateGame(lobby.gameId, config(lobby, 60));
    expect(await admin.pTTL(key(lobby))).toBeGreaterThan(3_500_000);
  });

  it.each(["host-transfer", "active-handback", "heartbeat", "legacy-defaults"] as const)("near-idle %s plus timeout preserves only coordination-only expiry", async recovery => {
    const s = await seed(), now = T0 + 70_000;
    let owner = H;
    if (recovery === "host-transfer") owner = G;
    if (recovery === "active-handback") {
      s.players[0].isHost = false;
      s.players[1].isHost = true; s.players[1].lastSeenAt = now;
      s.players[0].recovery = { controller: "bot", controlRevision: 2, returnRequested: true, excluded: false };
      s.revealChoice!.controlRevision = 2;
    }
    if (recovery === "legacy-defaults") {
      delete s.recoveryInitializedAt;
      s.players.forEach(player => { delete player.recovery; });
    }
    await store(s); await admin.pExpire(key(s), 2000);
    const before = await admin.pTTL(key(s));
    expect(before).toBeGreaterThan(0); expect(before).toBeLessThanOrEqual(2000);
    const next = (await repo.pollGame(s.gameId, owner, () => now))!;
    const after = await admin.pTTL(key(s));
    if (recovery === "host-transfer" || recovery === "active-handback") expect(after).toBeGreaterThan(3_500_000);
    else { expect(after).toBeGreaterThan(0); expect(after).toBeLessThanOrEqual(before); }
    if (recovery === "host-transfer") expect(next.players.find(player => player.isHost)?.id).toBe(G);
    if (recovery === "active-handback") expect(next.players[0].recovery).toEqual({ controller: "human", controlRevision: s.revision! + 1, returnRequested: false, excluded: false });
    expect(next.revealChoice).toMatchObject({ playerId: G, expiresAt: now + 30_000, startedByTimeout: true });
    expect(next.players.map(player => player.isPlaying)).toEqual([false, true, false]);
    expect(next.publicCards).toEqual(s.publicCards); expect(next.messages).toEqual(s.messages);
    expect(next.revision).toBe(s.revision! + 1);
  });

  async function http(s: ServerState, now: () => number) {
    const origin = "https://cards.example.com";
    const serverConfig = { nodeEnv: "development" as const, appOrigin: origin, sessionTtlSeconds: 3600 };
    const sessions = new InMemorySessionStore();
    const issued = await issueSession(sessions, serverConfig, () => T0);
    await sessions.put(hashSessionToken(issued.token), { playerId: H, createdAt: T0, expiresAt: T0 + 3_600_000 }, 3600);
    const api = createGameApi({ config: serverConfig, sessions, repository: repo, now,
      limiter: { check: async () => ({ allowed: true, limit: 120, remaining: 119, retryAfterSeconds: 0, resetSeconds: 60 }) } });
    return (body: object) => api.action(new Request(`${origin}/api/action`, { method: "POST", headers: { origin, "content-type": "application/json", cookie: `nana_session=${issued.token}` }, body: JSON.stringify({ roomId: s.gameId, ...body }) }));
  }
  it("late actual HTTP reveal returns 409 only after expiry commits, without idle renewal", async () => {
    const s = await seed(), send = await http(s, () => DEADLINE);
    const ttl = await admin.pTTL(key(s));
    const response = await send({ action: "reveal-public", cardId: s.publicCards![0].id, ...consent(s), choiceId: CHOICE });
    expect(response.status).toBe(409);
    const next = await read(s); expect(next.revision).toBe(s.revision! + 1); expect(next.publicCards).toEqual(s.publicCards);
    expect(next.revealChoice).toMatchObject({ playerId: G, expiresAt: DEADLINE + 30_000, startedByTimeout: true });
    const after = await admin.pTTL(key(s)); expect(after).toBeGreaterThan(0); expect(after).toBeLessThanOrEqual(ttl);
  });
  it("due-timer actual reaction API is isolated; overdue valid chat commits one timeout and message", async () => {
    const s = await seed(), send = await http(s, () => DEADLINE);
    s.publicCards![0].isRevealed = true; await store(s);
    const ttl = await admin.pTTL(key(s));
    expect((await send({ action: "react", kind: "nice", ...control(s) })).status).toBe(200);
    const reacted = await read(s); expect(reacted.revealChoice).toEqual(s.revealChoice);
    expect(reacted.publicCards).toEqual(s.publicCards); expect(reacted.messages).toEqual(s.messages); expect(reacted.timestamp).toBe(s.timestamp);
    const after = await admin.pTTL(key(s)); expect(after).toBeGreaterThan(0); expect(after).toBeLessThanOrEqual(ttl);
    expect((await send({ action: "chat", message: "still here" })).status).toBe(200);
    const next = await read(s); expect(next.revision).toBe(s.revision! + 2);
    expect(next.revealChoice).toMatchObject({ playerId: G, expiresAt: DEADLINE + 30_000, startedByTimeout: true });
    expect(next.publicCards!.every(c => !c.isRevealed)).toBe(true);
    expect(next.messages).toEqual([{ playerName: "Host", content: "still here", timestamp: DEADLINE }]);
    expect(await admin.pTTL(key(s))).toBeGreaterThan(3_500_000);
  });
});
