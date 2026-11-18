import type { ServerState } from "@/types";
import { recoveryOf } from "@/lib/room-recovery";

/** Canonical equality for stored rooms, independent of object key order. */
export function canonicalJson(value: unknown): string {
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

/** Shared activity policy: coordination alone never renews room idle expiry. */
export function activityFingerprint(state: ServerState): string {
  const activity = structuredClone(state);
  delete activity.revision;
  delete activity.recoveryInitializedAt;
  delete activity.botDueAt;
  delete activity.revealChoice;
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
