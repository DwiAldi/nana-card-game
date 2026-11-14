import { describe, expect, it } from "vitest";
import type { PublicGameState } from "@/types";
import { getLobbySeats, initials, lobbyDeal, publicStartBlocker } from "./lobby-view";

const state: PublicGameState = {
  gameId: "room1234", gameStage: "stage:lobby", gameSubStage: null,
  timestamp: 1000, viewerId: "host", publicCards: [], messages: [],
  players: [
    { id: "host", name: "Aldi", seat: 1, isHost: true, isReady: false,
      isConnected: true, isPlaying: false, isWinner: false, hand: [], collection: [] },
    { id: "guest", name: "Maya", seat: 3, isHost: false, isReady: false,
      isConnected: true, isPlaying: false, isWinner: false, hand: [], collection: [] },
  ],
};

describe("lobby view", () => {
  it("maps players to stable slots rather than compacting their seat numbers", () => {
    expect(getLobbySeats(state.players).map((player) => player?.name ?? null))
      .toEqual(["Aldi", null, "Maya", null, null, null]);
  });

  it("derives deal counts from real game rules", () => {
    expect(lobbyDeal(1)).toBeNull();
    expect(lobbyDeal(3)).toEqual({ handNumber: 8, publicNumber: 9 });
    expect(lobbyDeal(6)).toEqual({ handNumber: 5, publicNumber: 6 });
  });

  it("derives blockers from confirmed guest flags", () => {
    expect(publicStartBlocker(state)).toBe("Waiting for Maya to ready up.");
    const ready = { ...state, players: state.players.map((player) =>
      player.id === "guest" ? { ...player, isReady: true } : player) };
    expect(publicStartBlocker(ready)).toBeNull();
    expect(publicStartBlocker({ ...ready, players: ready.players.map((player) =>
      player.id === "guest" ? { ...player, isConnected: false } : player) }))
      .toBe("Maya is disconnected.");
  });

  it("creates compact initials without inserting user text as markup", () => {
    expect(initials("  maya   yu ")).toBe("MY");
    expect(initials("Éloïse")).toBe("É");
  });
});
