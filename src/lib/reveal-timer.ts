import type { Player } from "@/types";
import { recoveryOf } from "@/lib/room-recovery";

/** Browser-safe, closed time-per-reveal contract. Zero means Off. */
export const REVEAL_TIMER_SECONDS = [0, 30, 60, 90] as const;
export type RevealTimerSeconds = (typeof REVEAL_TIMER_SECONDS)[number];
export interface TimerConfigPrecondition { timerRevision: number }
export interface RevealChoice {
  id: string;
  playerId: string;
  roundNumber: number;
  controlRevision: number;
  expiresAt: number;
  /** Describes only this interval, never a history of prior timeouts. */
  startedByTimeout: boolean;
}

export function isRevealTimerSeconds(value: unknown): value is RevealTimerSeconds {
  return typeof value === "number" && REVEAL_TIMER_SECONDS.some(seconds => seconds === value);
}
export function timerSecondsOf(state: { revealTimerSeconds?: RevealTimerSeconds }): RevealTimerSeconds {
  return state.revealTimerSeconds ?? 0;
}
export function timerRevisionOf(state: { timerRevision?: number }): number {
  return state.timerRevision ?? 0;
}
export function timerDeadline(now: number, seconds: RevealTimerSeconds): number | undefined {
  if (!isRevealTimerSeconds(seconds)) throw new RangeError("Invalid reveal timer duration");
  const budget = seconds * 1000;
  if (!Number.isSafeInteger(now) || now < 0 || now > Number.MAX_SAFE_INTEGER - budget) {
    throw new RangeError("Reveal deadline exceeds safe timestamp range");
  }
  return seconds === 0 ? undefined : now + budget;
}

interface TimerStateInput {
  revealTimerSeconds?: unknown;
  timerRevision?: unknown;
  revealChoice?: unknown;
  gameStage?: unknown;
  gameSubStage?: unknown;
  roundNumber?: unknown;
  players: readonly (Pick<Player, "id" | "isPlaying" | "recovery"> | null)[];
}

/** One pure validation/projection boundary for both storage and public responses. */
export function normalizeRevealTimerState(state: TimerStateInput): {
  revealTimerSeconds: RevealTimerSeconds;
  timerRevision: number;
  revealChoice?: RevealChoice;
} | null {
  const seconds = state.revealTimerSeconds === undefined ? 0 : state.revealTimerSeconds;
  const revision = state.timerRevision === undefined ? 0 : state.timerRevision;
  if (!isRevealTimerSeconds(seconds) || !Number.isSafeInteger(revision) || Number(revision) < 0) return null;
  const active = state.gameStage === "stage:in-game" && state.gameSubStage === "sub:playing" && seconds !== 0;
  if (state.revealChoice === undefined) {
    return active ? null : { revealTimerSeconds: seconds, timerRevision: Number(revision) };
  }
  const value = state.revealChoice;
  if (!active || !value || typeof value !== "object" || Array.isArray(value) ||
      (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) return null;
  const choice = value as Record<string, unknown>;
  const keys = ["id", "playerId", "roundNumber", "controlRevision", "expiresAt", "startedByTimeout"];
  if (!Reflect.ownKeys(choice).every(key => typeof key === "string" && keys.includes(key)) ||
      typeof choice.id !== "string" || !/^[a-f0-9]{24}$/.test(choice.id) ||
      typeof choice.playerId !== "string" || !/^[a-f0-9]{32}$/.test(choice.playerId) ||
      !Number.isSafeInteger(choice.roundNumber) || Number(choice.roundNumber) < 1 ||
      !Number.isSafeInteger(choice.controlRevision) || Number(choice.controlRevision) < 0 ||
      !Number.isSafeInteger(choice.expiresAt) || Number(choice.expiresAt) < seconds * 1000 ||
      typeof choice.startedByTimeout !== "boolean") return null;
  const seats = state.players.filter(player => player?.isPlaying);
  if (seats.length !== 1 || !seats[0] || seats[0].id !== choice.playerId ||
      recoveryOf(seats[0]).excluded ||
      choice.roundNumber !== (state.roundNumber === undefined ? 1 : state.roundNumber)) return null;
  const controlRevision = seats[0].recovery === undefined ? 0 : seats[0].recovery?.controlRevision;
  if (!Number.isSafeInteger(controlRevision) || controlRevision < 0 || controlRevision !== choice.controlRevision) return null;
  return {
    revealTimerSeconds: seconds,
    timerRevision: Number(revision),
    revealChoice: {
      id: choice.id,
      playerId: choice.playerId,
      roundNumber: Number(choice.roundNumber),
      controlRevision: Number(choice.controlRevision),
      expiresAt: Number(choice.expiresAt),
      startedByTimeout: choice.startedByTimeout,
    },
  };
}
