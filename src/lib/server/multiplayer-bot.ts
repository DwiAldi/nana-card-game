import type { PublicGameState } from "@/types";

export type BotRevealIntent =
  | { type: "reveal-public"; cardId: string }
  | { type: "reveal-player"; targetPlayerId: string; minMax: "min" | "max" };

/** Snapshot-only reasoning: never accepts an authoritative room or remembers a reveal. */
export function chooseBotReveal(view: PublicGameState, randomIndex: (exclusiveMaximum: number) => number): BotRevealIntent | null {
  const viewer = view.players.find(player => player.id === view.viewerId);
  if (view.gameStage !== "stage:in-game" || view.gameSubStage !== "sub:playing" ||
      !viewer?.isPlaying || viewer.recovery?.controller !== "bot" || viewer.recovery.excluded) return null;

  const legal: BotRevealIntent[] = view.publicCards
    .filter(card => card.id !== "" && !card.isRevealed)
    .map(card => ({ type: "reveal-public", cardId: card.id }));
  const revealed = [...view.publicCards, ...view.players.flatMap(player => player.hand)]
    .filter(card => card.isRevealed);
  const matchingNumber = revealed[0]?.number;
  let preferred: BotRevealIntent | undefined;
  for (const player of view.players) {
    if (player.recovery?.excluded) continue;
    // The projection preserves the authoritative sorted hand order. Never sort
    // foreign hidden cards by value, or read their optional number property.
    const hidden = player.hand.filter(card => card.id !== "" && !card.isRevealed);
    const endpoints = hidden.length > 1
      ? [{ card: hidden[0], minMax: "min" as const }, { card: hidden[hidden.length - 1], minMax: "max" as const }]
      : hidden.length === 1 ? [{ card: hidden[0], minMax: "min" as const }] : [];
    for (const { card, minMax } of endpoints) {
      const intent: BotRevealIntent = { type: "reveal-player", targetPlayerId: player.id, minMax };
      legal.push(intent);
      if (player.id === view.viewerId && matchingNumber !== undefined && card.number === matchingNumber) preferred ??= intent;
    }
  }
  if (preferred) return preferred;
  if (legal.length === 0) return null;
  const index = randomIndex(legal.length);
  return Number.isSafeInteger(index) && index >= 0 && index < legal.length ? legal[index] : null;
}
