"use client";

import NanaCard from "@/components/NanaCard";
import type { MultiplayerAction, PublicCard, PublicGameState } from "@/types";
import { useMemo, useState } from "react";
import { createMultiplayerTableView } from "../model/game-table-view";
import { createSeatLayout } from "../model/seat-layout";
import { ActionDock, type RevealChoice, type TableTarget } from "./ActionDock";
import { ChallengeRibbon } from "./ChallengeRibbon";
import styles from "./game-table.module.css";
import { PlayerSeat } from "./PlayerSeat";
import { TurnHud } from "./TurnHud";

interface GameTableProps {
  state: PublicGameState;
  actionPending: boolean;
  onAction: (action: MultiplayerAction, data?: unknown) => void;
}

type RevealedCard = Extract<PublicCard, { isRevealed: true }>;

interface TablePresentationState {
  timestamp: number;
  canReveal: boolean;
  revealedCardSignature: string;
  target: TableTarget | null;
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

export function GameTable({ state, actionPending, onAction }: GameTableProps) {
  const view = useMemo(() => createMultiplayerTableView(state), [state]);
  const seats = useMemo(
    () => createSeatLayout(state.players, state.viewerId),
    [state.players, state.viewerId],
  );
  const [presentation, setPresentation] = useState<TablePresentationState>(() => ({
    timestamp: state.timestamp,
    canReveal: view.canReveal,
    revealedCardSignature: view.revealedCards.map((card) => card.id).join(","),
    target: null,
    challengeCards: view.revealedCards,
  }));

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
      target:
        timestampChanged || revealedCardsChanged || !view.canReveal
          ? null
          : presentation.target,
      challengeCards: timestampChanged || revealedCardsChanged
        ? reconcileChallengeCards(
            presentation.challengeCards,
            view.revealedCards,
          )
        : presentation.challengeCards,
    };
    setPresentation(currentPresentation);
  }

  const { target, challengeCards } = currentPresentation;
  const setTarget = (nextTarget: TableTarget) =>
    setPresentation((current) => ({ ...current, target: nextTarget }));

  const reveal = (choice: RevealChoice) => {
    if (choice.kind === "public") {
      onAction("reveal-public", { cardId: choice.cardId });
      return;
    }

    onAction("reveal-player", {
      targetPlayerId: choice.playerId,
      minMax: choice.minMax,
    });
  };

  const viewerSeat = seats.find((seat) => seat.player.id === state.viewerId);
  const opponentSeats = seats.filter((seat) => seat.player.id !== state.viewerId);
  const canChooseTarget = view.canReveal && !actionPending;

  return (
    <main className={styles.table} aria-label="NANA game table">
      <div className={styles.turnBar}>
        <TurnHud
          activePlayerName={view.activePlayerName}
          isViewerTurn={view.isViewerTurn}
          revealStep={view.revealStep}
          status={view.status}
        />
      </div>

      <div
        className={styles.board}
        data-player-count={state.players.length}
      >
        <div className={styles.opponents} aria-label="Other players">
          {opponentSeats.map(({ player, position }) => (
            <PlayerSeat
              key={player.id}
              player={player}
              position={position}
              isViewer={false}
              canSelect={
                canChooseTarget &&
                player.hand.some((card) => card.id !== "" && !card.isRevealed)
              }
              selected={target?.kind === "player" && target.playerId === player.id}
              onSelect={(selectedPlayer) =>
                setTarget({
                  kind: "player",
                  playerId: selectedPlayer.id,
                  playerName: selectedPlayer.name,
                })
              }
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
                  selected={target?.kind === "public" && target.cardId === card.id}
                  disabled={!canChooseTarget}
                  label={
                    card.isRevealed
                      ? `Public card ${card.number}`
                      : `Select hidden public card ${index + 1}`
                  }
                  onClick={() =>
                    setTarget({ kind: "public", cardId: card.id })
                  }
                  w="clamp(52px, 7vw, 82px)"
                  h="clamp(69px, 9.33vw, 109px)"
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
          <div className={styles.actionArea}>
            <ActionDock
              target={target}
              disabled={!view.canReveal || actionPending}
              onReveal={reveal}
            />
          </div>

          {viewerSeat ? (
            <PlayerSeat
              player={viewerSeat.player}
              position={viewerSeat.position}
              isViewer
              canSelect={
                canChooseTarget &&
                viewerSeat.player.hand.some(
                  (card) => card.id !== "" && !card.isRevealed,
                )
              }
              selected={
                target?.kind === "player" &&
                target.playerId === viewerSeat.player.id
              }
              onSelect={(selectedPlayer) =>
                setTarget({
                  kind: "player",
                  playerId: selectedPlayer.id,
                  playerName: selectedPlayer.name,
                })
              }
            />
          ) : (
            <p className={styles.waiting}>Waiting for players</p>
          )}
        </div>
      </div>
    </main>
  );
}
