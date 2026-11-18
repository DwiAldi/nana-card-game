import type { MinMax } from "@/lib/game-helper";
import type { ControlPrecondition } from "@/lib/room-recovery";
import { isReactionKind, type ReactionKind } from "@/lib/reactions";
import { BadRequestError } from "./errors";
import { isRevealTimerSeconds, type RevealTimerSeconds, type TimerConfigPrecondition } from "@/lib/reveal-timer";

/**
 * Action input validation.
 *
 * The client speaks a flat, strictly-typed action protocol. Every request is
 * parsed into the discriminated {@link ActionRequest} union below; unknown
 * action names, unknown properties (including the legacy client-supplied
 * acting identity fields `playerId`, `data` and `gameId`), and malformed
 * identifiers are rejected before any storage access.
 */

export const MAX_PLAYER_NAME_LENGTH = 40;
export const MAX_CHAT_MESSAGE_LENGTH = 500;
export const MAX_BODY_BYTES = 8192;

/**
 * The min/max reveal choice. Re-exported from the shared game helper so the
 * client and the server agree on one definition of the literal union.
 */
export type { MinMax };

export type ActionRequest =
  | { action: "host"; name: string }
  | { action: "join"; roomId: string; name: string }
  | (ControlPrecondition & { action: "react"; roomId: string; kind: ReactionKind })
  | (ControlPrecondition & TimerConfigPrecondition & ({ action: "set-reveal-timer"; roomId: string; seconds: RevealTimerSeconds }
  | { action: "start"; roomId: string }
  | { action: "ready"; roomId: string; isReady: boolean }
  | { action: "rematch-ready"; roomId: string; isReady: boolean }
  | { action: "rematch-start"; roomId: string }
  | { action: "reveal-public"; roomId: string; cardId: string; choiceId?: string }
  | {
      action: "reveal-player";
      roomId: string;
      targetPlayerId: string;
      minMax: MinMax;
      choiceId?: string;
    }))
  | (ControlPrecondition & ({ action: "request-control"; roomId: string }
  | { action: "substitute-bot" | "remove-seat"; roomId: string; targetPlayerId: string; targetControlRevision: number }))
  | { action: "chat"; roomId: string; message: string };

/**
 * Room ids: bounded lowercase ASCII. The server mints them, so the same
 * pattern is used to validate incoming ids and to check the ids the server
 * generated itself.
 */
export const ROOM_ID_PATTERN = /^[a-z0-9]{4,32}$/;
/**
 * Card ids are 96-bit opaque values minted by the server
 * (`randomBytes(12).toString("hex")`): 24 lowercase hex characters that
 * encode nothing about the card's value. The legacy value-bearing ids
 * ("1-a" .. "12-c") are rejected: they would let a client guess a hidden
 * card's number from its id.
 */
export const CARD_ID_PATTERN = /^[0-9a-f]{24}$/;
/** Player ids are 128-bit hex values minted by the server. */
export const PLAYER_ID_PATTERN = /^[a-f0-9]{32}$/;

/** C0 control characters and DEL have no place in user-facing text. */
const CONTROL_CHARS_PATTERN = /[\u0000-\u001F\u007F]/;

function rejectControlCharacters(value: string, message: string): void {
  if (CONTROL_CHARS_PATTERN.test(value)) throw new BadRequestError(message);
}

function requireObject(body: unknown): Record<string, unknown> {
  if (body == null || typeof body !== "object" || Array.isArray(body)) {
    throw new BadRequestError("Request body must be a JSON object");
  }
  return body as Record<string, unknown>;
}

function requireString(value: unknown): string {
  if (typeof value !== "string") throw new BadRequestError("Malformed request");
  return value;
}

function rejectUnknownKeys(body: Record<string, unknown>, allowed: readonly string[]): void {
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) {
      throw new BadRequestError("Request contains unknown fields");
    }
  }
}

function requireFields(body: Record<string, unknown>, allowed: readonly string[]): void {
  rejectUnknownKeys(body, allowed);
  for (const field of allowed.filter((name) => name !== "action")) {
    if (body[field] === undefined) {
      throw new BadRequestError("Malformed request");
    }
  }
}

function validatePattern(value: string, pattern: RegExp, message: string): string {
  if (!pattern.test(value)) throw new BadRequestError(message);
  return value;
}

export function validatePlayerName(value: unknown): string {
  if (typeof value !== "string") throw new BadRequestError("Player name must be text");
  const name = value.trim();
  if (name.length === 0) throw new BadRequestError("Player name is required");
  rejectControlCharacters(name, "Player name must not contain control characters");
  if (name.length > MAX_PLAYER_NAME_LENGTH) {
    throw new BadRequestError(`Player name must be at most ${MAX_PLAYER_NAME_LENGTH} characters`);
  }
  return name;
}

export function validateChatMessage(value: unknown): string {
  if (typeof value !== "string") throw new BadRequestError("Message must be text");
  const message = value.trim();
  if (message.length === 0) throw new BadRequestError("Message is required");
  rejectControlCharacters(message, "Message must not contain control characters");
  if (message.length > MAX_CHAT_MESSAGE_LENGTH) {
    throw new BadRequestError(`Message must be at most ${MAX_CHAT_MESSAGE_LENGTH} characters`);
  }
  return message;
}

export function validateRoomId(value: unknown): string {
  return validatePattern(requireString(value), ROOM_ID_PATTERN, "Invalid room ID");
}

export function validateCardId(value: unknown): string {
  return validatePattern(requireString(value), CARD_ID_PATTERN, "Invalid card ID");
}

export function validateTargetPlayerId(value: unknown): string {
  return validatePattern(requireString(value), PLAYER_ID_PATTERN, "Invalid player ID");
}

export function validateMinMax(value: unknown): MinMax {
  if (value !== "min" && value !== "max") {
    throw new BadRequestError("Invalid min/max choice");
  }
  return value;
}

export function parseActionInput(body: unknown): ActionRequest {
  const input = requireObject(body);
  const action = requireString(input.action);
  const controlActions = ["set-reveal-timer", "react", "start", "ready", "rematch-ready", "rematch-start", "reveal-public", "reveal-player", "substitute-bot", "request-control", "remove-seat"];
  const context = controlActions.includes(action) ? validateControl(input) : undefined;
  const timed = ["set-reveal-timer", "start", "ready", "rematch-ready", "rematch-start", "reveal-public", "reveal-player"].includes(action);
  const timer = timed ? validateTimer(input) : undefined;
  const choice = (action === "reveal-public" || action === "reveal-player") && Object.hasOwn(input, "choiceId")
    ? { choiceId: validateCardId(input.choiceId) } : {};
  const fields = (names: string[]) => requireFields(input, [...names, ...(context ? ["roundNumber", "controlRevision"] : []), ...(timed ? ["timerRevision"] : []), ...("choiceId" in choice ? ["choiceId"] : [])]);

  switch (action) {
    case "set-reveal-timer": {
      fields(["action", "roomId", "seconds"]);
      if (!isRevealTimerSeconds(input.seconds)) throw new BadRequestError("Invalid reveal timer duration");
      return { action, roomId: validateRoomId(input.roomId), seconds: input.seconds, ...context!, ...timer! };
    }
    case "react": {
      fields(["action", "roomId", "kind"]);
      if (!Object.prototype.hasOwnProperty.call(input, "kind") || !isReactionKind(input.kind)) {
        throw new BadRequestError("Unknown reaction");
      }
      return { action, roomId: validateRoomId(input.roomId), kind: input.kind, ...context! };
    }
    case "host": {
      requireFields(input, ["action", "name"]);
      return { action, name: validatePlayerName(input.name) };
    }
    case "join": {
      requireFields(input, ["action", "roomId", "name"]);
      return {
        action,
        roomId: validateRoomId(input.roomId),
        name: validatePlayerName(input.name),
      };
    }
    case "start": {
      fields(["action", "roomId"]);
      return { action, roomId: validateRoomId(input.roomId), ...context!, ...timer! };
    }
    case "ready": {
      fields(["action", "roomId", "isReady"]);
      if (typeof input.isReady !== "boolean") throw new BadRequestError("Invalid ready state");
      return { action, roomId: validateRoomId(input.roomId), isReady: input.isReady, ...context!, ...timer! };
    }
    case "rematch-ready":
    case "rematch-start": {
      fields(action === "rematch-ready" ? ["action", "roomId", "isReady"] : ["action", "roomId"]);
      const base = { roomId: validateRoomId(input.roomId), ...context!, ...timer! };
      if (action === "rematch-ready") {
        if (typeof input.isReady !== "boolean") throw new BadRequestError("Invalid ready state");
        return { action, ...base, isReady: input.isReady };
      }
      return { action, ...base };
    }
    case "reveal-public": {
      fields(["action", "roomId", "cardId"]);
      return {
        action,
        roomId: validateRoomId(input.roomId),
        cardId: validateCardId(input.cardId),
        ...context!,
        ...timer!, ...choice,
      };
    }
    case "reveal-player": {
      fields(["action", "roomId", "targetPlayerId", "minMax"]);
      return {
        action,
        roomId: validateRoomId(input.roomId),
        targetPlayerId: validateTargetPlayerId(input.targetPlayerId),
        minMax: validateMinMax(input.minMax),
        ...context!,
        ...timer!, ...choice,
      };
    }
    case "request-control": {
      fields(["action", "roomId"]);
      return { action, roomId: validateRoomId(input.roomId), ...context! };
    }
    case "substitute-bot":
    case "remove-seat": {
      fields(["action", "roomId", "targetPlayerId", "targetControlRevision"]);
      if (!Number.isSafeInteger(input.targetControlRevision) || Number(input.targetControlRevision) < 0) throw new BadRequestError("Invalid target controller revision. Refresh the room.");
      return { action, roomId: validateRoomId(input.roomId), ...context!, targetPlayerId: validateTargetPlayerId(input.targetPlayerId), targetControlRevision: Number(input.targetControlRevision) };
    }
    case "chat": {
      requireFields(input, ["action", "roomId", "message"]);
      return {
        action,
        roomId: validateRoomId(input.roomId),
        message: validateChatMessage(input.message),
      };
    }
    default:
      throw new BadRequestError("Unknown action");
  }
}

function validateControl(input: Record<string, unknown>): ControlPrecondition {
  if (!Number.isSafeInteger(input.roundNumber) || Number(input.roundNumber) < 1 ||
      !Number.isSafeInteger(input.controlRevision) || Number(input.controlRevision) < 0) {
    throw new BadRequestError("Missing or invalid round/controller precondition. Refresh the room.");
  }
  return { roundNumber: Number(input.roundNumber), controlRevision: Number(input.controlRevision) };
}

function validateTimer(input: Record<string, unknown>): TimerConfigPrecondition {
  if (!Number.isSafeInteger(input.timerRevision) || Number(input.timerRevision) < 0) {
    throw new BadRequestError("Missing or invalid timer precondition. Refresh the room.");
  }
  return { timerRevision: Number(input.timerRevision) };
}
