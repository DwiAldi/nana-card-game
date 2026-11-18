import { randomBytes } from "node:crypto";
import type { GameAction } from "./game-engine";
import { applyGameAction } from "./game-engine";
import { ApiError, NotFoundError, UnauthorizedError, jsonNoStore, toErrorResponse } from "./errors";
import type { GameRepository } from "./game-repository";
import type { RateLimiter, RateLimitKind, RateLimitResult } from "./rate-limit";
import { readTrustedClientIp } from "./rate-limit";
import { checkMutationOrigin, readJsonBody } from "./request";
import {
  readSessionToken,
  resolveSession,
  reuseOrCreateSession,
  sessionCookie,
  hashSessionToken,
  type ServerConfig,
  type SessionStore,
} from "./session";
import { parseActionInput, validateRoomId, type ActionRequest } from "./validation";
import { toPublicState } from "./public-state";
import { createRoomCommand } from "./room-command";
import { configureRevealTimer } from "./reveal-timer";
import { applyReaction, ReactionCooldownError } from "./reactions";

export interface GameApiDependencies {
  readonly config: ServerConfig;
  readonly repository: GameRepository;
  readonly sessions: SessionStore;
  readonly limiter: RateLimiter;
  readonly now?: () => number;
  readonly trustedProxyHops?: number;
}

export interface GameApi {
  action(request: Request): Promise<Response>;
  gameState(request: Request): Promise<Response>;
}

function jsonWithHeaders(data: unknown, status: number, headers: HeadersInit = {}): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store", ...Object.fromEntries(new Headers(headers)) },
  });
}

function rateLimited(result: RateLimitResult): Response {
  return jsonWithHeaders(
    { error: "Too many requests, please try again later", retryAfterSeconds: result.retryAfterSeconds },
    429,
    { "retry-after": String(result.retryAfterSeconds) },
  );
}

export function createGameApi(deps: GameApiDependencies): GameApi {
  const now = deps.now ?? Date.now;
  const trustedProxyHops = deps.trustedProxyHops ?? 0;

  async function checkLimit(
    kind: RateLimitKind,
    subject?: string | null,
    clientIp?: string | null,
  ): Promise<Response | null> {
    const result = await deps.limiter.check({ kind, subject, clientIp });
    return result.allowed ? null : rateLimited(result);
  }

  async function requireSession(request: Request) {
    const token = readSessionToken(request.headers.get("cookie"));
    const session = await resolveSession(deps.sessions, token);
    if (!session) throw new UnauthorizedError();
    return session;
  }

  async function discardNewSession(token: string, wasExisting: boolean): Promise<void> {
    if (wasExisting) return;
    await deps.sessions.delete(hashSessionToken(token)).catch(() => undefined);
  }

  async function action(request: Request): Promise<Response> {
    try {
      checkMutationOrigin(request, deps.config);
      const input = parseActionInput(await readJsonBody(request));
      const token = readSessionToken(request.headers.get("cookie"));

      if (input.action === "host") {
        const clientIp = readTrustedClientIp(request.headers, { trustedProxyHops });
        const creationLimit = await checkLimit("create", null, clientIp);
        if (creationLimit) return creationLimit;

        const existing = await resolveSession(deps.sessions, token);
        const session = await reuseOrCreateSession(deps.sessions, deps.config, token, now);
        try {
          const hostLimit = await checkLimit("host", session.playerId);
          if (hostLimit) {
            await discardNewSession(session.token, existing !== null);
            return hostLimit;
          }
          const state = await deps.repository.createGame({
            hostPlayerId: session.playerId,
            hostName: input.name,
          });
          return jsonWithHeaders(toPublicState(state, session.playerId, now()), 200, {
            "set-cookie": sessionCookie(deps.config, session.token),
          });
        } catch (error: unknown) {
          await discardNewSession(session.token, existing !== null);
          throw error;
        }
      }

      if (input.action === "join") {
        const existing = await resolveSession(deps.sessions, token);
        if (!existing) {
          const clientIp = readTrustedClientIp(request.headers, { trustedProxyHops });
          const bootstrapLimit = await checkLimit("create", null, clientIp);
          if (bootstrapLimit) return bootstrapLimit;
        }
        const session = await reuseOrCreateSession(deps.sessions, deps.config, token, now);
        try {
          const joinLimit = await checkLimit("join", session.playerId);
          if (joinLimit) {
            await discardNewSession(session.token, existing !== null);
            return joinLimit;
          }
          const state = await deps.repository.updateGame(input.roomId, (current) =>
            applyGameAction(current, { type: "join", name: input.name }, session.playerId, now()),
          );
          return jsonWithHeaders(toPublicState(state, session.playerId, now()), 200, {
            "set-cookie": sessionCookie(deps.config, session.token),
          });
        } catch (error: unknown) {
          await discardNewSession(session.token, existing !== null);
          throw error;
        }
      }

      const session = await requireSession(request);
      const actionLimit = await checkLimit("action", session.playerId);
      if (actionLimit) return actionLimit;
      const roomId = input.roomId;
      // Construct once before WATCH. Only the chat-specific factory may derive
      // its context under the transaction; every game control supplies tokens.
      if (input.action === "react") {
        const requestNow = now();
        // Pin request identity/time outside WATCH. Every retry still checks the
        // latest membership, displayed control tokens and seat cooldown.
        const id = randomBytes(12).toString("hex");
        const expected = { roundNumber: input.roundNumber, controlRevision: input.controlRevision };
        const state = await deps.repository.updateGame(roomId, current =>
          applyReaction(current, input.kind, session.playerId, expected, requestNow, () => id));
        return jsonNoStore(toPublicState(state, session.playerId, now()));
      }
      if (input.action === "set-reveal-timer") {
        const state = await deps.repository.updateGame(roomId, current =>
          configureRevealTimer(current, session.playerId, input.seconds, input, now()));
        return jsonNoStore(toPublicState(state, session.playerId, now()));
      }
      const command = input.action === "chat"
        ? createRoomCommand(session.playerId, now, { kind: "chat", action: { type: "chat", message: input.message } })
        : createRoomCommand(session.playerId, now, {
          kind: "action", action: toEngineAction(input),
          context: { kind: "human", roundNumber: input.roundNumber, controlRevision: input.controlRevision },
          ...("timerRevision" in input ? { timerRevision: input.timerRevision } : {}),
          ...("choiceId" in input ? { choiceId: input.choiceId } : {}),
        });
      const state = await deps.repository.updateGame(roomId, command.transition);
      const rejection = command.rejection();
      if (rejection) throw rejection;
      return jsonNoStore(toPublicState(state, session.playerId, now()));
    } catch (error: unknown) {
      if (error instanceof ReactionCooldownError) {
        return jsonWithHeaders({ error: error.message, retryAfterSeconds: error.retryAfterSeconds }, 429,
          { "retry-after": String(error.retryAfterSeconds) });
      }
      return toErrorResponse(error);
    }
  }

  async function gameState(request: Request): Promise<Response> {
    try {
      const url = new URL(request.url);
      if (url.searchParams.has("playerId")) {
        throw new ApiError(400, "Legacy player identity is not accepted");
      }
      const roomId = validateRoomId(url.searchParams.get("id"));
      const session = await requireSession(request);
      const pollLimit = await checkLimit("poll", session.playerId);
      if (pollLimit) return pollLimit;
      const state = await deps.repository.pollGame(roomId, session.playerId, now);
      if (!state) throw new NotFoundError("Game not found");
      return jsonNoStore(toPublicState(state, session.playerId, now()));
    } catch (error: unknown) {
      return toErrorResponse(error);
    }
  }

  return { action, gameState };
}

function toEngineAction(input: Exclude<ActionRequest, { action: "host" | "join" | "react" | "set-reveal-timer" }>): GameAction {
  switch (input.action) {
    case "substitute-bot":
    case "remove-seat":
      return { type: input.action, targetPlayerId: input.targetPlayerId, targetControlRevision: input.targetControlRevision };
    case "request-control":
      return { type: "request-control" };
    case "rematch-ready":
      return { type: "rematch-ready", roundNumber: input.roundNumber, isReady: input.isReady, timerRevision: input.timerRevision };
    case "rematch-start":
      return { type: "rematch-start", roundNumber: input.roundNumber, timerRevision: input.timerRevision };
    case "start":
      return { type: "start", timerRevision: input.timerRevision };
    case "ready":
      return { type: "ready", isReady: input.isReady, timerRevision: input.timerRevision };
    case "reveal-public":
      return { type: "reveal-public", cardId: input.cardId };
    case "reveal-player":
      return { type: "reveal-player", targetPlayerId: input.targetPlayerId, minMax: input.minMax };
    case "chat":
      return { type: "chat", message: input.message };
  }
}
