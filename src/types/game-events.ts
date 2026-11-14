/** Only public facts: never include a deck or unrevealed hand values. */
export type GameEventData =
  | { type: "deal"; actorPlayerId: string }
  // An absent targetPlayerId means the public-card area, not a hidden owner.
  | { type: "reveal"; actorPlayerId: string; cardId: string; number: number; targetPlayerId?: string }
  | { type: "set-collected"; actorPlayerId: string; number: number; cardIds: string[] }
  | { type: "challenge-failed"; actorPlayerId: string }
  | { type: "turn-changed"; playerId: string }
  | { type: "game-ended"; winnerPlayerId: string };

export type GameEvent = GameEventData & {
  sequence: number;
  turn: number;
  timestamp: number;
};

export interface GameHistory {
  /** Last allocated key, not the retained window's length. */
  sequence: number;
  /** Recorded turn counter; legacy rooms begin counting at their next boundary. */
  turn: number;
  /** Oldest first, bounded to the most recent 100 events. */
  events: GameEvent[];
}
