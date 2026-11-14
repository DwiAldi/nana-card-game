// @vitest-environment happy-dom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicGameState, MultiplayerAction } from "@/types";
import GameRoomPage from "./page";
import { gameApi } from "@/lib/client-api";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  useParams: () => ({ id: "room1234" }),
}));
vi.mock("@/lib/client-api", () => ({
  gameApi: { poll: vi.fn(), ready: vi.fn(), start: vi.fn(), rematchReady: vi.fn(), startRematch: vi.fn() },
  GameApiError: class extends Error {},
}));
vi.mock("@/components/GameMain", () => ({ default: ({ serverState, act, actionError, actionPending }: { serverState: PublicGameState; act: (action: MultiplayerAction, data?: unknown) => void; actionError?: string; actionPending: boolean }) => <div>Game table rendered<button disabled={actionPending} onClick={() => act("rematch-ready", { roundNumber: serverState.roundNumber, isReady: true })}>Test rematch vote</button><button disabled={actionPending} onClick={() => act("rematch-start", { roundNumber: serverState.roundNumber })}>Test rematch start</button>{actionError && <p role="alert">{actionError}</p>}</div> }));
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

  it("dispatches rematch intents with the displayed round, then renders the new game", async () => {
    const result = { ...lobby, gameStage: "stage:game-over" as const, roundNumber: 5 };
    vi.mocked(gameApi.poll).mockResolvedValue(result);
    vi.mocked(gameApi.rematchReady).mockResolvedValue(result);
    vi.mocked(gameApi.startRematch).mockResolvedValue({ ...result, roundNumber: 6, gameStage: "stage:in-game" });
    render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "Test rematch vote" }));
    await waitFor(() => expect(gameApi.rematchReady).toHaveBeenCalledWith("room1234", 5, true));
    await waitFor(() => expect((screen.getByRole("button", { name: "Test rematch start" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Test rematch start" }));
    await waitFor(() => expect(gameApi.startRematch).toHaveBeenCalledWith("room1234", 5));
  });

  it("keeps rematch errors adjacent to the results instead of losing the board", async () => {
    vi.mocked(gameApi.poll).mockResolvedValue({ ...lobby, gameStage: "stage:game-over", roundNumber: 1 });
    vi.mocked(gameApi.rematchReady).mockRejectedValueOnce(new Error("The round changed."));
    render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "Test rematch vote" }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "The round changed.");
    expect(screen.getByText("Game table rendered")).toBeDefined();
  });
});
