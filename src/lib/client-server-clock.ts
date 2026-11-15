import type { PublicGameState } from "@/types";

// Transport-only metadata: never serialized, persisted, or added to public state.
const timing = new WeakMap<PublicGameState, { receivedAt: number; conservativeServerNow: number }>();
const validTime = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;
const validServerTimestamp = (value: unknown): value is number => validTime(value) && Number.isSafeInteger(value);

export function recordResponseTiming(state: PublicGameState, startedAt: number, receivedAt: number): void {
  if (!validServerTimestamp(state.serverNow) || !validTime(startedAt) || !validTime(receivedAt) || receivedAt < startedAt) return;
  const conservativeServerNow = state.serverNow + (receivedAt - startedAt);
  if (!validTime(conservativeServerNow)) return;
  timing.set(state, { receivedAt, conservativeServerNow });
}

/** Full request time deliberately errs toward early expiry, never a fresh TTL on receipt. */
export function estimateServerNow(state: PublicGameState, now = performance.now()): number | undefined {
  const metadata = timing.get(state);
  if (!metadata) return validServerTimestamp(state.serverNow) ? state.serverNow : undefined;
  const estimate = metadata.conservativeServerNow + Math.max(0, now - metadata.receivedAt);
  return validTime(estimate) ? estimate : metadata.conservativeServerNow;
}
