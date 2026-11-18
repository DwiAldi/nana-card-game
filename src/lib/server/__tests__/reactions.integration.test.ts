import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createClient, type RedisClientType } from "redis";
import type { ServerState } from "@/types";
import { closeRedis } from "@/lib/redis";
import { recoveryOf } from "@/lib/room-recovery";
import { RedisGameRepository, type GameTransition } from "../game-repository";
import { applyGameAction, type GameAction } from "../game-engine";
import { applyReaction, clearExpiredReactions, ReactionCooldownError } from "../reactions";
import { createRoomReconciler } from "../room-reconciliation";
import { toPublicState } from "../public-state";

// Explicit opt-in only; never read the application's REDIS_URL as a fallback.
const URL = process.env.TEST_REDIS_URL?.trim();
const PREFIX = `nana-reactions-itest:${randomUUID()}:`;
const T0 = 1_700_000_000_000, NOW = T0 + 70_000;
const H = "a".repeat(32), G = "b".repeat(32), C = "c".repeat(32);
const ID = "123456789abcdef012345678", ID2 = "abcdef012345678901234567";
const key = (id: string) => `${PREFIX}game:${id}`;
const card = (id: number, number: number, isRevealed = false) => ({ id: id.toString(16).padStart(24, "0"), number, isRevealed });
let admin: RedisClientType, repo: RedisGameRepository;
const context = (s: ServerState, owner: string) => ({ roundNumber: s.roundNumber ?? 1, controlRevision: recoveryOf(s.players.find(p => p.id === owner)!).controlRevision });
const read = async (s: ServerState) => (await repo.readGame(s.gameId))!;
// Request clock, displayed tokens and event id are captured before WATCH, like API.
const reaction = (s: ServerState, owner = G, now = NOW, id = ID): GameTransition => {
  const expected = context(s, owner);
  return current => applyReaction(current, "nice", owner, expected, now, () => id);
};
const action = (s: ServerState, owner: string, intent: GameAction, now = NOW) => createRoomReconciler(owner, now, { kind: "action", action: intent, context: { kind: "human", ...context(s, owner) }, timerRevision: s.timerRevision ?? 0 });
const manage = (s: ServerState, type: "substitute-bot" | "remove-seat"): GameAction => ({ type, targetPlayerId: G, targetControlRevision: context(s, G).controlRevision });
async function seed(stage: ServerState["gameStage"] = "stage:in-game") {
  let s = await repo.createGame({ hostPlayerId: H, hostName: "Host" });
  for (const [id, name] of [[G, "Guest"], [C, "Third"]]) s = applyGameAction(s, { type: "join", name }, id, T0);
  s.gameStage = stage; s.gameSubStage = "sub:playing"; s.recoveryInitializedAt = T0;
  s.players.forEach((p, i) => { p.lastSeenAt = i === 1 ? T0 : NOW; p.isPlaying = i === 1; p.wins = 0; p.hand = [card(10 + i, 9)]; });
  s.publicCards = [card(1, 5), card(2, 5), card(3, 5), card(4, 9)];
  await store(s); return s;
}
async function store(s: ServerState) { await admin.set(key(s.gameId), JSON.stringify(s), { expiration: { type: "PX", value: 20_000 } }); }

function paused(s: ServerState, transition: GameTransition) {
  let release!: () => void, reached!: () => void, attempts = 0;
  let firstRead: ServerState | undefined;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const ready = new Promise<void>(resolve => { reached = resolve; });
  const result = repo.updateGame(s.gameId, async current => {
    attempts++;
    if (attempts === 1) firstRead = structuredClone(current);
    const candidate = await transition(current); // compute before waiting
    if (attempts === 1) { reached(); await gate; }
    return candidate;
  });
  // Observe rejection immediately, including transition rejection before barrier.
  const outcome = result.then(value => ({ value, error: undefined }), (error: unknown) => ({ value: undefined, error }));
  return { release, outcome, attempts: () => attempts, firstRead: () => firstRead,
    ready: Promise.race([ready, outcome.then(result => { if (result.error) throw result.error; })]) };
}
async function contend(s: ServerState, transitions: GameTransition[]) {
  const requests = transitions.map(transition => paused(s, transition));
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([Promise.all(requests.map(r => r.ready)), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("WATCH read barrier timed out")), 2000); })]);
    for (const r of requests) { expect(r.firstRead()).toEqual(s); expect(r.attempts()).toBe(1); }
    const results = [];
    for (const r of requests) { r.release(); results.push(await r.outcome); }
    expect(requests.map(r => r.attempts())).toEqual(transitions.map((_, i) => i === 0 ? 1 : 2));
    return results;
  } finally {
    clearTimeout(timer); requests.forEach(r => r.release());
    await Promise.all(requests.map(r => r.outcome));
  }
}
beforeAll(async () => {
  if (!URL) return;
  vi.stubEnv("REDIS_URL", URL);
  admin = createClient({ url: URL, socket: { connectTimeout: 5000, reconnectStrategy: () => false } });
  admin.on("error", () => {}); await admin.connect();
  repo = new RedisGameRepository({ keyPrefix: PREFIX, now: () => NOW });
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

(URL ? describe : describe.skip)("real Redis reaction delivery", () => {
  it("same-seat conflict commits one slot and rechecks cooldown on retry", async () => {
    const s = await seed();
    const results = await contend(s, [reaction(s), reaction(s, G, NOW, ID2)]);
    expect(results[0].error).toBeUndefined(); expect(results[1].error).toBeInstanceOf(ReactionCooldownError);
    const next = await read(s); expect(next.players[1].reaction!.id).toBe(ID); expect(next.revision).toBe(s.revision! + 1);
    expect(next.messages).toEqual(s.messages); expect(next.timestamp).toBe(s.timestamp);
  });
  it("different-seat conflict retains both request-fixed event slots", async () => {
    const s = await seed(); const results = await contend(s, [reaction(s), reaction(s, C, NOW, ID2)]);
    expect(results.every(r => !r.error)).toBe(true);
    const next = await read(s); expect(next.players[1].reaction!.id).toBe(ID); expect(next.players[2].reaction!.id).toBe(ID2);
    expect(next.revision).toBe(s.revision! + 2);
  });
  it.each([true, false])("exact-expiry cleanup/fresh send conflict (cleanup first %s) cannot erase new slot", async cleanupFirst => {
    const s = await seed(); s.players[1].reaction = { id: ID, kind: "love", expiresAt: NOW }; await store(s);
    const cleanup: GameTransition = current => clearExpiredReactions(current, NOW);
    const send = reaction(s, G, NOW, ID2);
    const results = await contend(s, cleanupFirst ? [cleanup, send] : [send, cleanup]);
    expect(results.every(r => !r.error)).toBe(true);
    const next = await read(s); expect(next.players[1].reaction!.id).toBe(ID2);
    expect(next.revision).toBe(s.revision! + (cleanupFirst ? 2 : 1));
  });
  it.each([true, false])("send versus substitution (send first %s) rechecks latest presence/controller", async sendFirst => {
    const s = await seed();
    const send = reaction(s), substitute = action(s, H, manage(s, "substitute-bot"));
    const results = await contend(s, sendFirst ? [send, substitute] : [substitute, send]);
    expect(results[0].error).toBeUndefined(); expect(results[1].error).toBeInstanceOf(Error);
    const next = await read(s);
    expect(next.players[1].recovery!.controller).toBe(sendFirst ? "human" : "bot");
    expect(Boolean(next.players[1].reaction)).toBe(sendFirst);
  });
  it.each([true, false])("send versus exclusion (send first %s) cannot restore excluded slot", async sendFirst => {
    const s = await seed("stage:game-over");
    const send = reaction(s), remove = action(s, H, manage(s, "remove-seat"));
    const results = await contend(s, sendFirst ? [send, remove] : [remove, send]);
    expect(results[0].error).toBeUndefined(); expect(results[1].error).toBeInstanceOf(Error);
    const next = await read(s); expect(next.players[1].recovery!.excluded).toBe(!sendFirst);
    expect(Boolean(next.players[1].reaction)).toBe(sendFirst);
  });
  it.each([true, false])("send versus rematch (send first %s) never restores last round slot", async sendFirst => {
    const s = await seed("stage:game-over");
    s.players.forEach(p => { p.rematchReady = true; p.lastSeenAt = NOW; });
    s.players[0].collection = [card(30, 7, true), card(31, 7, true), card(32, 7, true)];
    s.players[0].isWinner = true; s.players[0].wins = 1;
    s.roundResult = { roundNumber: 1, winnerId: H, reason: "sevens" }; await store(s);
    const send = reaction(s), rematch = action(s, H, { type: "rematch-start", timerRevision: 0, roundNumber: 1 });
    const results = await contend(s, sendFirst ? [send, rematch] : [rematch, send]);
    expect(results[0].error).toBeUndefined();
    if (sendFirst) expect(results[1].error).toBeUndefined(); else expect(results[1].error).toBeInstanceOf(Error);
    const next = await read(s); expect(next.roundNumber).toBe(2); expect(next.players.every(p => !p.reaction)).toBe(true);
    expect(next.players[0].wins).toBe(1);
  });
  it("delayed send crossing substitution and handback cannot restore old human incarnation", async () => {
    const s = await seed(), pending = paused(s, reaction(s));
    try {
      await pending.ready; expect(pending.firstRead()).toEqual(s);
      const bot = await repo.updateGame(s.gameId, action(s, H, manage(s, "substitute-bot")));
      const human = await repo.updateGame(s.gameId, action(bot, G, { type: "request-control" }));
      expect(human.players[1].recovery!.controller).toBe("human");
    } finally { pending.release(); await pending.outcome; }
    expect((await pending.outcome).error).toBeInstanceOf(Error); expect(pending.attempts()).toBe(2);
    const next = await read(s); expect(next.players[1]).not.toHaveProperty("reaction");
    await repo.updateGame(s.gameId, reaction(next));
    expect((await read(s)).players[1].reaction!.id).toBe(ID);
  });
  it("post-handback send preserves human controller; pre-handback bot owner cannot send", async () => {
    const s = await seed(); const bot = await repo.updateGame(s.gameId, action(s, H, manage(s, "substitute-bot")));
    await expect(repo.updateGame(s.gameId, reaction(bot))).rejects.toThrow(/human/);
    const human = await repo.updateGame(s.gameId, action(bot, G, { type: "request-control" }));
    const sent = await repo.updateGame(s.gameId, reaction(human));
    expect(sent.players[1].recovery).toEqual(human.players[1].recovery);
  });
  it.each([true, false])("other human send versus handback (send first %s) preserves both changes", async sendFirst => {
    const s = await seed(); s.players[1].recovery!.controller = "bot";
    s.players[1].reaction = { id: ID, kind: "wow", expiresAt: NOW + 3000 }; await store(s);
    const send = reaction(s, C, NOW, ID2), handback = action(s, G, { type: "request-control" });
    const results = await contend(s, sendFirst ? [send, handback] : [handback, send]);
    expect(results.every(r => !r.error)).toBe(true);
    const next = await read(s);
    expect(next.players[1].recovery!.controller).toBe("human"); expect(next.players[1]).not.toHaveProperty("reaction");
    expect(next.players[2].reaction!.id).toBe(ID2); expect(next.revision).toBe(s.revision! + 2);
    expect(next.timestamp).toBe(s.timestamp); expect(next.publicCards).toEqual(s.publicCards);
  });
  it("reaction, cleanup and presence keep positive declining PTTL, commit one revision; no-op commits none", async () => {
    const s = await seed(); let ttl = await admin.pTTL(key(s.gameId));
    const sent = await repo.updateGame(s.gameId, reaction(s));
    expect(sent.revision).toBe(s.revision! + 1);
    let after = await admin.pTTL(key(s.gameId)); expect(after).toBeGreaterThan(0); expect(after).toBeLessThanOrEqual(ttl); ttl = after;
    const cleaned = await repo.updateGame(s.gameId, current => clearExpiredReactions(current, NOW + 3000));
    expect(cleaned.revision).toBe(sent.revision! + 1);
    after = await admin.pTTL(key(s.gameId)); expect(after).toBeGreaterThan(0); expect(after).toBeLessThanOrEqual(ttl); ttl = after;
    const noop = await repo.updateGame(s.gameId, current => clearExpiredReactions(current, NOW + 3000));
    expect(noop.revision).toBe(cleaned.revision);
    const present = await repo.updateGame(s.gameId, createRoomReconciler(G, NOW + 5000, { kind: "poll" }));
    expect(present.revision).toBe(cleaned.revision! + 1);
    after = await admin.pTTL(key(s.gameId)); expect(after).toBeGreaterThan(0); expect(after).toBeLessThanOrEqual(ttl);
  });
  it.each(["chat", "reveal"])("real %s still refreshes EX", async kind => {
    const s = await seed(); await repo.updateGame(s.gameId, action(s, G, kind === "chat" ? { type: "chat", message: "Real activity" } : { type: "reveal-public", cardId: s.publicCards![0].id }));
    expect(await admin.pTTL(key(s.gameId))).toBeGreaterThan(3_500_000);
  });
  it("send leaves overdue challenge, expired host, due bot, votes, cards, wins and gameplay clock intact; projection private", async () => {
    const s = await seed(); s.players[0].lastSeenAt = T0;
    s.players[2].recovery!.controller = "bot"; s.players[2].isPlaying = true;
    s.players[1].isPlaying = false; s.players[1].rematchReady = true; s.players[1].wins = 5;
    s.botDueAt = T0; s.gameSubStage = "sub:settling"; s.publicCards![0].isRevealed = true; await store(s);
    const next = await repo.updateGame(s.gameId, reaction(s));
    const expected = structuredClone(s); expected.players[1].lastSeenAt = NOW;
    expected.players[1].reaction = { id: ID, kind: "nice", expiresAt: NOW + 3000 }; expected.revision = s.revision! + 1;
    expect(next).toEqual(expected);
    const view = toPublicState(next, H, NOW);
    expect(view.revision).toBe(next.revision); expect(view.players[1].reaction).toEqual(expected.players[1].reaction);
    expect(view.players[1].hand).toEqual([{ id: s.players[1].hand[0].id, isRevealed: false }]);
    expect(view).not.toHaveProperty("cardDeck"); expect(view).not.toHaveProperty("history");
    expect(toPublicState(next, H, NOW + 3000).players[1]).not.toHaveProperty("reaction");
  });
});
