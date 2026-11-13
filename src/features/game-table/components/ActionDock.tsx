export type TableTarget =
  | { kind: "player"; playerId: string; playerName: string }
  | { kind: "public"; cardId: string };

export type RevealChoice =
  | { kind: "player"; playerId: string; minMax: "min" | "max" }
  | { kind: "public"; cardId: string };

interface ActionDockProps {
  target: TableTarget | null;
  disabled: boolean;
  onReveal: (choice: RevealChoice) => void;
}

export function ActionDock({ target, disabled, onReveal }: ActionDockProps) {
  if (!target) return null;

  if (target.kind === "public") {
    return (
      <section aria-label="Reveal actions" data-action-dock>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onReveal({ kind: "public", cardId: target.cardId })}
        >
          Reveal selected public card
        </button>
      </section>
    );
  }

  return (
    <section aria-label={`Reveal from ${target.playerName}`} data-action-dock>
      <p>{target.playerName}</p>
      <div>
        <button
          type="button"
          disabled={disabled}
          aria-label={`Reveal ${target.playerName}'s lowest card`}
          onClick={() =>
            onReveal({
              kind: "player",
              playerId: target.playerId,
              minMax: "min",
            })
          }
        >
          Lowest
        </button>
        <button
          type="button"
          disabled={disabled}
          aria-label={`Reveal ${target.playerName}'s highest card`}
          onClick={() =>
            onReveal({
              kind: "player",
              playerId: target.playerId,
              minMax: "max",
            })
          }
        >
          Highest
        </button>
      </div>
    </section>
  );
}
