import { describe, expect, it } from "vitest";
import {
  createSeatLayout,
  type SeatLayoutPlayer,
  type SeatPosition,
} from "./seat-layout";

interface TestPlayer extends SeatLayoutPlayer {
  name: string;
}

const createPlayers = (count: number): TestPlayer[] =>
  Array.from({ length: count }, (_, index) => ({
    id: `player-${index + 1}`,
    name: `Player ${index + 1}`,
    seat: index + 1,
  }));

/** Reorders the given players without changing their seats. */
const reorder = (players: TestPlayer[], order: number[]): TestPlayer[] =>
  order.map((index) => players[index]);

const positionsOf = (layout: { position: SeatPosition }[]) =>
  layout.map((entry) => entry.position);

const idsOf = (layout: { player: SeatLayoutPlayer }[]) =>
  layout.map((entry) => entry.player.id);

describe("SeatPosition", () => {
  it("covers exactly the eight table edges", () => {
    // The Record type makes an extra or missing union member a type error.
    const positions: Record<SeatPosition, true> = {
      south: true,
      "south-west": true,
      west: true,
      "north-west": true,
      north: true,
      "north-east": true,
      east: true,
      "south-east": true,
    };

    expect(Object.keys(positions)).toHaveLength(8);
  });
});

describe("createSeatLayout", () => {
  it.each([
    [2, ["south", "north"]],
    [3, ["south", "north-west", "north-east"]],
    [4, ["south", "west", "north", "east"]],
    [5, ["south", "south-west", "north-west", "north-east", "south-east"]],
    [
      6,
      [
        "south",
        "south-west",
        "north-west",
        "north",
        "north-east",
        "south-east",
      ],
    ],
  ] as const)("maps %i players onto the table edges", (count, expected) => {
    const players = createPlayers(count);

    const layout = createSeatLayout(players, "player-1");

    expect(positionsOf(layout)).toEqual([...expected]);
    expect(idsOf(layout)).toEqual(players.map((player) => player.id));
  });

  it("rotates the layout so the viewer sits at the south seat", () => {
    const players = createPlayers(4);

    const layout = createSeatLayout(players, "player-3");

    expect(idsOf(layout)).toEqual(["player-3", "player-4", "player-1", "player-2"]);
    expect(positionsOf(layout)).toEqual([
      "south",
      "west",
      "north",
      "east",
    ]);
  });

  it("sorts players by seat before rotating", () => {
    const players = reorder(createPlayers(4), [2, 0, 3, 1]);

    const layout = createSeatLayout(players, "player-1");

    expect(idsOf(layout)).toEqual([
      "player-1",
      "player-2",
      "player-3",
      "player-4",
    ]);
    expect(positionsOf(layout)).toEqual([
      "south",
      "west",
      "north",
      "east",
    ]);
  });

  it("rotates a shuffled seat order around the viewer", () => {
    const players = reorder(createPlayers(4), [2, 0, 3, 1]);

    const layout = createSeatLayout(players, "player-3");

    expect(idsOf(layout)).toEqual([
      "player-3",
      "player-4",
      "player-1",
      "player-2",
    ]);
  });

  it("keeps the original player objects and array order untouched", () => {
    const players = createPlayers(4);
    const originalOrder = [...players];

    const layout = createSeatLayout(players, "player-1");

    expect(layout[0]?.player).toBe(players[0]);
    expect(layout[0]?.player.name).toBe("Player 1");
    expect(players).toEqual(originalOrder);
  });

  it("returns an empty layout when the viewer is not at the table", () => {
    const players = createPlayers(4);

    expect(createSeatLayout(players, "spectator")).toEqual([]);
  });

  it.each([1, 7])(
    "returns an empty layout for an unsupported player count of %i",
    (count) => {
      const players = createPlayers(count);

      expect(createSeatLayout(players, "player-1")).toEqual([]);
    },
  );

  it("returns an empty layout when there are no players", () => {
    expect(createSeatLayout([], "player-1")).toEqual([]);
  });
});
