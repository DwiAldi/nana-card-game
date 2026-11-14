import type { PublicGameState, PublicPlayer } from "@/types";
import { GAME_RULES } from "@/lib/rules";

export function getLobbySeats(players: PublicPlayer[]): (PublicPlayer | null)[] {
  return Array.from({ length: 6 }, (_, index) =>
    players.find((player) => player.seat === index + 1) ?? null);
}

export function initials(name: string): string {
  const words = name.trim().split(/\s+/u).filter(Boolean);
  return (words.length > 1 ? `${Array.from(words[0])[0]}${Array.from(words.at(-1)!)[0]}` :
    Array.from(words[0] ?? "?")[0]).toLocaleUpperCase();
}

export function lobbyDeal(count: number): { handNumber: number; publicNumber: number } | null {
  const rule = GAME_RULES[count];
  return rule ? { handNumber: rule.handNumber, publicNumber: rule.publicNumber } : null;
}

/** Display hint only: the server rechecks this atomically before it deals. */
export function publicStartBlocker(state: PublicGameState): string | null {
  if (state.players.length < 2) return "Waiting for at least one guest.";
  if (state.players.length > 6) return "Room is full.";
  for (const player of state.players.filter((guest) => !guest.isHost)) {
    if (!player.isConnected) return `${player.name} is disconnected.`;
    if (!player.isReady) return `Waiting for ${player.name} to ready up.`;
  }
  return null;
}
