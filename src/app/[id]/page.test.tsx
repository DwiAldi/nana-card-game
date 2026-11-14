// @vitest-environment happy-dom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicGameState } from "@/types";
import GameRoomPage from "./page";
import { gameApi } from "@/lib/client-api";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  useParams: () => ({ id: "room1234" }),
}));
vi.mock("@/lib/client-api", () => ({
  gameApi: { poll: vi.fn(), ready: vi.fn(), start: vi.fn() },
  GameApiError: class extends Error {},
}));
vi.mock("@/components/GameMain", () => ({ default: () => <div>Game table rendered</div> }));
vi.mock("@/components/GameRuleButton", () => ({ default: () => null }));
vi.mock("@/components/FullScreenButton", () => ({ default: () => null }));
vi.mock("@/components/VolumeButton", () => ({ default: () => null }));

const lobby: PublicGameState = {
  gameId: "room1234", viewerId: "host", gameStage: "stage:lobby", gameSubStage: null,
  timestamp: 1000, publicCards: [], messages: [], players: [
    { id: "host", seat: 1, name: "Aldi", isHost: true, isReady: false,
      isConnected: true, isWinner: false, isPlaying: false, hand: [], collection: [] },
  ],
};

describe("room stage presentation", () => {
  beforeEach(() => { push.mockClear(); vi.mocked(gameApi.poll).mockReset().mockResolvedValue(lobby); });

  it("shows the waiting room, not the game table, while server stage is lobby", async () => {
    render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>);
    expect(await screen.findByRole("main", { name: "NANA waiting room" })).toBeDefined();
    expect(screen.queryByText("Game table rendered")).toBeNull();
  });

  it("keeps a retrying screen instead of navigating home on a transient poll failure", async () => {
    vi.mocked(gameApi.poll).mockRejectedValueOnce(new Error("temporary network failure"));
    render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>);
    expect(await screen.findByText("Connection interrupted. Retrying room updates…")).toBeDefined();
    expect(push).not.toHaveBeenCalled();
  });

  it("sends a guest Ready request through the authenticated API", async () => {
    const guestState = { ...lobby, viewerId: "guest", players: [
      ...lobby.players, { ...lobby.players[0], id: "guest", seat: 2, name: "Maya",
        isHost: false, isReady: false },
    ] };
    vi.mocked(gameApi.poll).mockResolvedValue(guestState);
    vi.mocked(gameApi.ready).mockResolvedValue({ ...guestState, players: guestState.players.map(
      (player) => player.id === "guest" ? { ...player, isReady: true } : player,
    ) });
    render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "Ready" }));
    await waitFor(() => expect(gameApi.ready).toHaveBeenCalledWith("room1234", true));
    expect(await screen.findByText("Ready · Connected")).toBeDefined();
  });
});
