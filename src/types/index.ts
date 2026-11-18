import type { RoundResult } from "@/lib/round-result";
import type { SeatRecovery } from "@/lib/room-recovery";
import type { SeatReaction } from "@/lib/reactions";
import type { RevealChoice, RevealTimerSeconds } from "@/lib/reveal-timer";

export type GameStagePrefix = `stage:${string}`;
export type SubStagePrefix = `sub:${string}`;

export interface ServerState {
  revealTimerSeconds?: RevealTimerSeconds;
  timerRevision?: number;
  revealChoice?: RevealChoice;
  recoveryInitializedAt?: number;
  revision?: number;
  botDueAt?: number;
  roundNumber?: number;
  roundResult?: RoundResult;
  gameId: string;
  gameStage: GameStagePrefix;
  gameSubStage?: SubStagePrefix | null;
  timestamp: number;
  players: Player[];
  cardDeck?: Card[];
  publicCards?: Card[];
  messages: Message[];
}

export interface Player {
  reaction?: SeatReaction;
  recovery?: SeatRecovery;
  wins?: number;
  rematchReady?: boolean;
  id: string;
  name: string;
  seat: number;
  /** Older persisted rooms may omit readiness and authenticated presence. */
  isReady?: boolean;
  lastSeenAt?: number;
  isHost?: boolean;
  isWinner?: boolean;
  isPlaying?: boolean;
  hand: Card[];
  collection: Card[];
}

export interface Card {
  id: string;
  number: number;
  isRevealed: boolean;
}

/**
 * Public card projection for networked play.
 *
 * Hidden cards expose their opaque id and remain `isRevealed: false`. A
 * viewer-owned hidden hand card may also carry its number as private
 * knowledge; hidden cards belonging to other players stay numberless.
 * Opaque ids are unrelated to card values, so a hidden card's value can never
 * be derived from its id.
 *
 * The projection is viewer-scoped: inside the viewer's own hand, hidden
 * cards carry their number (the owner may always see their own cards),
 * while every other player's hidden cards stay numberless.
 */
export type PublicCard =
  | { id: string; isRevealed: false; number?: number }
  | { id: string; isRevealed: true; number: number };

/** Card fields required by shared local/network rendering components. */
export interface DisplayCard {
  id: string;
  isRevealed: boolean;
  number?: number;
}

export interface PublicPlayer {
  reaction?: SeatReaction;
  recovery?: SeatRecovery;
  graceEndsAt?: number;
  wins?: number;
  rematchReady?: boolean;
  id: string;
  name: string;
  seat: number;
  isReady: boolean;
  isConnected: boolean;
  isHost: boolean;
  isWinner: boolean;
  isPlaying: boolean;
  /** The viewer's own hand carries numbers; other hands stay concealed. */
  hand: PublicCard[];
  collection: PublicCard[];
}

/**
 * The serialized game state sent to a browser. Contains no deck order, no
 * session material and no hidden card values of other players;
 * `viewerId` says whose view this projection belongs to.
 */
export interface PublicGameState {
  revealTimerSeconds?: RevealTimerSeconds;
  timerRevision?: number;
  revealChoice?: RevealChoice;
  revision?: number;
  serverNow?: number;
  roundNumber?: number;
  roundResult?: RoundResult;
  gameId: string;
  gameStage: GameStagePrefix;
  gameSubStage?: SubStagePrefix | null;
  timestamp: number;
  viewerId: string;
  players: PublicPlayer[];
  publicCards: PublicCard[];
  messages: Message[];
}

export type MultiplayerAction =
  | "set-reveal-timer"
  | "substitute-bot"
  | "request-control"
  | "remove-seat"
  | "start"
  | "ready"
  | "rematch-ready"
  | "rematch-start"
  | "reveal-public"
  | "reveal-player"
  | "chat";

export interface LocalPlayerInfo {
  id: string;
  name: string;
}

export interface Message {
  playerName: string;
  timestamp: number;
  content: string;
}
