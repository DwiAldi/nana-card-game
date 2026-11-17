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
