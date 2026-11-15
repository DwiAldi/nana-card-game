import type { PublicGameState, PublicCard } from "@/types";
import { winningReason } from "@/lib/round-result";
import { participatingPlayers } from "@/features/room-recovery/recovery-view";
import { recoveryOf } from "@/lib/room-recovery";

export function resultView(state: PublicGameState) {
  const winner = state.players.find(player => state.roundResult ? player.id === state.roundResult.winnerId : player.isWinner && winningReason(player.collection));
  const reason = winner ? winningReason(winner.collection) : null;
  const groups: { number: number; cards: PublicCard[] }[] = [];
  for (const card of winner?.collection ?? []) {
    if (!card.isRevealed || card.number === undefined || (reason === "sevens" && card.number !== 7)) continue;
    let group = groups.find(group => group.number === card.number);
    if (!group) { group = { number: card.number, cards: [] }; groups.push(group); }
    group.cards.push(card);
  }
  let blocker: string | null = null;
  const participants = participatingPlayers(state);
  const ready = (player: typeof state.players[number]) => !recoveryOf(player).returnRequested &&
    (recoveryOf(player).controller === "bot" || (player.isConnected && player.rematchReady));
  if (!state.roundResult || !winner || !reason) blocker = "The result is being confirmed. Please wait.";
  else if (participants.length < 2 || participants.length > 6) blocker = "A rematch requires two to six players.";
  else {
    for (const player of participants) {
      if (recoveryOf(player).returnRequested) { blocker = `Waiting for ${player.name} to return to their seat.`; break; }
      if (recoveryOf(player).controller === "bot") continue;
      if (!player.isConnected) { blocker = `${player.name} is disconnected.`; break; }
      if (!player.rematchReady) { blocker = `Waiting for ${player.name} to ready for rematch.`; break; }
    }
  }
  return {
    winner, reason, groups: groups.sort((a, b) => a.number - b.number), blocker,
    players: [...state.players].sort((a, b) => (b.wins ?? 0) - (a.wins ?? 0) || a.seat - b.seat),
    viewer: state.players.find(player => player.id === state.viewerId),
    participants,
    readyCount: participants.filter(ready).length,
  };
}
