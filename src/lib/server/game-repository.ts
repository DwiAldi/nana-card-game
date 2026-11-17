import { randomInt } from "node:crypto";
import { WatchError } from "redis";
import type { Card, Message, Player, ServerState } from "@/types";
import { getRedis, createIsolatedConnection } from "@/lib/redis";
import { ConflictError, createGameState } from "./game-engine";
import { NotFoundError, storageFailure } from "./errors";
import { createRoomReconciler } from "./room-reconciliation";
import { nextControlRevision } from "./recovery-state";
import { CARD_ID_PATTERN, PLAYER_ID_PATTERN, ROOM_ID_PATTERN } from "./validation";
import { winningReason, type RoundResult } from "@/lib/round-result";
import { reconnectGraceEndsAt, recoveryOf, type SeatRecovery } from "@/lib/room-recovery";
import { isReactionKind, REACTION_DURATION_MS, type SeatReaction } from "@/lib/reactions";
import { isRevealTimerSeconds, type RevealChoice } from "@/lib/reveal-timer";

/**
 * Atomic game store.
 *
 * The legacy implementation read a room, mutated the parsed object in place
 * and wrote it back with a plain `SET`, which lost concurrent updates and
 * dropped the expiry. This repository stores every room as one JSON document
 * behind an optimistic transaction:
 *
 * - `createGame` uses `SET key value NX EX <ttl>`, so an existing room is
 *   never overwritten and the room always carries an idle expiry.
 * - `updateGame` watches the room key, reads the current state, applies the
 *   transition to a clone and commits one next revision. Actual activity uses
 *   `EX <ttl>`; coordination-only writes keep TTL; no-ops do not write.
 *   A conflicting write is retried at most
 *   {@link MAX_UPDATE_RETRIES} times (six attempts in total) and then
 *   reported as a 409.
 * - `readGame` is a pure read except for removing deprecated reveal history
 *   through the same atomic update path. Cleanup never extends the idle expiry.
 * - Settlement runs through `updateGame`, so there is exactly one write path
 *   for game state.
 *
 * The repository is described by the {@link GameRepository} interface so
 * unit tests can substitute a fake without touching Redis.
 */

/** Idle expiry of a room, in seconds. */
export const GAME_TTL_SECONDS = 60 * 60;
/** Newest chat messages kept in a room. */
export const MAX_CHAT_MESSAGES = 100;
/** Attempts allowed to mint a non-colliding room id. */
export const MAX_ROOM_ID_ATTEMPTS = 5;
/**
 * Retries allowed after the first attempt when the watched transaction
 * conflicts with a concurrent write.
 *
 * The plan budgets "retry conflicts at most five times, then return 409",
 * so an update makes at most one initial attempt plus five retries before
 * the conflict is reported to the caller.
 */
export const MAX_UPDATE_RETRIES = 5;
/**
 * Total attempts of one update: the initial attempt plus the retries.
 *
 * `MAX_UPDATE_ATTEMPTS - 1` retries are performed, so a conflicting update
 * is attempted at most `MAX_UPDATE_ATTEMPTS` times and then reported as a
 * 409 conflict.
 */
export const MAX_UPDATE_ATTEMPTS = MAX_UPDATE_RETRIES + 1;
/** Length of a generated room id. */
export const ROOM_ID_LENGTH = 10;

const ROOM_ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
const KEY_PREFIX_PATTERN = /^[A-Za-z0-9:_-]{0,128}$/;

/**
 * Mints a cryptographically random room id.
 *
 * `randomInt` draws from the system CSPRNG, and the alphabet matches
 * {@link ROOM_ID_PATTERN}, so the id can be handed to a client and validated
 * with the very same pattern.
 */
export function generateRoomId(length: number = ROOM_ID_LENGTH): string {
  let id = "";
  for (let index = 0; index < length; index += 1) {
    id += ROOM_ID_ALPHABET[randomInt(0, ROOM_ID_ALPHABET.length)];
  }
  return id;
}

export interface CreateGameInput {
  readonly hostPlayerId: string;
  readonly hostName: string;
}

/**
 * A transition applied to the current state of a room.
 *
 * The transition receives a clone and returns the next state. It may be
 * asynchronous: the repository awaits the result and validates its shape
 * before anything is written. It must not mutate anything outside the
 * clone and must throw an `ApiError` to reject the change.
 */
export type GameTransition = (state: ServerState) => ServerState | Promise<ServerState>;

/**
 * Storage contract for game rooms.
 *
 * The route layer only depends on this interface, so a fake implementation
 * is enough for unit tests.
 */
export interface GameRepository {
  /** Creates a new room. An existing room is never overwritten. */
  createGame(input: CreateGameInput): Promise<ServerState>;
  /** Reads a room, atomically discarding deprecated history without extending TTL. */
  readGame(roomId: string): Promise<ServerState | null>;
  /** Applies a transition atomically and returns the new state. */
  updateGame(roomId: string, transition: GameTransition): Promise<ServerState>;
  /**
   * Atomically reconciles authenticated presence, recovery and due bot play.
   * Coordination-only changes preserve expiry; no-ops do not write.
   */
  pollGame(roomId: string, playerId: string, now?: number): Promise<ServerState | null>;
}

export interface GameRepositoryOptions {
  /** Prefix for every key, used to isolate one deployment or test run. */
  readonly keyPrefix?: string;
  /** Idle expiry of a room in seconds. */
  readonly ttlSeconds?: number;
  /** Clock used for the state timestamps. */
  readonly now?: () => number;
  /** Room id generator; overridable for deterministic tests. */
  readonly generateRoomId?: () => string;
  /** Attempts allowed to mint a non-colliding room id. */
  readonly maxRoomIdAttempts?: number;
  /** Attempts allowed to settle a conflicting transaction. */
  readonly maxUpdateAttempts?: number;
}

/**
 * Serializes a value with sorted object keys.
 *
 * Two states are equal when their canonical forms match, which makes the
 * "nothing changed" check independent of key order.
 */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value ?? null);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
  return `{${entries
    .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
    .join(",")}}`;
}

/** Presence, scheduling and ephemeral reactions do not renew idle expiry. */
function activityFingerprint(state: ServerState): string {
  const activity = structuredClone(state);
  delete activity.revision;
  delete activity.recoveryInitializedAt;
  delete activity.botDueAt;
  for (const player of activity.players) {
    delete player.lastSeenAt;
    delete player.reaction;
    // Missing legacy recovery already means this same human/default control.
    // Materializing it on first observation is not new activity. No recovery
    // field is discarded: every actual control/return/exclusion change counts.
    player.recovery = recoveryOf(player);
  }
  return canonicalJson(activity);
}

function parseState(raw: string): { state: ServerState; hadHistory: boolean } {
  try {
    const parsed: unknown = JSON.parse(raw);
    const state = normalizeGameState(parsed);
    if (!state) throw new Error("Invalid stored game state");
    return { state, hadHistory: Object.prototype.hasOwnProperty.call(parsed, "history") };
  } catch {
    // A corrupt document is a storage problem, not a client problem.
    throw storageFailure();
  }
}

/**
 * Checks that a transition produced something that can be stored as a room.
 *
 * A transition that returns `undefined`, an unawaited promise, or any other
 * unexpected shape must never reach Redis: writing it would replace the room
 * with a broken document.
 */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Reflect.ownKeys(value).every(
    (key) => typeof key === "string" && allowed.includes(key),
  );
}

function normalizeCard(value: unknown, allowEmptySlot: boolean): Card | null {
  if (
    !isPlainRecord(value) ||
    !hasOnlyKeys(value, ["id", "number", "isRevealed"]) ||
    typeof value.id !== "string" ||
    (!CARD_ID_PATTERN.test(value.id) &&
      !(allowEmptySlot && value.id === "" && value.isRevealed === false)) ||
    !Number.isSafeInteger(value.number) ||
    Number(value.number) < 1 ||
    Number(value.number) > 12 ||
    typeof value.isRevealed !== "boolean"
  ) {
    return null;
  }
  return { id: value.id, number: Number(value.number), isRevealed: value.isRevealed };
}

function normalizeCards(value: unknown, allowEmptySlot: boolean): Card[] | null {
  if (!Array.isArray(value)) return null;
  const cards: Card[] = [];
  for (const item of value) {
    const card = normalizeCard(item, allowEmptySlot);
    if (!card) return null;
    cards.push(card);
  }
  return cards;
}

function normalizeRecovery(value: unknown): SeatRecovery | null {
  if (!isPlainRecord(value) ||
      !hasOnlyKeys(value, ["controller", "controlRevision", "returnRequested", "excluded"]) ||
      (value.controller !== "human" && value.controller !== "bot") ||
      !Number.isSafeInteger(value.controlRevision) || Number(value.controlRevision) < 0 ||
      typeof value.returnRequested !== "boolean" || typeof value.excluded !== "boolean" ||
      (value.controller === "human" && value.returnRequested)) return null;
  return {
    controller: value.controller,
    controlRevision: Number(value.controlRevision),
    returnRequested: value.returnRequested,
    excluded: value.excluded,
  };
}

function normalizeReaction(value: unknown): SeatReaction | null {
  if (!isPlainRecord(value) || !hasOnlyKeys(value, ["id", "kind", "expiresAt"]) ||
      typeof value.id !== "string" || !/^[a-f0-9]{24}$/.test(value.id) ||
      !isReactionKind(value.kind) || !Number.isSafeInteger(value.expiresAt) ||
      Number(value.expiresAt) < REACTION_DURATION_MS) return null;
  return { id: value.id, kind: value.kind, expiresAt: Number(value.expiresAt) };
}

function normalizePlayer(value: unknown): Player | null {
  if (
    !isPlainRecord(value) ||
    !hasOnlyKeys(value, [
      "id",
      "name",
      "seat",
      "isHost",
      "isReady",
      "lastSeenAt",
      "isWinner",
      "isPlaying",
      "hand",
      "collection",
      "wins",
      "rematchReady",
      "recovery",
      "reaction",
    ])
  ) {
    return null;
  }
  const hand = normalizeCards(value.hand, false);
  const collection = normalizeCards(value.collection, false);
  const recovery = value.recovery === undefined ? undefined : normalizeRecovery(value.recovery);
  const reaction = value.reaction === undefined ? undefined : normalizeReaction(value.reaction);
  if (
    typeof value.id === "string" &&
    PLAYER_ID_PATTERN.test(value.id) &&
    typeof value.name === "string" &&
    value.name.length > 0 &&
    value.name.length <= 40 &&
    Number.isSafeInteger(value.seat) &&
    Number(value.seat) >= 1 &&
    (value.isHost === undefined || typeof value.isHost === "boolean") &&
    (value.isReady === undefined || typeof value.isReady === "boolean") &&
    (value.lastSeenAt === undefined ||
      (Number.isSafeInteger(value.lastSeenAt) && Number(value.lastSeenAt) >= 0)) &&
    (value.isWinner === undefined || typeof value.isWinner === "boolean") &&
    (value.isPlaying === undefined || typeof value.isPlaying === "boolean") &&
    (value.wins === undefined || (Number.isSafeInteger(value.wins) && Number(value.wins) >= 0)) &&
    (value.rematchReady === undefined || typeof value.rematchReady === "boolean") &&
    recovery !== null &&
    reaction !== null &&
    !(value.isHost === true && recovery?.controller === "bot") &&
    hand &&
    collection
  ) {
    return {
      id: value.id,
      ...(recovery === undefined ? {} : { recovery }),
      ...(reaction === undefined ? {} : { reaction }),
      name: value.name,
      seat: Number(value.seat),
      ...(value.isHost === undefined ? {} : { isHost: value.isHost }),
      ...(value.isReady === undefined ? {} : { isReady: value.isReady }),
      ...(value.lastSeenAt === undefined ? {} : { lastSeenAt: Number(value.lastSeenAt) }),
      ...(value.isWinner === undefined ? {} : { isWinner: value.isWinner }),
      ...(value.isPlaying === undefined ? {} : { isPlaying: value.isPlaying }),
      ...(value.wins === undefined ? {} : { wins: Number(value.wins) }),
      ...(value.rematchReady === undefined ? {} : { rematchReady: value.rematchReady }),
      hand,
      collection,
    };
  }
  return null;
}

function normalizeMessage(value: unknown): Message | null {
  if (!isPlainRecord(value) || !hasOnlyKeys(value, ["playerName", "timestamp", "content"])) {
    return null;
  }
  if (
    typeof value.playerName === "string" &&
    value.playerName.length > 0 &&
    value.playerName.length <= 40 &&
    Number.isSafeInteger(value.timestamp) &&
    Number(value.timestamp) >= 0 &&
    typeof value.content === "string" &&
    value.content.length > 0 &&
    value.content.length <= 500
  ) {
    return {
      playerName: value.playerName,
      timestamp: Number(value.timestamp),
      content: value.content,
    };
  }
  return null;
}

function normalizeRoundResult(value: unknown): RoundResult | null {
  if (!isPlainRecord(value) || !hasOnlyKeys(value, ["roundNumber", "winnerId", "reason"]) ||
      !Number.isSafeInteger(value.roundNumber) || Number(value.roundNumber) < 1 ||
      typeof value.winnerId !== "string" || !PLAYER_ID_PATTERN.test(value.winnerId) ||
      typeof value.reason !== "string" || !["three-sets", "sevens", "sum-seven"].includes(value.reason)) return null;
  return { roundNumber: Number(value.roundNumber), winnerId: value.winnerId, reason: value.reason as RoundResult["reason"] };
}

function normalizeRevealChoice(value: unknown): RevealChoice | null {
  if (!isPlainRecord(value) || !hasOnlyKeys(value, ["id", "playerId", "roundNumber", "controlRevision", "expiresAt", "startedByTimeout"]) ||
      typeof value.id !== "string" || !/^[a-f0-9]{24}$/.test(value.id) ||
      typeof value.playerId !== "string" || !PLAYER_ID_PATTERN.test(value.playerId) ||
      !Number.isSafeInteger(value.roundNumber) || Number(value.roundNumber) < 1 ||
      !Number.isSafeInteger(value.controlRevision) || Number(value.controlRevision) < 0 ||
      !Number.isSafeInteger(value.expiresAt) || Number(value.expiresAt) < 0 ||
      typeof value.startedByTimeout !== "boolean") return null;
  return { id: value.id, playerId: value.playerId, roundNumber: Number(value.roundNumber), controlRevision: Number(value.controlRevision), expiresAt: Number(value.expiresAt), startedByTimeout: value.startedByTimeout };
}

/** Whitelists rooms, dropping the deprecated history field to preserve memory play. */
export function normalizeGameState(value: unknown): ServerState | null {
  if (
    !isPlainRecord(value) ||
    !hasOnlyKeys(value, [
      "gameId",
      "gameStage",
      "gameSubStage",
      "timestamp",
      "players",
      "cardDeck",
      "publicCards",
      "messages",
      // Accept only to discard legacy records; never return or persist this field.
      "history",
      "roundNumber",
      "roundResult",
      "recoveryInitializedAt",
      "revision",
      "botDueAt",
      "revealTimerSeconds",
      "timerRevision",
      "revealChoice",
    ])
  ) {
    return null;
  }
  if (!Array.isArray(value.players) || !Array.isArray(value.messages)) return null;
  const players = value.players.map(normalizePlayer);
  const messages = value.messages.map(normalizeMessage);
  if (value.revealTimerSeconds !== undefined && !isRevealTimerSeconds(value.revealTimerSeconds)) return null;
  if (value.timerRevision !== undefined && (!Number.isSafeInteger(value.timerRevision) || Number(value.timerRevision) < 0)) return null;
  const choice = value.revealChoice === undefined ? undefined : normalizeRevealChoice(value.revealChoice);
  if (choice === null) return null;
  if (choice) {
    const active = players.filter(player => player?.isPlaying);
    if (!value.revealTimerSeconds || value.gameStage !== "stage:in-game" || value.gameSubStage !== "sub:playing" ||
        active.length !== 1 || !active[0] || active[0].id !== choice.playerId ||
        recoveryOf(active[0]).excluded || recoveryOf(active[0]).controlRevision !== choice.controlRevision ||
        choice.roundNumber !== (value.roundNumber ?? 1) || choice.expiresAt < Number(value.revealTimerSeconds) * 1000) return null;
  }
  const result = value.roundResult === undefined ? undefined : normalizeRoundResult(value.roundResult);
  if (result === null || (result && (value.gameStage !== "stage:game-over" ||
      result.roundNumber !== (value.roundNumber ?? 1) ||
      !players.some(player => player?.id === result.winnerId && player.isWinner && winningReason(player.collection) === result.reason)))) return null;
  const cardDeck = value.cardDeck === undefined ? undefined : normalizeCards(value.cardDeck, false);
  const publicCards = value.publicCards === undefined
    ? undefined
    : normalizeCards(value.publicCards, true);
  if (
    typeof value.gameId === "string" &&
    ROOM_ID_PATTERN.test(value.gameId) &&
    (value.gameStage === "stage:lobby" ||
      value.gameStage === "stage:in-game" ||
      value.gameStage === "stage:game-over") &&
    (value.gameSubStage === undefined ||
      value.gameSubStage === null ||
      value.gameSubStage === "sub:playing" ||
      value.gameSubStage === "sub:settling") &&
    Number.isSafeInteger(value.timestamp) &&
    Number(value.timestamp) >= 0 &&
    (value.roundNumber === undefined || (Number.isSafeInteger(value.roundNumber) && Number(value.roundNumber) >= 1)) &&
    [value.recoveryInitializedAt, value.revision, value.botDueAt].every(
      item => item === undefined || (Number.isSafeInteger(item) && Number(item) >= 0),
    ) &&
    !(value.gameStage === "stage:in-game" && players.some(player => player?.recovery?.excluded)) &&
    players.every((player) => player !== null) &&
    messages.every((message) => message !== null) &&
    cardDeck !== null &&
    publicCards !== null
  ) {
    return {
      gameId: value.gameId,
      ...(value.revealTimerSeconds === undefined ? {} : { revealTimerSeconds: value.revealTimerSeconds as ServerState["revealTimerSeconds"] }),
      ...(value.timerRevision === undefined ? {} : { timerRevision: Number(value.timerRevision) }),
      ...(choice === undefined ? {} : { revealChoice: choice }),
      gameStage: value.gameStage,
      ...(value.gameSubStage === undefined ? {} : { gameSubStage: value.gameSubStage }),
      timestamp: Number(value.timestamp),
      ...(value.recoveryInitializedAt === undefined ? {} : { recoveryInitializedAt: Number(value.recoveryInitializedAt) }),
      ...(value.revision === undefined ? {} : { revision: Number(value.revision) }),
      ...(value.botDueAt === undefined ? {} : { botDueAt: Number(value.botDueAt) }),
      ...(value.roundNumber === undefined ? {} : { roundNumber: Number(value.roundNumber) }),
      ...(result === undefined ? {} : { roundResult: result }),
      players: players as Player[],
      ...(cardDeck === undefined ? {} : { cardDeck }),
      ...(publicCards === undefined ? {} : { publicCards }),
      messages: messages as Message[],
    };
  }
  return null;
}

/**
 * Keeps only the newest {@link MAX_CHAT_MESSAGES} messages.
 *
 * The engine stores the newest message first, so the head of the array is
 * the newest window of the conversation.
 */
function boundChat(state: ServerState): ServerState {
  const messages = state.messages ?? [];
  if (messages.length <= MAX_CHAT_MESSAGES) return state;
  return { ...state, messages: messages.slice(0, MAX_CHAT_MESSAGES) };
}

/**
 * A `WATCH` conflict: the watched key changed while the transaction was
 * being prepared. The transaction has to be retried against the new state.
 *
 * node-redis reports the conflict by rejecting `EXEC` with a `WatchError`.
 * The name is checked as well, because the error class does not set one.
 */
function isWatchConflict(error: unknown): boolean {
  if (error instanceof WatchError) return true;
  // Next can bundle the client and this import with distinct class identities.
  // node-redis's WatchError inherits Error.name rather than setting its own.
  return error instanceof Error &&
    (error.name === "WatchError" || error.constructor.name === "WatchError");
}

/**
 * Redis-backed implementation of {@link GameRepository}.
 */
export class RedisGameRepository implements GameRepository {
  private readonly keyPrefix: string;
  private readonly ttlSeconds: number;
  private readonly now: () => number;
  private readonly generateRoomId: () => string;
  private readonly maxRoomIdAttempts: number;
  private readonly maxUpdateAttempts: number;

  constructor(options: GameRepositoryOptions = {}) {
    const keyPrefix = options.keyPrefix ?? "";
    if (!KEY_PREFIX_PATTERN.test(keyPrefix)) {
      throw new TypeError("Repository key prefix must use at most 128 safe characters");
    }
    const positiveSafeInteger = (value: number, name: string): number => {
      if (!Number.isSafeInteger(value) || value <= 0) {
        throw new TypeError(`${name} must be a positive safe integer`);
      }
      return value;
    };
    this.keyPrefix = keyPrefix;
    this.ttlSeconds = positiveSafeInteger(options.ttlSeconds ?? GAME_TTL_SECONDS, "ttlSeconds");
    if (!Number.isSafeInteger(this.ttlSeconds * 1000)) {
      throw new TypeError("ttlSeconds must be a positive safe integer in milliseconds too");
    }
    this.now = options.now ?? (() => Date.now());
    this.generateRoomId = options.generateRoomId ?? (() => generateRoomId());
    this.maxRoomIdAttempts = positiveSafeInteger(
      options.maxRoomIdAttempts ?? MAX_ROOM_ID_ATTEMPTS,
      "maxRoomIdAttempts",
    );
    this.maxUpdateAttempts = positiveSafeInteger(
      options.maxUpdateAttempts ?? MAX_UPDATE_ATTEMPTS,
      "maxUpdateAttempts",
    );
  }

  /**
   * The Redis key of a room.
   *
   * The room id is validated first, so a malformed id can never turn into
   * an arbitrary key.
   */
  private gameKey(roomId: string): string {
    if (!ROOM_ID_PATTERN.test(roomId)) {
      throw new NotFoundError("Game not found");
    }
    return `${this.keyPrefix}game:${roomId}`;
  }

  async createGame(input: CreateGameInput): Promise<ServerState> {
    const client = await getRedis();

    for (let attempt = 0; attempt < this.maxRoomIdAttempts; attempt += 1) {
      const roomId = this.generateRoomId();
      if (!ROOM_ID_PATTERN.test(roomId)) {
        throw new Error("Generated room id does not match the room id format");
      }
      const now = this.now();
      reconnectGraceEndsAt(now);
      const state = normalizeGameState(createGameState(roomId, input.hostPlayerId, input.hostName, now));
      if (!state) throw new Error("Invalid initial game state");
      // `NX` makes the creation atomic: an existing room is never
      // overwritten, the write simply fails and a new id is minted.
      const created = await client.set(this.gameKey(roomId), JSON.stringify(state), {
        expiration: { type: "EX", value: this.ttlSeconds },
        condition: "NX",
      });
      if (created === "OK") return state;
    }

    throw new ConflictError("Could not allocate a room, please try again");
  }

  async readGame(roomId: string): Promise<ServerState | null> {
    const client = await getRedis();
    const raw = await client.get(this.gameKey(roomId));
    if (raw === null) return null;
    const { state, hadHistory } = parseState(raw);
    if (!hadHistory) return state;
    // Re-read under WATCH: removing an old log must not overwrite a concurrent
    // action or refresh expiry. Other room fields and normal pure reads stay intact.
    try {
      return await this.updateGame(roomId, current => current);
    } catch (error) {
      if (error instanceof NotFoundError) return null;
      throw error;
    }
  }

  async updateGame(roomId: string, transition: GameTransition): Promise<ServerState> {
    const key = this.gameKey(roomId);

    for (let attempt = 0; attempt < this.maxUpdateAttempts; attempt += 1) {
      // A watched key belongs to one connection, so every attempt uses an
      // isolated connection that is released again below.
      const connection = await createIsolatedConnection();
      try {
        await connection.client.watch(key);
        const raw = await connection.client.get(key);
        if (raw === null) throw new NotFoundError("Game not found");

        const { state: current, hadHistory } = parseState(raw);
        // The transition may be asynchronous; awaiting it here keeps a
        // promise from being serialized as an empty document.
        const transitioned = await transition(structuredClone(current));
        const next = normalizeGameState(transitioned);
        if (!next || next.gameId !== roomId) {
          throw new Error("A game transition must return the next game state");
        }
        const bounded = boundChat(next);
        // Revision authority belongs only to the value read under WATCH. A
        // transition cannot forge a revision or make a revision-only write.
        if (current.revision === undefined) delete bounded.revision;
        else bounded.revision = current.revision;

        const unchanged = canonicalJson(bounded) === canonicalJson(current);
        if (unchanged && !hadHistory) {
          // Nothing changed: skip the write so a read-only poll neither
          // rewrites the document nor extends its idle expiry.
          return current;
        }

        const committed = normalizeGameState({ ...bounded, revision: nextControlRevision(current) });
        if (!committed) throw new Error("Invalid committed game state");
        const activityChanged = activityFingerprint(bounded) !== activityFingerprint(current);
        await connection.client
          .multi()
          .set(key, JSON.stringify(committed), {
            expiration: activityChanged ? { type: "EX", value: this.ttlSeconds } : "KEEPTTL",
          })
          .exec();
        return committed;
      } catch (error: unknown) {
        if (isWatchConflict(error)) {
          // Somebody else changed the room: read it again and retry.
          continue;
        }
        throw error;
      } finally {
        await connection.release();
      }
    }

    throw new ConflictError("The game state changed, please try again");
  }

  async pollGame(
    roomId: string,
    playerId: string,
    now: number = this.now(),
  ): Promise<ServerState | null> {
    // No stage-specific fast path: even a fresh heartbeat may coincide with
    // another seat's election/handback deadline. Reuse this closure on retry.
    // Authorization runs under WATCH before any write, including legacy cleanup.
    const reconcile = createRoomReconciler(playerId, now, { kind: "poll" });
    try {
      return await this.updateGame(roomId, reconcile);
    } catch (error) {
      if (error instanceof NotFoundError) return null;
      throw error;
    }
  }
}
