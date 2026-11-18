import NanaCard from "@/components/NanaCard";
import { RecoveryBadge } from "@/features/room-recovery/RecoveryBadge";
import { ReactionBubble } from "@/features/reactions/ReactionBubble";
import type { PublicCard, PublicPlayer } from "@/types";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { layoutHand } from "../model/hand-layout";
import type { SeatPosition } from "../model/seat-layout";
import styles from "./game-table.module.css";

export type MinMax = "min" | "max";

interface PlayerSeatProps {
  player: PublicPlayer;
  position: SeatPosition;
  isViewer: boolean;
  /** The viewer may reveal right now: their turn, playing, nothing pending. */
  canReveal: boolean;
  /** A reveal is in flight; the controls stay visible but inert. */
  revealPending: boolean;
  onReveal: (minMax: MinMax) => void;
  reactionControls?: ReactNode;
  countdown?: ReactNode;
  timerSummary?: ReactNode;
}

/**
 * Groups collected cards by number.
 *
 * A collection is public knowledge: the three cards of a set are visible to
 * every player, and their numbers are what opponents reason about when they
 * track which sum-7 links are forming.
 */
const groupCollectedCards = (cards: PublicCard[]) => {
  const groups: { number: number; cards: PublicCard[] }[] = [];
  for (const card of cards) {
    if (card.number === undefined) continue;
    const existing = groups.find((group) => group.number === card.number);
    if (existing) existing.cards.push(card);
    else groups.push({ number: card.number, cards: [card] });
  }
  return groups;
};

export function PlayerSeat({
  player,
  position,
  isViewer,
  canReveal,
  revealPending,
  onReveal,
  reactionControls,
  countdown,
  timerSummary,
}: PlayerSeatProps) {
  const hand = player.hand.filter((card) => card.id !== "");
  const collected = player.collection.filter((card) => card.id !== "");
  const setGroups = groupCollectedCards(collected);
  const setCount = Math.floor(collected.length / 3);

  // Hands are dealt in ascending order and keep that order as cards are
  // revealed, so the first hidden card really is the hand's lowest and the
  // last hidden card really is its highest. Those two end cards are the
  // reveal controls; every card between them is display only.
  const hidden = hand.filter((card) => !card.isRevealed);
  const lowestId = hidden[0]?.id;
  const highestId = hidden.length > 1 ? hidden[hidden.length - 1].id : undefined;
  const soleCard = hidden.length === 1;
  const canRevealHand = canReveal && hidden.length > 0;
  const handElement = useRef<HTMLDivElement>(null);
  const [handWidth, setHandWidth] = useState(0);
  useEffect(() => {
    const element = handElement.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setHandWidth(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const layout = handWidth > 0 ? layoutHand(hand.length, handWidth,
    hand.flatMap((card, index) => card.id === lowestId || card.id === highestId ? [index] : [])) : null;
  const cardPosition = (index: number): CSSProperties | undefined => layout ? {
    left: layout.positions[index].left + 6,
    top: layout.positions[index].top + 6,
  } : undefined;

  const cardLabel = (card: PublicCard) => {
    const face = isViewer || card.isRevealed;
    if (!face) return `Hidden ${player.name} card`;
    return isViewer
      ? `Your card ${card.number}`
      : `${player.name}'s revealed card ${card.number}`;
  };

  return (
    <section
      data-player-seat
      data-position={position}
      data-viewer={isViewer || undefined}
      data-active={player.isPlaying || undefined}
      aria-labelledby={`player-${player.id}`}
    >
      <header>
        <div>
          <h2 id={`player-${player.id}`}>
            {player.name}
            {isViewer ? " (You)" : ""}
            {player.isHost ? " · Host" : ""}
          </h2>
          <ReactionBubble player={player} />
          <RecoveryBadge player={player} />
          {player.isPlaying && <p>Active turn</p>}
          {countdown}
        </div>
        <p className="nana-numeric">
          {setCount} {setCount === 1 ? "set" : "sets"} · {hand.length} in hand
        </p>
      </header>

      {setGroups.length > 0 && (
        <div
          className={styles.sets}
          role="group"
          aria-label={`${player.name}'s collected sets`}
        >
          <span className={styles.setsTitle}>Collected sets</span>
          {setGroups.map((group) => (
            <div
              className={styles.setGroup}
              key={group.number}
              role="group"
              aria-label={`Set of ${group.number}s`}
            >
              {group.cards.map((card) => (
                <span className={styles.setCard} key={card.id}>
                  <NanaCard
                    cardId={card.id}
                    number={card.number}
                    isRevealed
                    interactive={false}
                    label={`Collected card ${card.number}`}
                    onClick={() => undefined}
                    w="100%"
                    h="100%"
                  />
                </span>
              ))}
              <span className={styles.setValue}>{group.number} × 3</span>
            </div>
          ))}
        </div>
      )}

      <div
        className={styles.hand}
        ref={handElement}
        aria-label={`${player.name}'s hand`}
        data-player-hand
        data-measured={layout ? "true" : undefined}
        style={{ "--hand-count": hand.length, ...(layout ? { height: layout.height + 12 } : {}) } as CSSProperties}
      >
        {hand.map((card, index) => {
          const showFace = isViewer || card.isRevealed;
          const isLow = canRevealHand && card.id === lowestId;
          const isHigh = canRevealHand && card.id === highestId;
          const cue = soleCard ? "last" : isLow ? "low" : "high";

          if (isLow || isHigh) {
            const minMax: MinMax = isLow ? "min" : "max";
            const name = soleCard
              ? `${player.name}'s last hidden card`
              : `${player.name}'s ${minMax === "min" ? "lowest" : "highest"} card`;

            return (
              <span className={styles.handCard} key={card.id} style={cardPosition(index)}>
                <NanaCard
                  cardId={card.id}
                  number={card.number}
                  isRevealed={showFace}
                  interactive
                  disabled={revealPending}
                  label={`Reveal ${name}`}
                  onClick={() => onReveal(minMax)}
                  w="100%"
                  h="100%"
                />
                <span className={styles.cardCue} aria-hidden="true">
                  {cue}
                </span>
              </span>
            );
          }

          return (
            <span className={styles.handCard} key={card.id} style={cardPosition(index)}>
              <NanaCard
                cardId={card.id}
                number={card.number}
                isRevealed={showFace}
                interactive={false}
                label={cardLabel(card)}
                onClick={() => undefined}
                w="100%"
                h="100%"
              />
            </span>
          );
        })}
      </div>
      {reactionControls}
      {timerSummary}
    </section>
  );
}
