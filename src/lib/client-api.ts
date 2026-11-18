import type { PublicGameState } from "@/types";
import type { MinMax } from "./game-helper";
import type { ControlPrecondition } from "./room-recovery";
import type { ReactionKind } from "./reactions";
import type { ApiErrorCode } from "./server/errors";
import { recordResponseTiming } from "./client-server-clock";
import type { RevealTimerSeconds, TimerConfigPrecondition } from "./reveal-timer";

type TimerConsent = ControlPrecondition & TimerConfigPrecondition;
type RevealPrecondition = TimerConsent & { choiceId?: string };

export class GameApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfterSeconds: number | null = null,
    readonly code?: ApiErrorCode,
  ) {
    super(message);
    this.name = "GameApiError";
  }
}

async function parseResponse(response: Response, startedAt: number): Promise<PublicGameState> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!response.ok) {
    const safeMessage = body && typeof body === "object" && typeof (body as { error?: unknown }).error === "string"
      ? (body as { error: string }).error
      : "The server could not complete the request";
    const bodyRetry = body && typeof body === "object"
      ? (body as { retryAfterSeconds?: unknown }).retryAfterSeconds
      : null;
    const headerRetry = Number.parseInt(response.headers.get("retry-after") ?? "", 10);
    const retryAfterSeconds = response.status === 429
      ? (typeof bodyRetry === "number" && Number.isFinite(bodyRetry)
          ? bodyRetry
          : Number.isFinite(headerRetry) ? headerRetry : null)
      : null;
    const code = body && typeof body === "object" && (body as { code?: unknown }).code === "ROOM_SEAT_UNAVAILABLE"
      ? "ROOM_SEAT_UNAVAILABLE" : undefined;
    throw new GameApiError(safeMessage, response.status, retryAfterSeconds, code);
  }
  const state = body as PublicGameState;
  if (state && typeof state === "object") recordResponseTiming(state, startedAt, performance.now());
  return state;
}

async function action(payload: object): Promise<PublicGameState> {
  const startedAt = performance.now();
  return parseResponse(await fetch("/api/action", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }), startedAt);
}

export const gameApi = {
  react: (roomId: string, kind: ReactionKind, expected: ControlPrecondition) => action({ action: "react", roomId, kind, ...control(expected) }),
  setRevealTimer: (roomId: string, seconds: RevealTimerSeconds, expected: TimerConsent) => action({ action: "set-reveal-timer", roomId, seconds, ...consent(expected) }),
  rematchReady: (roomId: string, isReady: boolean, expected: TimerConsent) => action({ action: "rematch-ready", roomId, isReady, ...consent(expected) }),
  startRematch: (roomId: string, expected: TimerConsent) => action({ action: "rematch-start", roomId, ...consent(expected) }),
  host: (name: string) => action({ action: "host", name }),
  join: (roomId: string, name: string) => action({ action: "join", roomId, name }),
  start: (roomId: string, expected: TimerConsent) => action({ action: "start", roomId, ...consent(expected) }),
  ready: (roomId: string, isReady: boolean, expected: TimerConsent) => action({ action: "ready", roomId, isReady, ...consent(expected) }),
  revealPublic: (roomId: string, cardId: string, expected: RevealPrecondition) =>
    action({ action: "reveal-public", roomId, cardId, ...reveal(expected) }),
  revealPlayer: (roomId: string, targetPlayerId: string, minMax: MinMax, expected: RevealPrecondition) =>
    action({ action: "reveal-player", roomId, targetPlayerId, minMax, ...reveal(expected) }),
  substituteBot: (roomId: string, targetPlayerId: string, targetControlRevision: number, expected: ControlPrecondition) =>
    action({ action: "substitute-bot", roomId, targetPlayerId, targetControlRevision, ...control(expected) }),
  removeSeat: (roomId: string, targetPlayerId: string, targetControlRevision: number, expected: ControlPrecondition) =>
    action({ action: "remove-seat", roomId, targetPlayerId, targetControlRevision, ...control(expected) }),
  requestControl: (roomId: string, expected: ControlPrecondition) => action({ action: "request-control", roomId, ...control(expected) }),
  chat: (roomId: string, message: string) => action({ action: "chat", roomId, message }),
  poll: async (roomId: string) => {
    const startedAt = performance.now();
    return parseResponse(await fetch(`/api/game-state?id=${encodeURIComponent(roomId)}`, {
      credentials: "same-origin",
      cache: "no-store",
    }), startedAt);
  },
};

// Explicit fields prevent caller objects from smuggling authority into JSON.
function control(expected: ControlPrecondition): ControlPrecondition {
  return { roundNumber: expected.roundNumber, controlRevision: expected.controlRevision };
}

function consent(expected: TimerConsent): TimerConsent {
  return { ...control(expected), timerRevision: expected.timerRevision };
}
function reveal(expected: RevealPrecondition): RevealPrecondition {
  return { ...consent(expected), ...(expected.choiceId !== undefined ? { choiceId: expected.choiceId } : {}) };
}
