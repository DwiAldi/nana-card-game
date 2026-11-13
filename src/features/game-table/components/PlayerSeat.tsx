import NanaCard from "@/components/NanaCard";
import type { PublicPlayer } from "@/types";
import type { SeatPosition } from "../model/seat-layout";

interface PlayerSeatProps {
  player: PublicPlayer;
  position: SeatPosition;
  isViewer: boolean;
  canSelect: boolean;
  selected: boolean;
  onSelect: (player: PublicPlayer) => void;
}

export function PlayerSeat({
  player,
  position,
  isViewer,
  canSelect,
  selected,
  onSelect,
}: PlayerSeatProps) {
  const hand = player.hand.filter((card) => card.id !== "");
  const collectedCards = player.collection.filter((card) => card.id !== "");
  const setCount = Math.floor(collectedCards.length / 3);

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
          </h2>
          {player.isPlaying && <p>Active turn</p>}
        </div>
        <p className="nana-numeric">
          {setCount} {setCount === 1 ? "set" : "sets"} · {hand.length} cards
        </p>
      </header>

      <div aria-label={`${player.name}'s hand`} data-player-hand>
        {hand.map((card) => {
          const showFace = isViewer || card.isRevealed;
          const label = showFace
            ? isViewer
              ? `Your card ${card.number}`
              : `${player.name}'s revealed card ${card.number}`
            : `Hidden ${player.name} card`;

          return (
            <NanaCard
              key={card.id}
              cardId={card.id}
              number={card.number}
              isRevealed={showFace}
              interactive={false}
              label={label}
              onClick={() => undefined}
              w="clamp(42px, 6vw, 64px)"
              h="clamp(56px, 8vw, 86px)"
            />
          );
        })}
      </div>

      <button
        type="button"
        aria-label={`Select ${player.name}`}
        aria-pressed={selected}
        disabled={!canSelect}
        onClick={() => onSelect(player)}
      >
        {selected ? "Selected" : `Choose ${player.name}`}
      </button>
    </section>
  );
}
