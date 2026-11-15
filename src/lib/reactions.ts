/** Fixed social vocabulary; safe to share with the browser. */
export const REACTION_DURATION_MS = 3000;

export const REACTIONS = {
  nice: { emoji: "👏", caption: "Nice one!" },
  laugh: { emoji: "😂", caption: "Haha" },
  wow: { emoji: "😮", caption: "Wow!" },
  think: { emoji: "🤔", caption: "Thinking…" },
  oops: { emoji: "😅", caption: "Oops" },
  love: { emoji: "❤️", caption: "Love it" },
} as const;

export type ReactionKind = keyof typeof REACTIONS;

export interface SeatReaction {
  id: string;
  kind: ReactionKind;
  expiresAt: number;
}

export function isReactionKind(value: unknown): value is ReactionKind {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(REACTIONS, value);
}
