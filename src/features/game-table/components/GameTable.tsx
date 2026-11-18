"use client";

import NanaCard from "@/components/NanaCard";
import type { MultiplayerAction, PublicCard, PublicGameState } from "@/types";
import { useMemo, useState, type ReactNode } from "react";
import { createMultiplayerTableView } from "../model/game-table-view";
import { createSeatLayout } from "../model/seat-layout";
import { ChallengeRibbon } from "./ChallengeRibbon";
import styles from "./game-table.module.css";
import { PlayerSeat, type MinMax } from "./PlayerSeat";
import { TurnHud } from "./TurnHud";
import { RevealCountdown } from "@/features/reveal-timer/RevealCountdown";
import { timerSecondsOf } from "@/lib/reveal-timer";
import timerStyles from "@/features/reveal-timer/reveal-timer.module.css";

interface GameTableProps {
  state: PublicGameState;
  actionPending: boolean;
  onAction: (action: MultiplayerAction, data?: unknown) => void;
  reactionControls?: ReactNode;
}

type RevealedCard = Extract<PublicCard, { isRevealed: true }>;

interface TablePresentationState {
  timestamp: number;
  canReveal: boolean;
  revealedCardSignature: string;
  challengeCards: RevealedCard[];
}

const reconcileChallengeCards = (
  previous: RevealedCard[],
  revealedCards: RevealedCard[],
) => {
  if (revealedCards.length === 0) return [];

  const currentById = new Map(
    revealedCards.map((card) => [card.id, card] as const),
  );
  const retained = previous
    .filter((card) => currentById.has(card.id))
    .map((card) => currentById.get(card.id) as RevealedCard);
  const retainedIds = new Set(retained.map((card) => card.id));
  const newlyRevealed = revealedCards.filter(
    (card) => !retainedIds.has(card.id),
  );

  return [...retained, ...newlyRevealed].slice(0, 3);
};

export function GameTable({ state, actionPending, onAction, reactionControls }: GameTableProps) {
  const view = useMemo(() => createMultiplayerTableView(state), [state]);
  const seats = useMemo(
    () => createSeatLayout(state.players, state.viewerId),
    [state.players, state.viewerId],
  );
  const [presentation, setPresentation] = useState<TablePresentationState>(
    () => ({
      timestamp: state.timestamp,
      canReveal: view.canReveal,
      revealedCardSignature: view.revealedCards.map((card) => card.id).join(","),
      challengeCards: view.revealedCards,
    }),
  );

  const revealedCardSignature = view.revealedCards
    .map((card) => card.id)
    .join(",");
  let currentPresentation = presentation;
  if (
    presentation.timestamp !== state.timestamp ||
    presentation.canReveal !== view.canReveal ||
    presentation.revealedCardSignature !== revealedCardSignature
  ) {
    const timestampChanged = presentation.timestamp !== state.timestamp;
    const revealedCardsChanged =
      presentation.revealedCardSignature !== revealedCardSignature;
    currentPresentation = {
      timestamp: state.timestamp,
      canReveal: view.canReveal,
      revealedCardSignature,
      challengeCards:
        timestampChanged || revealedCardsChanged
          ? reconcileChallengeCards(
              presentation.challengeCards,
              view.revealedCards,
            )
          : presentation.challengeCards,
    };
    setPresentation(currentPresentation);
  }

  const { challengeCards } = currentPresentation;
  const canReveal = view.canReveal && !actionPending;

  const revealFromPlayer = (playerId: string, minMax: MinMax) =>
    onAction("reveal-player", { targetPlayerId: playerId, minMax });

  const viewerSeat = seats.find((seat) => seat.player.id === state.viewerId);
  const opponentSeats = seats.filter(
    (seat) => seat.player.id !== state.viewerId,
  );

  return (
    <main className={styles.table} aria-label="NANA game table" tabIndex={-1}>
      <div className={styles.turnBar}>
        <TurnHud
          activePlayerName={view.activePlayerName}
          isViewerTurn={view.isViewerTurn}
          revealStep={view.revealStep}
          status={view.status}
        />
      </div>

      <div className={styles.board} data-player-count={state.players.length}>
        <div className={styles.opponents} aria-label="Other players">
          {opponentSeats.map(({ player, position }) => (
            <PlayerSeat
              key={player.id}
              player={player}
              countdown={<RevealCountdown state={state} playerId={player.id} />}
              position={position}
              isViewer={false}
              canReveal={canReveal}
              revealPending={actionPending}
              onReveal={(minMax) => revealFromPlayer(player.id, minMax)}
            />
          ))}
        </div>

        <section className={styles.center} aria-label="Public cards">
          <ChallengeRibbon cards={challengeCards} status={view.status} />

          <div className={styles.publicCards} aria-label="Public cards">
            {state.publicCards.map((card, index) =>
              card.id ? (
                <NanaCard
                  key={card.id}
                  cardId={card.id}
                  number={card.number}
                  isRevealed={card.isRevealed}
                  interactive={!card.isRevealed}
                  disabled={!canReveal}
                  label={
                    card.isRevealed
                      ? `Public card ${card.number}`
                      : `Reveal public card ${index + 1}`
                  }
                  onClick={(cardId) =>
                    onAction("reveal-public", { cardId })
                  }
                  w="clamp(52px, 7vw, 82px)"
                  h="clamp(80px, 10.7vw, 126px)"
                />
              ) : (
                <span
                  className={styles.emptyCard}
                  aria-hidden="true"
                  key={`empty-${index}`}
                />
              ),
            )}
          </div>
        </section>

        <div className={styles.viewerDock}>
          {viewerSeat ? (
            <PlayerSeat
              player={viewerSeat.player}
              countdown={<RevealCountdown state={state} playerId={viewerSeat.player.id} />}
              timerSummary={<p className={timerStyles.summary}>Time per reveal · {timerSecondsOf(state) === 0 ? "Off" : `${timerSecondsOf(state)} seconds`}</p>}
              position={viewerSeat.position}
              isViewer
              canReveal={canReveal}
              revealPending={actionPending}
              onReveal={(minMax) =>
                revealFromPlayer(viewerSeat.player.id, minMax)
              }
              reactionControls={reactionControls}
            />
          ) : (
            <p className={styles.waiting}>Waiting for players</p>
          )}
        </div>
      </div>
    </main>
  );
}
