import type {
  Card,
  PublicCard,
  PublicGameState,
  PublicPlayer,
  ServerState,
} from "@/types";
import { isConnected, presenceBaseline } from "./lobby-state";
import { reconnectGraceEndsAt, recoveryOf } from "@/lib/room-recovery";
import { timerRevisionOf, timerSecondsOf } from "@/lib/reveal-timer";

/**
 * Public-state serialization.
 *
 * Converts the internal server state into the projection the browser is
 * allowed to see. This module is the only place server state crosses the
 * trust boundary, and it works by whitelisting: nothing is copied unless it
 * is explicitly mapped below, so session material, deck order and hidden
 * card values can never leak into a response.
 *
 * Rules:
 * - A publicly revealed card carries its number with `isRevealed: true`.
 *   Hidden cards remain `isRevealed: false`; only the viewer's own hidden
 *   hand cards may also carry a privately visible number.
 * - The projection is viewer-scoped: the player whose id equals `viewerId`
 *   sees their own hand with real numbers, because a player may always look
 *   at their own cards. Every other player's hand stays concealed, so one
 *   player's view never reveals another player's hand.
 * - Collected cards are public knowledge and serialize as visible even
 *   after a conceal pass.
 * - Removed public cards keep a stable empty slot (`id: ""`) so table
 *   positions do not jump; the empty slot never carries a number.
 */

/**
 * Serializes a single card.
 *
 * `revealNumber` is set for the viewer's own hand only: the owner of a card
 * may always see its value, but the card's actual `isRevealed` state is
 * preserved. Any other hidden card exposes nothing but its opaque id.
 */
function toPublicCard(card: Card, revealNumber = false): PublicCard {
  if (card.id === "") {
    // Stable empty slot for a removed card; never carries a value.
    return { id: "", isRevealed: false };
  }
  if (card.isRevealed) {
    return { id: card.id, isRevealed: true, number: card.number };
  }
  if (revealNumber) {
    return { id: card.id, isRevealed: false, number: card.number };
  }
  return { id: card.id, isRevealed: false };
}

function toCollectedCard(card: Card): PublicCard {
  return { id: card.id, isRevealed: true, number: card.number };
}

function toPublicPlayer(
  player: ServerState["players"][number],
  viewerId: string,
  initializedAt: number | undefined,
  now: number,
): PublicPlayer {
  const isViewer = player.id === viewerId;
  const recovery = recoveryOf(player);
  const connected = isConnected(player, now, initializedAt);
  const reaction = player.reaction;
  return {
    id: player.id,
    wins: player.wins ?? 0,
    rematchReady: player.rematchReady === true,
    name: player.name,
    seat: player.seat,
    recovery,
    ...(reaction && reaction.expiresAt > now && connected &&
      recovery.controller === "human" && !recovery.excluded ? { reaction: {
        id: reaction.id, kind: reaction.kind, expiresAt: reaction.expiresAt,
      } } : {}),
    graceEndsAt: reconnectGraceEndsAt(presenceBaseline(player, initializedAt)),
    isReady: player.isReady === true,
    isConnected: connected,
    isHost: player.isHost === true,
    isWinner: player.isWinner === true,
    isPlaying: player.isPlaying === true,
    hand: (player.hand ?? []).map((card) => toPublicCard(card, isViewer)),
    collection: (player.collection ?? []).map((card) => toCollectedCard(card)),
  };
}

export function toPublicState(
  state: ServerState,
  viewerId: string,
  now: number = Date.now(),
): PublicGameState {
  return {
    gameId: state.gameId,
    revealTimerSeconds: timerSecondsOf(state),
    timerRevision: timerRevisionOf(state),
    ...(state.revealChoice ? { revealChoice: {
      id: state.revealChoice.id,
      playerId: state.revealChoice.playerId,
      roundNumber: state.revealChoice.roundNumber,
      controlRevision: state.revealChoice.controlRevision,
      expiresAt: state.revealChoice.expiresAt,
      startedByTimeout: state.revealChoice.startedByTimeout,
    } } : {}),
    gameStage: state.gameStage,
    gameSubStage: state.gameSubStage ?? null,
    timestamp: state.timestamp,
    revision: state.revision ?? 0,
    serverNow: now,
    roundNumber: state.roundNumber ?? 1,
    ...(state.roundResult ? { roundResult: {
      roundNumber: state.roundResult.roundNumber,
      winnerId: state.roundResult.winnerId,
      reason: state.roundResult.reason,
    } } : {}),
    viewerId,
    players: state.players.map((player) =>
      toPublicPlayer(player, viewerId, state.recoveryInitializedAt, now)),
    publicCards: (state.publicCards ?? []).map((card) => toPublicCard(card)),
    messages: state.messages.map((message) => ({
      playerName: message.playerName,
      content: message.content,
      timestamp: message.timestamp,
    })),
  };
}
