import type { TableStatus } from "../model/game-table-view";

interface ChallengeCard {
  id: string;
  number: number;
}

interface ChallengeRibbonProps {
  cards: ChallengeCard[];
  status: TableStatus;
}

export function ChallengeRibbon({ cards, status }: ChallengeRibbonProps) {
  return (
    <section aria-labelledby="challenge-title" data-status={status}>
      <h2 id="challenge-title">Build a set of three</h2>
      <p>
        {status === "settling"
          ? "Checking the challenge…"
          : `${cards.length} of 3 revealed`}
      </p>
      <ol aria-label="Current challenge cards">
        {Array.from({ length: 3 }, (_, index) => {
          const card = cards[index];

          return (
            <li
              data-testid="challenge-slot"
              key={card?.id ?? `empty-${index}`}
              aria-label={card ? `Card ${card.number}` : `Empty slot ${index + 1}`}
            >
              {card?.number ?? ""}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
