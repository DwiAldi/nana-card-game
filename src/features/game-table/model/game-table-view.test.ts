import { describe, expect, it } from "vitest";
import type { PublicGameState, PublicPlayer } from "@/types";
import { createMultiplayerTableView } from "./game-table-view";

const viewer: PublicPlayer = {
  id: "viewer",
  name: "Nana",
  seat: 1,
  isReady: false,
  isConnected: true,
  isHost: true,
  isWinner: false,
  isPlaying: true,
  hand: [{ id: "viewer-hidden", isRevealed: false, number: 11 }],
  collection: [],
};

const opponent: PublicPlayer = {
  id: "opponent",
  name: "Momo",
  seat: 2,
  isReady: true,
  isConnected: true,
  isHost: false,
  isWinner: false,
  isPlaying: false,
  hand: [{ id: "opponent-hidden", isRevealed: false }],
  collection: [],
};

const createState = (
  overrides: Partial<PublicGameState> = {},
): PublicGameState => ({
  gameId: "table-1",
  gameStage: "stage:in-game",
  gameSubStage: "sub:playing",
  timestamp: 1_700_000_000_000,
  viewerId: viewer.id,
  players: [viewer, opponent],
  publicCards: [],
  messages: [],
  ...overrides,
});

describe("createMultiplayerTableView", () => {
  it("only re-enables reveals after confirmed human handback; excluded seats never act", () => {
    const state = createState({ players: [{ ...viewer, recovery: { controller: "bot", controlRevision: 2, returnRequested: true, excluded: false } }, opponent] });
    expect(createMultiplayerTableView(state).canReveal).toBe(false);
    state.players[0].recovery!.controller = "human";
    expect(createMultiplayerTableView(state).canReveal).toBe(true);
    state.players[0].recovery!.excluded = true;
    expect(createMultiplayerTableView(state).canReveal).toBe(false);
  });
  it("derives the viewer's first reveal state", () => {
    const view = createMultiplayerTableView(createState());

    expect(view.status).toBe("playing");
    expect(view.viewer).toBe(viewer);
    expect(view.activePlayer).toBe(viewer);
    expect(view.activePlayerName).toBe("Nana");
    expect(view.isViewerTurn).toBe(true);
    expect(view.canReveal).toBe(true);
    expect(view.revealStep).toBe(1);
    expect(view.revealedCards).toEqual([]);
  });

  it("advances to step two for one revealed public seven", () => {
    const view = createMultiplayerTableView(
      createState({
        publicCards: [
          { id: "public-seven", isRevealed: true, number: 7 },
          { id: "public-hidden", isRevealed: false },
        ],
      }),
    );

    expect(view.revealStep).toBe(2);
    expect(view.revealedCards.map((card) => card.number)).toEqual([7]);
  });

  it("counts an actually revealed viewer card", () => {
    const players: PublicPlayer[] = [
      {
        ...viewer,
        hand: [
          { id: "viewer-known", isRevealed: false, number: 11 },
          { id: "viewer-seven", isRevealed: true, number: 7 },
        ],
      },
      opponent,
    ];

    const view = createMultiplayerTableView(createState({ players }));

    expect(view.revealedCards.map((card) => card.number)).toEqual([7]);
    expect(view.revealStep).toBe(2);
  });

  it("combines only revealed cards from every hand and public cards", () => {
    const players: PublicPlayer[] = [
      {
        ...viewer,
        hand: [
          { id: "viewer-three", isRevealed: true, number: 3 },
          { id: "viewer-hidden", isRevealed: false, number: 11 },
        ],
      },
      {
        ...opponent,
        hand: [{ id: "opponent-five", isRevealed: true, number: 5 }],
      },
    ];

    const view = createMultiplayerTableView(
      createState({
        players,
        publicCards: [
          { id: "public-seven", isRevealed: true, number: 7 },
          { id: "public-hidden", isRevealed: false },
        ],
      }),
    );

    expect(view.revealedCards.map((card) => card.number)).toEqual([3, 5, 7]);
    expect(view.revealStep).toBe(3);
  });

  it("disables revealing while settling", () => {
    const view = createMultiplayerTableView(
      createState({ gameSubStage: "sub:settling" }),
    );

    expect(view.status).toBe("settling");
    expect(view.canReveal).toBe(false);
  });

  it("keeps actions disabled for an incomplete in-game state", () => {
    const view = createMultiplayerTableView(
      createState({ gameSubStage: null }),
    );

    expect(view.status).toBe("playing");
    expect(view.canReveal).toBe(false);
  });

  it("disables viewer actions while an opponent is active", () => {
    const players: PublicPlayer[] = [
      { ...viewer, isPlaying: false },
      { ...opponent, isPlaying: true },
    ];

    const view = createMultiplayerTableView(createState({ players }));

    expect(view.activePlayer).toBe(players[1]);
    expect(view.isViewerTurn).toBe(false);
    expect(view.canReveal).toBe(false);
  });

  it.each([
    ["stage:lobby", "lobby"],
    ["stage:game-over", "game-over"],
  ] as const)("maps %s to the %s label", (gameStage, status) => {
    const view = createMultiplayerTableView(
      createState({ gameStage, gameSubStage: null, players: [] }),
    );

    expect(view.status).toBe(status);
    expect(view.activePlayerName).toBe("Waiting for players");
    expect(view.isViewerTurn).toBe(false);
    expect(view.canReveal).toBe(false);
  });
});
