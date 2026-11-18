import { describe, expect, it, vi } from "vitest";
import type { ServerState } from "@/types";
import { createGameState } from "@/lib/server/game-engine";
import type { GameRepository, GameTransition } from "@/lib/server/game-repository";
import { unwrapRoomWrite } from "@/lib/server/game-repository";
import type { RateLimiter, RateLimitRequest, RateLimitResult } from "@/lib/server/rate-limit";
import {
  InMemorySessionStore,
  issueSession,
  type SessionRecord,
  type ServerConfig,
  type SessionStore,
} from "@/lib/server/session";
import { createGameApi } from "@/lib/server/game-api";
import { reconcileRoom } from "@/lib/server/room-reconciliation";
import { recoveryOf } from "@/lib/room-recovery";
import * as roomReconciliation from "@/lib/server/room-reconciliation";
import * as roomCommand from "@/lib/server/room-command";
import * as engine from "@/lib/server/game-engine";

const ORIGIN = "https://cards.example.com";
const ROOM = "roomabc123";
const P1 = "a1".repeat(16);
const P2 = "b2".repeat(16);
const SEAT = { roundNumber: 1, controlRevision: 0 };
const CONTROL = { ...SEAT, timerRevision: 0 };
const config: ServerConfig = {
  nodeEnv: "development",
  appOrigin: ORIGIN,
  sessionTtlSeconds: 3600,
};

class MemoryRepository implements GameRepository {
  state: ServerState | null = null;
  failure: Error | null = null;

  async createGame({ hostPlayerId, hostName }: { hostPlayerId: string; hostName: string }) {
    if (this.failure) throw this.failure;
    this.state = createGameState(ROOM, hostPlayerId, hostName, 1000);
    return structuredClone(this.state);
  }

  async readGame() {
    if (this.failure) throw this.failure;
    return this.state ? structuredClone(this.state) : null;
  }

  async updateGame(_roomId: string, transition: GameTransition) {
    if (this.failure) throw this.failure;
    if (!this.state) throw new Error("missing");
    this.state = unwrapRoomWrite(await transition(structuredClone(this.state)));
    return structuredClone(this.state);
  }

  async pollGame(_roomId: string, playerId: string, now: number | (() => number) = 2000) {
    if (this.failure) throw this.failure;
    if (!this.state) return null;
    this.state = reconcileRoom(this.state, playerId, now, { kind: "poll" });
    return structuredClone(this.state);
  }
}

class TestLimiter implements RateLimiter {
  requests: RateLimitRequest[] = [];
  result: RateLimitResult = {
    allowed: true,
    limit: 120,
    remaining: 119,
    retryAfterSeconds: 0,
    resetSeconds: 60,
  };
  async check(request: RateLimitRequest) {
    this.requests.push(request);
    return this.result;
  }
}

class TrackingSessionStore extends InMemorySessionStore {
  puts = 0;
  deletes = 0;

  override async put(digest: string, record: SessionRecord, ttlSeconds: number) {
    this.puts += 1;
    await super.put(digest, record, ttlSeconds);
  }

  override async delete(digest: string) {
    this.deletes += 1;
    await super.delete(digest);
  }
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}/api/action`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

async function fixture(overrides: {
  config?: ServerConfig;
  repository?: MemoryRepository;
  sessions?: SessionStore;
  now?: () => number;
} = {}) {
  const repository = overrides.repository ?? new MemoryRepository();
  const sessions = overrides.sessions ?? new InMemorySessionStore();
  const limiter = new TestLimiter();
  const api = createGameApi({
    config: overrides.config ?? config,
    repository,
    sessions,
    limiter,
    now: overrides.now ?? (() => 2000),
    trustedProxyHops: 0,
  });
  return { api, repository, sessions, limiter };
}

async function authenticated(store: SessionStore, playerId: string) {
  const issued = await issueSession(store, config, () => 1000);
  const digest = (await import("@/lib/server/session")).hashSessionToken(issued.token);
  await store.put(digest, { playerId, createdAt: 1000, expiresAt: 3_601_000 }, 3600);
  return `nana_session=${issued.token}`;
}

describe("secure game API", () => {
  describe("timer controls", () => {
    it.each(["ready", "start", "rematch-ready", "rematch-start"] as const)("direct engine %s cannot bypass explicit configuration consent", type => {
      const state = engine.applyGameAction(createGameState(ROOM, P1, "Host", 1000), { type: "join", name: "Guest" }, P2, 1000);
      for (const timerRevision of [undefined, 1]) {
        expect(() => engine.applyGameAction(state, { type, isReady: true, roundNumber: 1, timerRevision } as engine.GameAction, P2, 2000)).toThrow(/timer/i);
      }
    });
    const payload = { action: "set-reveal-timer", roomId: ROOM, seconds: 30, ...CONTROL, timerRevision: 0 };
    it("configures without reconciling gameplay and clears only confirmed human consent", async () => {
      const { api, repository, sessions } = await fixture();
      repository.state = engine.applyGameAction(createGameState(ROOM, P1, "Host", 1000), { type: "join", name: "Guest" }, P2, 1000);
      repository.state.players[1].isReady = true;
      const headers = { cookie: await authenticated(sessions, P1) };
      expect((await api.action(post(payload, headers))).status).toBe(200);
      expect(repository.state).toMatchObject({ revealTimerSeconds: 30, timerRevision: 1, players: [{ id: P1 }, { id: P2, isReady: false }] });
      repository.state!.players[1].isReady = true;
      const before = structuredClone(repository.state);
      expect((await api.action(post({ ...payload, timerRevision: 1 }, headers))).status).toBe(200);
      expect(repository.state).toEqual(before);
      expect((await api.action(post(payload, headers))).status).toBe(409);
      expect(repository.state).toEqual(before);
    });
    it.each(["guest", "former-host", "bot", "disconnected", "excluded", "active"])("rejects %s configuration without altering state", async reason => {
      const { api, repository, sessions } = await fixture({ now: () => 100_000 });
      repository.state = engine.applyGameAction(createGameState(ROOM, P1, "Host", 1000), { type: "join", name: "Guest" }, P2, 1000);
      repository.state.players.forEach(p => { p.lastSeenAt = 100_000; });
      if (reason === "former-host") { repository.state.players[0].isHost = false; repository.state.players[1].isHost = true; }
      if (reason === "bot") repository.state.players[0].recovery!.controller = "bot";
      if (reason === "excluded") repository.state.players[0].recovery!.excluded = true;
      if (reason === "disconnected") repository.state.players[0].lastSeenAt = 1000;
      if (reason === "active") { repository.state.gameStage = "stage:in-game"; repository.state.gameSubStage = "sub:playing"; repository.state.players[0].isPlaying = true; }
      const before = structuredClone(repository.state);
      const response = await api.action(post({ ...payload, controlRevision: reason === "guest" ? recoveryOf(repository.state.players[1]).controlRevision : 0 }, { cookie: await authenticated(sessions, reason === "guest" ? P2 : P1) }));
      expect(response.status).toBe(reason === "active" ? 409 : 403);
      expect(repository.state).toEqual(before);
    });
    it("rejects missing or stale consent even when Off", async () => {
      const { api, repository, sessions } = await fixture();
      repository.state = engine.applyGameAction(createGameState(ROOM, P1, "Host", 1000), { type: "join", name: "Guest" }, P2, 1000);
      const body = { action: "ready", roomId: ROOM, isReady: true, roundNumber: 1, controlRevision: recoveryOf(repository.state.players[1]).controlRevision };
      const headers = { cookie: await authenticated(sessions, P2) };
      expect((await api.action(post(body, headers))).status).toBe(400);
      expect((await api.action(post({ ...body, timerRevision: 1 }, headers))).status).toBe(409);
      expect(repository.state.players[1].isReady).toBe(false);
    });
    it("results configuration preserves the result, scores, cards and social slots while clearing human rematch consent", async () => {
      const { api, repository, sessions } = await fixture();
      repository.state = engine.applyGameAction(createGameState(ROOM, P1, "Host", 1000), { type: "join", name: "Guest" }, P2, 1000);
      repository.state.gameStage = "stage:game-over";
      repository.state.players.forEach(p => { p.isReady = true; p.rematchReady = true; });
      repository.state.players[0].wins = 2;
      repository.state.players[0].reaction = { id: "a".repeat(24), kind: "love", expiresAt: 4000 };
      repository.state.players[0].collection = [1, 2, 3].map(i => ({ id: i.toString(16).padStart(24, "0"), number: 7, isRevealed: true }));
      repository.state.roundResult = { roundNumber: 1, winnerId: P1, reason: "sevens" };
      const before = structuredClone(repository.state);
      const response = await api.action(post(payload, { cookie: await authenticated(sessions, P1) }));
      expect(response.status).toBe(200);
      expect(repository.state).toEqual({ ...before, revealTimerSeconds: 30, timerRevision: 1, players: before.players.map(p => ({ ...p, isReady: false, rematchReady: false })) });
    });
    it.each([undefined, "c".repeat(24)])("requires the exact displayed choice for a timely timed reveal (%s)", async choiceId => {
      const { api, repository, sessions } = await fixture();
      repository.state = createGameState(ROOM, P1, "Host", 1000);
      repository.state.gameStage = "stage:in-game"; repository.state.gameSubStage = "sub:playing";
      repository.state.players[0].isPlaying = true; repository.state.revealTimerSeconds = 30;
      repository.state.revealChoice = { id: "a".repeat(24), playerId: P1, ...SEAT, expiresAt: 31_000, startedByTimeout: false };
      repository.state.publicCards = [{ id: "b".repeat(24), number: 5, isRevealed: false }];
      const before = structuredClone(repository.state);
      const response = await api.action(post({ action: "reveal-public", roomId: ROOM, cardId: "b".repeat(24), ...CONTROL, choiceId }, { cookie: await authenticated(sessions, P1) }));
      expect(response.status).toBe(409); expect(repository.state).toEqual(before);
    });
    it.each([false, true])("commits timeout before late HTTP rejection (storage failure %s)", async fails => {
      const { api, repository, sessions } = await fixture({ now: () => 31_000 });
      repository.state = engine.applyGameAction(createGameState(ROOM, P1, "Host", 1000), { type: "join", name: "Guest" }, P2, 1000);
      repository.state.gameStage = "stage:in-game"; repository.state.gameSubStage = "sub:playing";
      repository.state.players[0].isPlaying = true;
      repository.state.players.forEach(p => { p.lastSeenAt = 31_000; });
      repository.state.revealTimerSeconds = 30;
      repository.state.revealChoice = { id: "a".repeat(24), playerId: P1, roundNumber: 1, controlRevision: 0, expiresAt: 31_000, startedByTimeout: false };
      repository.state.publicCards = [{ id: "b".repeat(24), number: 5, isRevealed: false }];
      if (fails) vi.spyOn(repository, "updateGame").mockImplementation(async (_id, transition) => { await transition(structuredClone(repository.state!)); throw new Error("storage failed"); });
      const response = await api.action(post({ action: "reveal-public", roomId: ROOM, cardId: "b".repeat(24), ...CONTROL, timerRevision: 0, choiceId: "a".repeat(24) }, { cookie: await authenticated(sessions, P1) }));
      expect(response.status).toBe(fails ? 503 : 409);
      expect(repository.state.publicCards[0].isRevealed).toBe(false);
      expect(repository.state.players.find(p => p.isPlaying)!.id).toBe(fails ? P1 : P2);
      if (!fails) expect(repository.state.revealChoice).toMatchObject({ playerId: P2, expiresAt: 61_000, startedByTimeout: true });
    });
    it("checks displayed configuration even for an Off reveal without a choice", async () => {
      const { api, repository, sessions } = await fixture();
      repository.state = createGameState(ROOM, P1, "Host", 1000);
      repository.state.gameStage = "stage:in-game"; repository.state.gameSubStage = "sub:playing";
      repository.state.players[0].isPlaying = true;
      repository.state.publicCards = [{ id: "b".repeat(24), number: 5, isRevealed: false }];
      const headers = { cookie: await authenticated(sessions, P1) };
      const body = { action: "reveal-public", roomId: ROOM, cardId: "b".repeat(24), ...CONTROL };
      expect((await api.action(post({ ...body, timerRevision: 1 }, headers))).status).toBe(409);
      expect(repository.state.publicCards[0].isRevealed).toBe(false);
      expect((await api.action(post(body, headers))).status).toBe(200);
    });
    it("passes a fresh clock provider into the actual watched API retry", async () => {
      let time = 30_999;
      class RetryingRepository extends MemoryRepository {
        attempts = 0;
        override async updateGame(_id: string, transition: GameTransition) {
          const first = unwrapRoomWrite(await transition(structuredClone(this.state!))); this.attempts++;
          expect(first.publicCards![0].isRevealed).toBe(true);
          time = 31_000;
          this.state = unwrapRoomWrite(await transition(structuredClone(this.state!))); this.attempts++;
          return structuredClone(this.state);
        }
      }
      const repository = new RetryingRepository();
      const { api, sessions } = await fixture({ repository, now: () => time });
      repository.state = engine.applyGameAction(createGameState(ROOM, P1, "Host", 1000), { type: "join", name: "Guest" }, P2, 1000);
      repository.state.gameStage = "stage:in-game"; repository.state.gameSubStage = "sub:playing";
      repository.state.players[0].isPlaying = true; repository.state.revealTimerSeconds = 30;
      repository.state.revealChoice = { id: "a".repeat(24), playerId: P1, ...SEAT, expiresAt: 31_000, startedByTimeout: false };
      repository.state.publicCards = [{ id: "b".repeat(24), number: 5, isRevealed: false }];
      const response = await api.action(post({ action: "reveal-public", roomId: ROOM, cardId: "b".repeat(24), ...CONTROL, choiceId: "a".repeat(24) }, { cookie: await authenticated(sessions, P1) }));
      expect(response.status).toBe(409); expect(repository.attempts).toBe(2);
      expect(repository.state.publicCards[0].isRevealed).toBe(false);
      expect(repository.state.revealChoice).toMatchObject({ playerId: P2, expiresAt: 61_000 });
    });
  });
  describe("dedicated reaction transport", () => {
    const payload = { action: "react", roomId: ROOM, kind: "nice", ...SEAT };
    it("requires the usual origin, session and rate gates before storage", async () => {
      const { api, repository, sessions, limiter } = await fixture();
      const update = vi.spyOn(repository, "updateGame");
      expect((await api.action(post(payload, { origin: "https://attacker.example" }))).status).toBe(403);
      expect((await api.action(post(payload))).status).toBe(401);
      limiter.result = { ...limiter.result, allowed: false, retryAfterSeconds: 6 };
      const response = await api.action(post(payload, { cookie: await authenticated(sessions, P1) }));
      expect(response.status).toBe(429); expect(response.headers.get("retry-after")).toBe("6");
      expect(limiter.requests).toEqual([{ kind: "action", subject: P1, clientIp: undefined }]);
      expect(update).not.toHaveBeenCalled();
    });
    it.each(["nice", "laugh", "wow", "think", "oops", "love"])("accepts fixed palette kind %s and only initializes legacy presence", async kind => {
      const { api, repository, sessions } = await fixture();
      repository.state = createGameState(ROOM, P1, "Host", 1000);
      delete repository.state.recoveryInitializedAt; delete repository.state.players[0].recovery;
      const before = structuredClone(repository.state);
      const response = await api.action(post({ ...payload, kind }, { cookie: await authenticated(sessions, P1) }));
      expect(response.status).toBe(200);
      expect(repository.state).toEqual({ ...before, recoveryInitializedAt: 2000, players: [{ ...before.players[0], lastSeenAt: before.players[0].lastSeenAt, recovery: recoveryOf(before.players[0]), reaction: expect.objectContaining({ kind, expiresAt: 5000 }) }] });
    });
    it.each(["stage:lobby", "stage:in-game", "stage:game-over"] as const)("never constructs reconciliation or invokes gameplay in %s", async stage => {
      const { api, repository, sessions } = await fixture({ now: () => 100_000 });
      repository.state = createGameState(ROOM, P1, "Host", 1000);
      repository.state = engine.applyGameAction(repository.state, { type: "join", name: "Guest" }, P2, 1000);
      repository.state.gameStage = stage;
      repository.state.gameSubStage = "sub:settling";
      repository.state.botDueAt = 1;
      repository.state.players[0].lastSeenAt = 0;
      repository.state.players[0].wins = 4;
      repository.state.players[0].rematchReady = true;
      repository.state.players[0].isPlaying = true;
      const before = structuredClone(repository.state);
      const factory = vi.spyOn(roomReconciliation, "createRoomReconciler");
      const apply = vi.spyOn(engine, "applyGameAction");
      try {
        const response = await api.action(post({ ...payload, controlRevision: recoveryOf(repository.state.players[1]).controlRevision }, { cookie: await authenticated(sessions, P2) }));
        expect(response.status).toBe(200);
        expect(factory).not.toHaveBeenCalled(); expect(apply).not.toHaveBeenCalled();
        const next = repository.state!;
        expect(next.players[1].reaction).toMatchObject({ kind: "nice", expiresAt: 103_000 });
        expect(next.players[1].reaction!.id).toMatch(/^[a-f0-9]{24}$/);
        const stripped = structuredClone(next); delete stripped.players[1].reaction;
        stripped.players[1].lastSeenAt = before.players[1].lastSeenAt;
        expect(stripped).toEqual(before);
        expect(response.headers.get("cache-control")).toBe("no-store");
      } finally { factory.mockRestore(); apply.mockRestore(); }
    });
    it.each(["playerId", "actorId", "bot", "caption", "expiresAt", "eventId", "emoji", "targetPlayerId", "unknown"])("rejects extra %s", async field => {
      const { api, repository } = await fixture();
      expect((await api.action(post({ ...payload, [field]: "forged" }))).status).toBe(400);
      expect(repository.state).toBeNull();
    });
    it.each(["constructor", "__proto__", "toString", "🤔", "bot", null, {}, []])("rejects invalid kind %#", async kind => {
      const { api } = await fixture(); expect((await api.action(post({ ...payload, kind }))).status).toBe(400);
    });
    it.each([{ roundNumber: undefined }, { controlRevision: undefined }, { roundNumber: 0 }, { roundNumber: 1.5 }, { controlRevision: -1 }, { controlRevision: Number.MAX_SAFE_INTEGER + 1 }])("rejects missing/unsafe context %#", async context => {
      const { api } = await fixture(); expect((await api.action(post({ ...payload, ...context }))).status).toBe(400);
    });
    it.each(["foreign", "excluded", "bot", "round", "control"])("rechecks %s authority", async failure => {
      const { api, repository, sessions } = await fixture();
      repository.state = createGameState(ROOM, P1, "Host", 1000);
      if (failure === "excluded") repository.state.players[0].recovery!.excluded = true;
      if (failure === "bot") { repository.state.players[0].recovery!.controller = "bot"; delete repository.state.players[0].isHost; }
      const before = structuredClone(repository.state);
      const body = { ...payload, ...(failure === "round" ? { roundNumber: 2 } : {}), ...(failure === "control" ? { controlRevision: 1 } : {}) };
      const response = await api.action(post(body, { cookie: await authenticated(sessions, failure === "foreign" ? P2 : P1) }));
      expect(response.status).toBe(failure === "round" || failure === "control" ? 409 : 403);
      if (["foreign", "excluded"].includes(failure)) expect(await response.json()).toHaveProperty("code", "ROOM_SEAT_UNAVAILABLE");
      expect(repository.state).toEqual(before);
    });
    it("returns safe cooldown headers and generic unknown failures", async () => {
      const { api, repository, sessions } = await fixture();
      repository.state = createGameState(ROOM, P1, "Host", 1000);
      const headers = { cookie: await authenticated(sessions, P1) };
      expect((await api.action(post(payload, headers))).status).toBe(200);
      const response = await api.action(post(payload, headers));
      expect(response.status).toBe(429); expect(await response.json()).toMatchObject({ retryAfterSeconds: 3 });
      expect(response.headers.get("retry-after")).toBe("3"); expect(response.headers.get("cache-control")).toBe("no-store");
      repository.failure = new Error("secret redis://credential");
      const failed = await api.action(post(payload, headers));
      expect(failed.status).toBe(503); expect(JSON.stringify(await failed.json())).not.toMatch(/secret|credential|redis:/);
    });
    it("pins request clock and event identity once outside retry while rechecking latest tokens/cooldown", async () => {
      const clock = vi.fn(() => 2000);
      class RetryingRepository extends MemoryRepository {
        override async updateGame(_id: string, transition: GameTransition) {
          const a = unwrapRoomWrite(await transition(structuredClone(this.state!)));
          const b = unwrapRoomWrite(await transition(structuredClone(this.state!)));
          expect(a.players[0].reaction).toEqual(b.players[0].reaction);
          expect(clock).toHaveBeenCalledTimes(1);
          const latest = structuredClone(a);
          this.state = unwrapRoomWrite(await transition(latest));
          return this.state;
        }
      }
      const repository = new RetryingRepository();
      const { api, sessions } = await fixture({ repository, now: clock });
      repository.state = createGameState(ROOM, P1, "Host", 1000);
      expect((await api.action(post(payload, { cookie: await authenticated(sessions, P1) }))).status).toBe(429);
    });
    it.each(["round", "control"])("rejects changed %s on a later WATCH attempt", async change => {
      class RetryingRepository extends MemoryRepository {
        override async updateGame(_id: string, transition: GameTransition) {
          await transition(structuredClone(this.state!));
          const latest = structuredClone(this.state!);
          if (change === "round") latest.roundNumber = 2;
          else latest.players[0].recovery!.controlRevision++;
          return unwrapRoomWrite(await transition(latest));
        }
      }
      const repository = new RetryingRepository();
      const { api, sessions } = await fixture({ repository });
      repository.state = createGameState(ROOM, P1, "Host", 1000);
      const before = structuredClone(repository.state);
      expect((await api.action(post(payload, { cookie: await authenticated(sessions, P1) }))).status).toBe(409);
      expect(repository.state).toEqual(before);
    });
  });
  it("constructs the chat factory before WATCH and pins its first-attempt context across retries", async () => {
    const factory = vi.spyOn(roomCommand, "createRoomCommand");
    class RetryingChatRepository extends MemoryRepository {
      override async readGame(): Promise<ServerState | null> {
        throw new Error("Chat context must not use a pre-transaction read");
      }
      override async updateGame(_roomId: string, transition: GameTransition) {
        expect(factory).toHaveBeenCalledTimes(1);
        const current = structuredClone(this.state!);
        const candidate = unwrapRoomWrite(await transition(current));
        expect(candidate.messages[0].content).toBe("hello");
        const fresh = structuredClone(this.state!);
        fresh.players[0].recovery = { ...recoveryOf(fresh.players[0]), controlRevision: 4 };
        this.state = unwrapRoomWrite(await transition(fresh));
        return structuredClone(this.state);
      }
    }
    try {
      const repository = new RetryingChatRepository();
      const { api, sessions } = await fixture({ repository });
      repository.state = createGameState(ROOM, P1, "Host", 1000);
      const headers = { cookie: await authenticated(sessions, P1) };
      const response = await api.action(post({ action: "chat", roomId: ROOM, message: "hello" }, headers));
      expect(response.status).toBe(409);
      expect(factory).toHaveBeenCalledTimes(1);
      expect(repository.state.messages).toEqual([]);
    } finally {
      factory.mockRestore();
    }
  });
  it("does not report terminal owner seat loss when a recovery target has already gone", async () => {
    const { api, repository, sessions } = await fixture();
    repository.state = createGameState(ROOM, P1, "Host", 1000);
    const headers = { cookie: await authenticated(sessions, P1) };
    const response = await api.action(post({ action: "remove-seat", roomId: ROOM, ...SEAT, targetPlayerId: P2, targetControlRevision: 0 }, headers));
    expect(response.status).toBe(409);
    expect(await response.json()).not.toHaveProperty("code");
  });
  it("rejects stale controller/round tokens and foreign host authority without mutation", async () => {
    const { api, repository, sessions } = await fixture();
    repository.state = createGameState(ROOM, P1, "Host", 1000);
    repository.state.players.push({ ...repository.state.players[0], id: P2, seat: 2, isHost: false });
    repository.state.players[0].recovery = { ...recoveryOf(repository.state.players[0]), controlRevision: 6 };
    const host = { cookie: await authenticated(sessions, P1) }, guest = { cookie: await authenticated(sessions, P2) };
    const before = structuredClone(repository.state);
    for (const expected of [CONTROL, { roundNumber: 2, controlRevision: 6, timerRevision: 0 }]) {
      expect((await api.action(post({ action: "start", roomId: ROOM, ...expected }, host))).status).toBe(409);
    }
    expect((await api.action(post({ action: "start", roomId: ROOM, ...CONTROL }, guest))).status).toBe(403);
    for (const extra of [{ kind: "bot" }, { controller: "human" }, { isHost: true }, { botDueAt: 0 }, { controlRevisionNext: 8 }, { actorId: P1 }]) {
      expect((await api.action(post({ action: "start", roomId: ROOM, ...CONTROL, ...extra }, guest))).status).toBe(400);
    }
    expect(repository.state).toEqual(before);
  });

  it("allows a bot-seat owner to chat, but excluded or missing owners get no member projection", async () => {
    const { api, repository, sessions } = await fixture();
    repository.state = createGameState(ROOM, P1, "Host", 1000);
    repository.state.players.push({ id: P2, name: "Guest", seat: 2, hand: [], collection: [],
      recovery: { controller: "bot", controlRevision: 3, returnRequested: false, excluded: false } });
    const headers = { cookie: await authenticated(sessions, P2) };
    expect((await api.action(post({ action: "chat", roomId: ROOM, message: "hello" }, headers))).status).toBe(200);
    for (const excluded of [true, false]) {
      if (excluded) repository.state!.players[1].recovery!.excluded = true;
      else repository.state!.players.pop();
      const before = structuredClone(repository.state);
      const responses = [await api.action(post({ action: "chat", roomId: ROOM, message: "hidden" }, headers)),
        await api.action(post({ action: "request-control", roomId: ROOM, roundNumber: 1, controlRevision: 3 }, headers)),
        await api.gameState(new Request(`${ORIGIN}/api/game-state?id=${ROOM}`, { headers }))];
      for (const response of responses) {
        expect(response.status).toBe(403);
        expect(response.headers.get("cache-control")).toBe("no-store");
        expect(await response.json()).toEqual({ error: "You are no longer seated in this room.", code: "ROOM_SEAT_UNAVAILABLE" });
      }
      expect(repository.state).toEqual(before);
    }
  });

  it("dispatches recovery intents with displayed target tokens through reconciliation", async () => {
    const { api, repository, sessions } = await fixture({ now: () => 61000 });
    repository.state = createGameState(ROOM, P1, "Host", 0);
    repository.state.recoveryInitializedAt = 0;
    repository.state.gameStage = "stage:game-over";
    repository.state.players.push({ id: P2, name: "Guest", seat: 2, hand: [], collection: [], lastSeenAt: 0 });
    const host = { cookie: await authenticated(sessions, P1) }, guest = { cookie: await authenticated(sessions, P2) };
    const substitute = { action: "substitute-bot", roomId: ROOM, ...SEAT, targetPlayerId: P2, targetControlRevision: 0 };
    expect((await api.action(post({ ...substitute, targetControlRevision: 1 }, host))).status).toBe(409);
    const response = await api.action(post(substitute, host));
    expect(response.status).toBe(200);
    const view = await response.json();
    const token = view.players[1].recovery.controlRevision;
    expect(view.players[1].recovery.controller).toBe("bot");
    expect((await api.action(post({ action: "request-control", roomId: ROOM, roundNumber: 1, controlRevision: token }, guest))).status).toBe(200);
    expect(repository.state!.players[1].recovery!.controller).toBe("human");
  });
  it("requires network context and returns a terminal seat code without a projection", async () => {
    const { api, repository, sessions } = await fixture();
    repository.state = createGameState(ROOM, P1, "Host", 1000);
    const headers = { cookie: await authenticated(sessions, P2) };
    expect((await api.action(post({ action: "start", roomId: ROOM }, headers))).status).toBe(400);
    const response = await api.action(post({ action: "start", roomId: ROOM, ...CONTROL }, headers));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "You are no longer seated in this room.", code: "ROOM_SEAT_UNAVAILABLE" });
  });
  it("authenticates round-scoped rematch votes and preserves scores only on host start", async () => {
    const { api, repository, sessions } = await fixture();
    const state = createGameState(ROOM, P1, "Host", 1000);
    state.gameStage = "stage:game-over";
    state.players[0].isWinner = true;
    state.players[0].collection = [1, 2, 3].map(n => ({ id: String(n).padStart(24, "0"), number: 7, isRevealed: true }));
    state.players.push({ id: P2, name: "Guest", seat: 2, hand: [], collection: [], lastSeenAt: 1000 });
    repository.state = state;
    const host = { cookie: await authenticated(sessions, P1) };
    const guest = { cookie: await authenticated(sessions, P2) };
    const vote = { action: "rematch-ready", roomId: ROOM, ...CONTROL, isReady: true };
    expect((await api.action(post(vote))).status).toBe(401);
    expect((await api.action(post({ action: "rematch-start", roomId: ROOM, ...CONTROL }, host))).status).toBe(409);
    expect((await api.action(post(vote, host))).status).toBe(200);
    expect((await api.action(post(vote, guest))).status).toBe(200);
    expect((await api.action(post({ action: "rematch-start", roomId: ROOM, ...CONTROL }, guest))).status).toBe(403);
    const response = await api.action(post({ action: "rematch-start", roomId: ROOM, ...CONTROL }, host));
    expect(response.status).toBe(200);
    const next = await response.json();
    expect(next.roundNumber).toBe(2);
    expect(next.roundResult).toBeUndefined();
    expect(next.players[0].wins).toBe(1);
    expect(next.players[1].hand.every((card: { number?: number }) => card.number === undefined)).toBe(true);
    expect(next).not.toHaveProperty("history");
  });
  it("authenticates readiness and returns confirmed lobby state without presence timestamps", async () => {
    const { api, repository, sessions } = await fixture();
    repository.state = createGameState(ROOM, P1, "Host", 1000);
    repository.state.players.push({ id: P2, name: "Guest", seat: 2, hand: [], collection: [],
      isReady: false, lastSeenAt: 1000 });
    const guestCookie = await authenticated(sessions, P2);
    const hostCookie = await authenticated(sessions, P1);
    expect((await api.action(post({ action: "ready", roomId: ROOM, isReady: true, ...CONTROL }))).status).toBe(401);
    expect((await api.action(post({ action: "ready", roomId: ROOM, isReady: true, ...CONTROL },
      { cookie: hostCookie }))).status).toBe(403);
    const response = await api.action(post({ action: "ready", roomId: ROOM, isReady: true, ...CONTROL },
      { cookie: guestCookie }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.players[1]).toMatchObject({ isReady: true, isConnected: true });
    expect(JSON.stringify(body)).not.toContain("lastSeenAt");
  });

  it("prevents starting until the guest readies, then deals only on host confirmation", async () => {
    const { api, repository, sessions } = await fixture();
    repository.state = createGameState(ROOM, P1, "Host", 1000);
    repository.state.players.push({ id: P2, name: "Guest", seat: 2, hand: [], collection: [],
      isReady: false, lastSeenAt: 1000 });
    const host = await authenticated(sessions, P1);
    const guest = await authenticated(sessions, P2);
    expect((await api.action(post({ action: "start", roomId: ROOM, ...CONTROL }, { cookie: host }))).status).toBe(409);
    expect(repository.state.cardDeck).toEqual([]);
    expect((await api.action(post({ action: "ready", roomId: ROOM, isReady: true, ...CONTROL }, { cookie: guest }))).status).toBe(200);
    const started = await api.action(post({ action: "start", roomId: ROOM, ...CONTROL }, { cookie: host }));
    expect(started.status).toBe(200);
    expect((await started.json()).gameStage).toBe("stage:in-game");
    expect((await api.action(post({ action: "ready", roomId: ROOM, isReady: false, ...CONTROL }, { cookie: guest }))).status).toBe(409);
  });
  it("rejects malformed JSON, wrong content type, unknown actions, and oversized bodies", async () => {
    const { api } = await fixture();
    const malformed = await api.action(post("{"));
    expect(malformed.status).toBe(400);
    expect(malformed.headers.get("cache-control")).toBe("no-store");

    const wrongType = await api.action(new Request(`${ORIGIN}/api/action`, {
      method: "POST", headers: { origin: ORIGIN, "content-type": "text/plain" }, body: "{}",
    }));
    expect(wrongType.status).toBe(400);
    expect((await api.action(post({ action: "dance" }))).status).toBe(400);
    expect((await api.action(post(`{"action":"host","name":"${"x".repeat(8200)}"}`))).status).toBe(400);
  });

  it("enforces the configured origin before touching storage", async () => {
    const { api, repository } = await fixture();
    const response = await api.action(post({ action: "host", name: "Host" }, { origin: "https://evil.example" }));
    expect(response.status).toBe(403);
    expect(repository.state).toBeNull();
  });

  it("rejects legacy acting identities and legacy poll identity spoofing", async () => {
    const { api } = await fixture();
    expect((await api.action(post({ action: "host", name: "Host", playerId: P1 }))).status).toBe(400);
    const poll = await api.gameState(new Request(`${ORIGIN}/api/game-state?id=${ROOM}&playerId=${P1}`));
    expect(poll.status).toBe(400);
  });

  it("returns 401 for missing and forged sessions", async () => {
    const { api } = await fixture();
    expect((await api.action(post({ action: "start", roomId: ROOM, ...CONTROL }))).status).toBe(401);
    expect((await api.action(post({ action: "start", roomId: ROOM, ...CONTROL }, { cookie: "nana_session=forged" }))).status).toBe(401);
  });

  it("maps non-members, missing rooms, conflicts, throttles, and storage failures safely", async () => {
    const { api, repository, sessions, limiter } = await fixture();
    repository.state = createGameState(ROOM, P1, "Host", 1000);
    const p2Cookie = await authenticated(sessions, P2);
    expect((await api.action(post({ action: "start", roomId: ROOM, ...CONTROL }, { cookie: p2Cookie }))).status).toBe(403);

    repository.state = null;
    expect((await api.gameState(new Request(`${ORIGIN}/api/game-state?id=${ROOM}`, { headers: { cookie: p2Cookie } }))).status).toBe(404);

    repository.state = createGameState(ROOM, P2, "Host", 1000);
    expect((await api.action(post({ action: "start", roomId: ROOM, ...CONTROL }, { cookie: p2Cookie }))).status).toBe(409);

    limiter.result = { allowed: false, limit: 1, remaining: 0, retryAfterSeconds: 17, resetSeconds: 17 };
    const limited = await api.gameState(new Request(`${ORIGIN}/api/game-state?id=${ROOM}`, { headers: { cookie: p2Cookie } }));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("17");

    limiter.result = { allowed: true, limit: 120, remaining: 119, retryAfterSeconds: 0, resetSeconds: 60 };
    repository.failure = new Error("redis://secret@127.0.0.1:6379 exploded");
    const failed = await api.gameState(new Request(`${ORIGIN}/api/game-state?id=${ROOM}`, { headers: { cookie: p2Cookie } }));
    expect(failed.status).toBe(503);
    expect(await failed.text()).not.toContain("redis://");
  });

  it("hosts with a server room and viewer id and sets secure cookies only in production", async () => {
    const development = await fixture();
    const devResponse = await development.api.action(post({ action: "host", name: "Host" }));
    const devBody = await devResponse.json();
    expect(devBody.gameId).toBe(ROOM);
    expect(devBody.viewerId).toMatch(/^[a-f0-9]{32}$/);
    expect(devResponse.headers.get("set-cookie")).toContain("HttpOnly");
    expect(devResponse.headers.get("set-cookie")).not.toContain("Secure");

    const production = await fixture({ config: { ...config, nodeEnv: "production" } });
    const prodResponse = await production.api.action(post({ action: "host", name: "Host" }));
    expect(prodResponse.headers.get("set-cookie")).toContain("Secure");
  });

  it("applies the global bootstrap limit before creating an unauthenticated join session", async () => {
    const sessions = new TrackingSessionStore();
    const { api, limiter } = await fixture({ sessions });
    limiter.result = {
      allowed: false,
      limit: 60,
      remaining: 0,
      retryAfterSeconds: 9,
      resetSeconds: 9,
    };

    const response = await api.action(post({ action: "join", roomId: ROOM, name: "Guest" }));

    expect(response.status).toBe(429);
    expect(limiter.requests).toHaveLength(1);
    expect(limiter.requests[0].kind).toBe("create");
    expect(sessions.puts).toBe(0);
  });

  it("does not apply the bootstrap limit when a valid session joins", async () => {
    const { api, repository, sessions, limiter } = await fixture();
    repository.state = createGameState(ROOM, P1, "Host", 1000);
    const cookie = await authenticated(sessions, P2);
    limiter.requests = [];

    const response = await api.action(post(
      { action: "join", roomId: ROOM, name: "Guest" },
      { cookie },
    ));

    expect(response.status).toBe(200);
    expect(limiter.requests.map((request) => request.kind)).toEqual(["join"]);
  });

  it("deletes a newly issued join session when the join fails", async () => {
    const sessions = new TrackingSessionStore();
    const repository = new MemoryRepository();
    repository.failure = new Error("storage unavailable");
    const { api } = await fixture({ sessions, repository });

    const response = await api.action(post({ action: "join", roomId: ROOM, name: "Guest" }));

    expect(response.status).toBe(503);
    expect(sessions.puts).toBe(1);
    expect(sessions.deletes).toBe(1);
  });

  it("returns a sanitized viewer projection for repeated joins and polls", async () => {
    const { api, repository } = await fixture();
    const hosted = await api.action(post({ action: "host", name: "Host" }));
    const cookie = hosted.headers.get("set-cookie")?.split(";")[0] ?? "";
    repository.state!.players[0].hand = [
      { id: "1".repeat(24), number: 7, isRevealed: false },
    ];
    repository.state!.players.push({
      id: P2, name: "Other", seat: 2, isHost: false, isPlaying: false,
      hand: [{ id: "2".repeat(24), number: 12, isRevealed: false }], collection: [],
    });

    const joined = await api.action(post({ action: "join", roomId: ROOM, name: "Host" }, { cookie }));
    expect(joined).toBeInstanceOf(Response);
    const joinedBody = await joined.json();
    expect(joinedBody.players[0].hand[0].number).toBe(7);
    expect(joinedBody.players[0].hand[0].isRevealed).toBe(false);
    expect(joinedBody.players[1].hand[0]).not.toHaveProperty("number");
    expect(JSON.stringify(joinedBody)).not.toContain("nana_session");

    const polled = await api.gameState(new Request(`${ORIGIN}/api/game-state?id=${ROOM}`, { headers: { cookie } }));
    expect(polled.status).toBe(200);
    expect(polled.headers.get("cache-control")).toBe("no-store");
  });

  it("does not reveal a second min/max card for two concurrent identical requests", async () => {
    class RetryingRepository extends MemoryRepository {
      private arrivals = 0;
      private release!: () => void;
      private readonly ready = new Promise<void>((resolve) => { this.release = resolve; });
      private markCommitted!: () => void;
      private readonly committed = new Promise<void>((resolve) => { this.markCommitted = resolve; });

      async updateGame(_roomId: string, transition: GameTransition) {
        if (!this.state) throw new Error("missing");
        const call = this.arrivals;
        this.arrivals += 1;
        const candidate = unwrapRoomWrite(await transition(structuredClone(this.state)));
        if (this.arrivals === 2) this.release();
        await this.ready;
        if (call === 0) {
          this.state = candidate;
          this.markCommitted();
          return structuredClone(candidate);
        }
        await this.committed;
        return unwrapRoomWrite(await transition(structuredClone(this.state)));
      }
    }
    const repository = new RetryingRepository();
    const { api, sessions } = await fixture({ repository });
    repository.state = {
      gameId: ROOM, gameStage: "stage:in-game", gameSubStage: "sub:playing", timestamp: 1000,
      players: [
        { id: P1, name: "Host", seat: 1, isHost: true, isPlaying: true, hand: [], collection: [] },
        { id: P2, name: "Other", seat: 2, isHost: false, isPlaying: false, hand: [
          { id: "1".repeat(24), number: 2, isRevealed: false },
          { id: "2".repeat(24), number: 4, isRevealed: false },
        ], collection: [] },
      ], cardDeck: [], publicCards: [], messages: [],
    };
    const cookie = await authenticated(sessions, P1);
    const requestBody = { action: "reveal-player", roomId: ROOM, targetPlayerId: P2, minMax: "min", ...CONTROL };
    const responses = await Promise.all([
      api.action(post(requestBody, { cookie })),
      api.action(post(requestBody, { cookie })),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(repository.state.players[1].hand.filter((card) => card.isRevealed)).toHaveLength(1);
    expect(repository.state.players[1].hand[1].isRevealed).toBe(false);
  });
});
