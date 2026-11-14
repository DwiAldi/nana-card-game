import type { Player, ServerState } from "@/types";

export const LOBBY_HEARTBEAT_MS = 5000;
export const LOBBY_DISCONNECT_MS = 15000;

export function isConnected(player: Pick<Player, "lastSeenAt">, now: number): boolean {
  return player.lastSeenAt !== undefined &&
    now >= player.lastSeenAt && now - player.lastSeenAt < LOBBY_DISCONNECT_MS;
}

export function startBlocker(state: ServerState, now: number): string | null {
  if (state.players.length < 2) return "Waiting for at least one guest.";
  if (state.players.length > 6) return "Room is full.";
  for (const guest of state.players.filter((player) => !player.isHost)) {
    if (!isConnected(guest, now)) return `${guest.name} is disconnected.`;
    if (guest.isReady !== true) return `Waiting for ${guest.name} to ready up.`;
  }
  return null;
}
