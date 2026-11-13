import type { TableStatus } from "../model/game-table-view";

interface TurnHudProps {
  activePlayerName: string;
  isViewerTurn: boolean;
  revealStep: 1 | 2 | 3;
  status: TableStatus;
}

export function TurnHud({
  activePlayerName,
  isViewerTurn,
  revealStep,
  status,
}: TurnHudProps) {
  const message =
    status === "lobby"
      ? "Waiting for the host to start"
      : status === "game-over"
        ? "Game over"
        : status === "settling"
          ? "Checking the challenge…"
          : isViewerTurn
            ? `Your turn · Reveal ${revealStep} of 3`
            : `${activePlayerName}'s turn · Reveal ${revealStep} of 3`;

  return (
    <section aria-label="Turn status" data-status={status}>
      <p role="status" aria-live="polite" aria-atomic="true">
        {message}
      </p>
    </section>
  );
}
