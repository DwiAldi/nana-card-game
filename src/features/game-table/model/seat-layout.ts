/**
 * Clockwise seat positions around the table, starting from the viewer's own
 * seat at the south edge.
 */
export type SeatPosition =
  | "south"
  | "south-west"
  | "west"
  | "north-west"
  | "north"
  | "north-east"
  | "east"
  | "south-east";

/** Minimum player shape a seat layout needs. */
export interface SeatLayoutPlayer {
  id: string;
  seat: number;
}

/** A player together with the table edge it is rendered on. */
export interface SeatPlacement<TPlayer extends SeatLayoutPlayer> {
  player: TPlayer;
  position: SeatPosition;
}

/**
 * Clockwise seat slots per supported player count. The south slot always
 * belongs to the viewer; the remaining slots follow in clockwise order.
 */
const POSITIONS_BY_COUNT: Record<number, readonly SeatPosition[]> = {
  2: ["south", "north"],
  3: ["south", "north-west", "north-east"],
  4: ["south", "west", "north", "east"],
  5: ["south", "south-west", "north-west", "north-east", "south-east"],
  6: [
    "south",
    "south-west",
    "north-west",
    "north",
    "north-east",
    "south-east",
  ],
};

/**
 * Maps players onto the table edges relative to the viewer: the viewer sits
 * at the south edge, everybody else follows in seat order.
 *
 * Returns an empty layout when the viewer is not at the table or when the
 * player count is not supported.
 */
export const createSeatLayout = <TPlayer extends SeatLayoutPlayer>(
  players: readonly TPlayer[],
  viewerId: string,
): SeatPlacement<TPlayer>[] => {
  const positions = POSITIONS_BY_COUNT[players.length];
  if (!positions) {
    return [];
  }

  const ordered = [...players].sort((left, right) => left.seat - right.seat);
  const viewerIndex = ordered.findIndex((player) => player.id === viewerId);
  if (viewerIndex === -1) {
    return [];
  }

  const rotated = [
    ...ordered.slice(viewerIndex),
    ...ordered.slice(0, viewerIndex),
  ];

  return rotated.map((player, index) => ({
    player,
    position: positions[index],
  }));
};
