// @vitest-environment happy-dom

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicGameState, MultiplayerAction } from "@/types";
import GameRoomPage from "./page";
import { gameApi, GameApiError } from "@/lib/client-api";
import { estimateServerNow, recordResponseTiming } from "@/lib/client-server-clock";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  useParams: () => ({ id: "room1234" }),
}));
vi.mock("@/lib/client-api", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/client-api")>(),
  gameApi: { setRevealTimer: vi.fn(), react: vi.fn(), poll: vi.fn(), ready: vi.fn(), start: vi.fn(), rematchReady: vi.fn(), startRematch: vi.fn(), revealPublic: vi.fn(), revealPlayer: vi.fn(), substituteBot: vi.fn(), removeSeat: vi.fn(), requestControl: vi.fn(), chat: vi.fn() },
}));
vi.mock("@/components/GameMain", () => ({ default: ({ serverState, act, actionError, actionPending, children, reactionControls, timerControls }: { serverState: PublicGameState; act: (action: MultiplayerAction, data?: unknown) => void; actionError?: string; actionPending: boolean; children?: React.ReactNode; reactionControls?: React.ReactNode; timerControls?: React.ReactNode }) => <div>Game table rendered<button disabled={actionPending} onClick={() => act("rematch-ready", { roundNumber: 999, controlRevision: 999, isReady: true })}>Test rematch vote</button><button disabled={actionPending} onClick={() => act("rematch-start", { roundNumber: serverState.roundNumber })}>Test rematch start</button>{(["start", "ready", "reveal-public", "reveal-player", "substitute-bot", "remove-seat", "request-control", "chat"] as MultiplayerAction[]).map(action => <button key={action} disabled={actionPending} onClick={() => act(action, { cardId: "card", targetPlayerId: "target", targetControlRevision: 999, roundNumber: 999, controlRevision: 999, isReady: true, message: "hello", minMax: "min" })}>{action}</button>)}{actionError && <p role="alert">{actionError}</p>}{serverState.gameStage === "stage:game-over" && timerControls}{reactionControls}{children}</div> }));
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
  beforeEach(() => { vi.resetAllMocks(); vi.mocked(gameApi.poll).mockResolvedValue(lobby); });

  it("places exactly one native time-per-reveal selector in lobby setup", async () => {
    render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>);
    const select = await screen.findByRole("combobox", { name: "Time per reveal" });
    expect(select.closest('[aria-label="Game setup"]')).not.toBeNull();
    expect(screen.getAllByRole("combobox")).toHaveLength(1);
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("timer failure is adjacent, preserves confirmed readiness and draft, and reaction lane stays independent", async () => {
    const state = { ...lobby, revision: 1, timerRevision: 3, roundNumber: 2, players: [{ ...lobby.players[0], isReady: true,
      recovery: { controller: "human" as const, controlRevision: 7, excluded: false, returnRequested: false } }] };
    let rejectSave!: (error: Error) => void;
    let resolveReaction!: (state: PublicGameState) => void;
    vi.mocked(gameApi.poll).mockResolvedValue(state);
    vi.mocked(gameApi.setRevealTimer).mockReturnValue(new Promise((_, reject) => { rejectSave = reject; }));
    vi.mocked(gameApi.react).mockReturnValue(new Promise(resolve => { resolveReaction = resolve; }));
    render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>);
    const select = await screen.findByRole("combobox", { name: "Time per reveal" });
    fireEvent.change(select, { target: { value: "30" } }); fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(gameApi.setRevealTimer).toHaveBeenCalledWith("room1234", 30, { roundNumber: 2, controlRevision: 7, timerRevision: 3 });
    expect((select as HTMLSelectElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "React" })); fireEvent.click(screen.getByRole("button", { name: "Haha" }));
    expect(gameApi.react).toHaveBeenCalledTimes(1);
    await act(async () => rejectSave(new Error("Timer save failed")));
    expect(screen.getByRole("alert").closest('[aria-label="Time per reveal settings"]')).not.toBeNull();
    expect((select as HTMLSelectElement).value).toBe("30"); expect(state.players[0].isReady).toBe(true);
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(false);
    await act(async () => resolveReaction({ ...state, revision: 2 }));
    expect(screen.getByText("Timer save failed")).toBeDefined();
  });

  it("held social response cannot roll back a confirmed timer save or its readiness reset", async () => {
    const guest = { ...lobby.players[0], id: "guest", seat: 2, isHost: false, name: "Maya", isReady: true };
    const state = { ...lobby, revision: 1, timerRevision: 0, players: [...lobby.players, guest] };
    let resolveReaction!: (state: PublicGameState) => void;
    vi.mocked(gameApi.poll).mockResolvedValue(state);
    vi.mocked(gameApi.react).mockReturnValue(new Promise(resolve => { resolveReaction = resolve; }));
    const saved = { ...state, revision: 3, timerRevision: 1, revealTimerSeconds: 60 as const,
      players: state.players.map(player => ({ ...player, isReady: false })) };
    vi.mocked(gameApi.setRevealTimer).mockResolvedValue(saved);
    render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "React" })); fireEvent.click(screen.getByRole("button", { name: "Haha" }));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "60" } }); fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true));
    expect(screen.getByText("Waiting for Maya to ready up.")).toBeDefined();
    await act(async () => resolveReaction({ ...state, revision: 2 }));
    expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("60");
    expect(screen.getByText("Waiting for Maya to ready up.")).toBeDefined();
  });

  it("late timer response cannot undo a newer timer configuration", async () => {
    const state = { ...lobby, revision: 1, timerRevision: 0 };
    let resolveSave!: (state: PublicGameState) => void;
    vi.mocked(gameApi.poll).mockResolvedValue(state);
    vi.mocked(gameApi.setRevealTimer).mockReturnValue(new Promise(resolve => { resolveSave = resolve; }));
    vi.mocked(gameApi.react).mockResolvedValue({ ...state, revision: 4, timerRevision: 2, revealTimerSeconds: 90 });
    render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>);
    const select = await screen.findByRole("combobox");
    fireEvent.change(select, { target: { value: "30" } }); fireEvent.click(screen.getByRole("button", { name: "Save" }));
    fireEvent.click(screen.getByRole("button", { name: "React" })); fireEvent.click(screen.getByRole("button", { name: "Haha" }));
    await waitFor(() => expect((select as HTMLSelectElement).value).toBe("90"));
    await act(async () => resolveSave({ ...state, revision: 3, timerRevision: 1, revealTimerSeconds: 30 }));
    expect((select as HTMLSelectElement).value).toBe("90");
  });

  it("results timer save binds displayed tokens and cannot undo a newer rematch", async () => {
    const state: PublicGameState = { ...lobby, gameStage: "stage:game-over", roundNumber: 3, revision: 5, timerRevision: 2, revealTimerSeconds: 30 };
    let resolveSave!: (state: PublicGameState) => void;
    vi.mocked(gameApi.poll).mockResolvedValue(state);
    vi.mocked(gameApi.setRevealTimer).mockReturnValue(new Promise(resolve => { resolveSave = resolve; }));
    vi.mocked(gameApi.react).mockResolvedValue({ ...state, gameStage: "stage:in-game", roundNumber: 4, revision: 7 });
    vi.mocked(gameApi.revealPublic).mockResolvedValue({ ...state, gameStage: "stage:in-game", roundNumber: 4, revision: 8 });
    render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>);
    const select = await screen.findByRole("combobox");
    fireEvent.change(select, { target: { value: "90" } }); fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(gameApi.setRevealTimer).toHaveBeenCalledWith("room1234", 90, { roundNumber: 3, controlRevision: 0, timerRevision: 2 });
    fireEvent.click(screen.getByRole("button", { name: "React" })); fireEvent.click(screen.getByRole("button", { name: "Haha" }));
    await waitFor(() => expect(screen.queryByRole("combobox")).toBeNull());
    await act(async () => resolveSave({ ...state, revision: 6, timerRevision: 3, revealTimerSeconds: 90 }));
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByRole("navigation", { name: "Game controls" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "reveal-public" }));
    expect(gameApi.revealPublic).toHaveBeenCalledWith("room1234", "card", { roundNumber: 4, controlRevision: 0, timerRevision: 2 });
  });

  it("offline lobby retains the draft and disables Save without claiming a readiness change", async () => {
    vi.mocked(gameApi.poll).mockResolvedValueOnce(lobby).mockRejectedValue(new Error("Offline"));
    render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>);
    const select = await screen.findByRole("combobox");
    fireEvent.change(select, { target: { value: "60" } });
    await screen.findAllByText("Connection interrupted. Retrying room updates…", {}, { timeout: 2500 });
    expect((select as HTMLSelectElement).value).toBe("60");
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    expect(gameApi.setRevealTimer).not.toHaveBeenCalled();
  });

  it("dispatches a visibly enabled reaction after faster snapshots lower the raw estimate and an older game callback returns last", async () => {
    vi.useFakeTimers();
    let view: ReturnType<typeof render> | undefined;
    try {
      const slow: PublicGameState = { ...lobby, gameStage: "stage:game-over", revision: 1, serverNow: 1000, timerRevision: 2,
        players: [{ ...lobby.players[0], reaction: { id: "old", kind: "nice", expiresAt: 2500 } }] };
      await act(async () => { vi.advanceTimersByTime(2000); });
      recordResponseTiming(slow, 0, performance.now());
      expect(estimateServerNow(slow)).toBe(3000);
      let resolveFastPoll!: (state: PublicGameState) => void;
      let resolveOlderGame!: (state: PublicGameState) => void;
      vi.mocked(gameApi.poll).mockResolvedValueOnce(slow).mockReturnValueOnce(new Promise(resolve => { resolveFastPoll = resolve; }));
      vi.mocked(gameApi.rematchReady).mockReturnValue(new Promise(resolve => { resolveOlderGame = resolve; }));
      vi.mocked(gameApi.react).mockRejectedValue(new GameApiError("Server cooldown remains authoritative", 429, 2));
      await act(async () => { view = render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>); });
      fireEvent.click(screen.getByRole("button", { name: "Test rematch vote" }));
      await act(async () => { vi.advanceTimersByTime(1000); });
      expect(gameApi.poll).toHaveBeenCalledTimes(2);
      const fast: PublicGameState = { ...slow, revision: 3, roundNumber: 2, serverNow: 1100, timerRevision: 4,
        players: slow.players.map(player => ({ ...player, recovery: { controller: "human", controlRevision: 7, excluded: false, returnRequested: false } })) };
      await act(async () => {
        vi.advanceTimersByTime(10);
        recordResponseTiming(fast, 3000, performance.now());
        resolveFastPoll(fast);
      });
      const olderGame = { ...slow, revision: 2, serverNow: 1050 };
      recordResponseTiming(olderGame, 2000, performance.now());
      await act(async () => { resolveOlderGame(olderGame); });
      // The room clock stayed above 4000, but the latest snapshot alone estimates 1110.
      expect(estimateServerNow(fast)).toBe(1110);
      const trigger = screen.getByRole("button", { name: "React" });
      expect(trigger.getAttribute("aria-disabled")).toBe("false");
      fireEvent.click(trigger);
      const choice = screen.getByRole("button", { name: "Wow!" }) as HTMLButtonElement;
      expect(choice.disabled).toBe(false);
      await act(async () => { fireEvent.click(choice); });
      expect(gameApi.react).toHaveBeenCalledWith("room1234", "wow", { roundNumber: 2, controlRevision: 7 });
      expect(screen.getByRole("alert").textContent).toBe("Server cooldown remains authoritative");
      expect(trigger.getAttribute("aria-disabled")).toBe("true");
      fireEvent.click(screen.getByRole("button", { name: "Test rematch vote" }));
      expect(gameApi.rematchReady).toHaveBeenLastCalledWith("room1234", true, { roundNumber: 2, controlRevision: 7, timerRevision: 4 });
    } finally { view?.unmount(); vi.useRealTimers(); }
  });

  it("social pending does not block legal reveals and older social replies cannot roll back gameplay", async () => {
    const state = { ...lobby, revision: 1, serverNow: 1000, gameStage: "stage:in-game" as const };
    let resolveReaction!: (state: PublicGameState) => void;
    vi.mocked(gameApi.poll).mockResolvedValue(state);
    vi.mocked(gameApi.react).mockReturnValue(new Promise(resolve => { resolveReaction = resolve; }));
    vi.mocked(gameApi.revealPublic).mockResolvedValue({ ...state, revision: 3, gameStage: "stage:game-over" });
    render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "React" }));
    fireEvent.click(screen.getByRole("button", { name: "Haha" }));
    expect(gameApi.react).toHaveBeenCalledWith("room1234", "laugh", { roundNumber: 1, controlRevision: 0 });
    fireEvent.click(screen.getByRole("button", { name: "reveal-public" }));
    await waitFor(() => expect(gameApi.revealPublic).toHaveBeenCalledTimes(1));
    await act(async () => resolveReaction({ ...state, revision: 2 }));
    expect(screen.queryByRole("navigation", { name: "Game controls" })).toBeNull();
  });

  it("social rate limits stay adjacent without blocking readiness or polling", async () => {
    vi.mocked(gameApi.react).mockRejectedValue(new GameApiError("Wait before reacting", 429, 3));
    const guest = { ...lobby, viewerId: "host", players: [{ ...lobby.players[0], isHost: false }] };
    vi.mocked(gameApi.poll).mockResolvedValue(guest);
    render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "React" })); fireEvent.click(screen.getByRole("button", { name: "Oops" }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Wait before reacting");
    expect((screen.getByRole("button", { name: "Ready" }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByRole("button", { name: "React" }).getAttribute("aria-disabled")).toBe("true");
  });

  it("an unsafe Retry-After cannot leave the social lane permanently disabled", async () => {
    vi.mocked(gameApi.react).mockRejectedValue(new GameApiError("Wait", 429, Number.MAX_VALUE));
    render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "React" })); fireEvent.click(screen.getByRole("button", { name: "Haha" }));
    await screen.findByRole("alert");
    await waitFor(() => expect(screen.getByRole("button", { name: "React" }).getAttribute("aria-disabled")).toBe("false"), { timeout: 2000 });
  });

  it("a newer social response wins when the older game callback settles last", async () => {
    const state = { ...lobby, revision: 1, serverNow: 1000, gameStage: "stage:in-game" as const };
    let resolveGame!: (state: PublicGameState) => void;
    vi.mocked(gameApi.poll).mockResolvedValue(state);
    vi.mocked(gameApi.revealPublic).mockReturnValue(new Promise(resolve => { resolveGame = resolve; }));
    vi.mocked(gameApi.react).mockResolvedValue({ ...state, revision: 3, roundNumber: 2 });
    render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "reveal-public" }));
    fireEvent.click(screen.getByRole("button", { name: "React" })); fireEvent.click(screen.getByRole("button", { name: "Haha" }));
    await waitFor(() => expect(gameApi.react).toHaveBeenCalledTimes(1));
    await act(async () => resolveGame({ ...state, revision: 2 }));
    fireEvent.click(screen.getByRole("button", { name: "React" })); fireEvent.click(screen.getByRole("button", { name: "Oops" }));
    expect(gameApi.react).toHaveBeenLastCalledWith("room1234", "oops", { roundNumber: 2, controlRevision: 0 });
  });

  it("polling continues while a reaction is unresolved and a repeated choice cannot send twice", async () => {
    vi.mocked(gameApi.react).mockReturnValue(new Promise(() => {}));
    render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "React" }));
    const choice = screen.getByRole("button", { name: "Haha" });
    act(() => { choice.click(); choice.click(); });
    expect(gameApi.react).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Sending reaction…")).toBeDefined();
    await waitFor(() => expect(gameApi.poll).toHaveBeenCalledTimes(2), { timeout: 2000 });
    expect(gameApi.react).toHaveBeenCalledTimes(1);
  });

  it("a social failure preserves recovery feedback and polling remains live", async () => {
    const state = { ...lobby, gameStage: "stage:game-over" as const, serverNow: 1000, players: [...lobby.players,
      { ...lobby.players[0], id: "target", name: "Maya", seat: 2, isHost: false, isConnected: false, graceEndsAt: 999 },
    ] };
    vi.mocked(gameApi.poll).mockResolvedValue(state);
    vi.mocked(gameApi.substituteBot).mockRejectedValue(new Error("Recovery failure"));
    vi.mocked(gameApi.react).mockRejectedValue(new Error("Social failure"));
    render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>);
    fireEvent.click(await screen.findByText("Room recovery")); fireEvent.click(screen.getByRole("button", { name: "Substitute bot for Maya" }));
    await screen.findByText("Recovery failure");
    fireEvent.click(screen.getByRole("button", { name: "React" })); fireEvent.click(screen.getByRole("button", { name: "Haha" }));
    await screen.findByText("Social failure");
    expect(screen.getByText("Recovery failure").closest("details")).not.toBeNull();
    await waitFor(() => expect(gameApi.poll).toHaveBeenCalledTimes(2), { timeout: 2000 });
    expect(screen.queryByText(/Connection interrupted/)).toBeNull();
  });

  it.each([401, 404, 403])("terminal social status %s stops every lane including late game callbacks", async status => {
    const state = { ...lobby, gameStage: "stage:game-over" as const };
    let resolveGame!: (state: PublicGameState) => void;
    vi.mocked(gameApi.poll).mockResolvedValue(state);
    vi.mocked(gameApi.rematchReady).mockReturnValue(new Promise(resolve => { resolveGame = resolve; }));
    vi.mocked(gameApi.react).mockRejectedValue(new GameApiError("Seat gone", status, null, status === 403 ? "ROOM_SEAT_UNAVAILABLE" : undefined));
    render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "Test rematch vote" }));
    fireEvent.click(screen.getByRole("button", { name: "React" })); fireEvent.click(screen.getByRole("button", { name: "Haha" }));
    await screen.findByRole("heading", { name: "Room unavailable" });
    await act(async () => resolveGame(lobby));
    const count = vi.mocked(gameApi.poll).mock.calls.length;
    await new Promise(resolve => setTimeout(resolve, 1100));
    expect(gameApi.poll).toHaveBeenCalledTimes(count);
    expect(screen.getByRole("heading", { name: "Room unavailable" })).toBeDefined();
  });

  it("mounts recovery once in active play and keeps takeover errors adjacent to that disclosure", async () => {
    const state: PublicGameState = { ...lobby, gameStage: "stage:in-game", serverNow: 1000, players: [...lobby.players,
      { ...lobby.players[0], id: "target", name: "Maya", seat: 2, isHost: false, isConnected: false, graceEndsAt: 999 },
    ] };
    vi.mocked(gameApi.poll).mockResolvedValue(state);
    vi.mocked(gameApi.substituteBot).mockRejectedValueOnce(new Error("Maya reconnected."));
    const { container } = render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>);
    fireEvent.click(await screen.findByText("Room recovery"));
    fireEvent.click(screen.getByRole("button", { name: "Substitute bot for Maya" }));
    const error = await screen.findByText("Maya reconnected.");
    expect(error.closest("details")).not.toBeNull();
    expect(container.querySelectorAll("details")).toHaveLength(1);
    expect(container.querySelectorAll('[aria-live="polite"]')).toHaveLength(3);
    expect(screen.getByText("Game table rendered")).toBeDefined();
  });

  it("retains the last confirmed board during failed polling and disables recovery intents", async () => {
    const state: PublicGameState = { ...lobby, gameStage: "stage:in-game", serverNow: 1000, players: [...lobby.players,
      { ...lobby.players[0], id: "target", name: "Maya", seat: 2, isHost: false, isConnected: false, graceEndsAt: 999 },
    ] };
    vi.mocked(gameApi.poll).mockResolvedValueOnce(state).mockRejectedValue(new Error("Network"));
    render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>);
    fireEvent.click(await screen.findByText("Room recovery"));
    await screen.findByText("Connection interrupted. Retrying room updates…", {}, { timeout: 2500 });
    expect(screen.getByText("Game table rendered")).toBeDefined();
    const button = screen.getByRole("button", { name: "Substitute bot for Maya" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("button", { name: "React" }).getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(button); expect(gameApi.substituteBot).not.toHaveBeenCalled();
  });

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
    await waitFor(() => expect(gameApi.ready).toHaveBeenCalledWith("room1234", true, { roundNumber: 1, controlRevision: 0, timerRevision: 0 }));
    expect(await screen.findByText((_, element) => element?.tagName === "SMALL" && element.textContent === "Ready · Connected")).toBeDefined();
  });

  it("dispatches rematch intents with the displayed round, then renders the new game", async () => {
    const result = { ...lobby, gameStage: "stage:game-over" as const, roundNumber: 5, players: lobby.players.map(player => ({ ...player, recovery: { controller: "human" as const, controlRevision: 12, excluded: false, returnRequested: false } })) };
    vi.mocked(gameApi.poll).mockResolvedValue(result);
    vi.mocked(gameApi.rematchReady).mockResolvedValue(result);
    vi.mocked(gameApi.startRematch).mockResolvedValue({ ...result, roundNumber: 6, gameStage: "stage:in-game" });
    render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "Test rematch vote" }));
    await waitFor(() => expect(gameApi.rematchReady).toHaveBeenCalledWith("room1234", true, { roundNumber: 5, controlRevision: 12, timerRevision: 0 }));
    await waitFor(() => expect((screen.getByRole("button", { name: "Test rematch start" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Test rematch start" }));
    await waitFor(() => expect(gameApi.startRematch).toHaveBeenCalledWith("room1234", { roundNumber: 5, controlRevision: 12, timerRevision: 0 }));
  });

  it("keeps rematch errors adjacent to the results instead of losing the board", async () => {
    vi.mocked(gameApi.poll).mockResolvedValue({ ...lobby, gameStage: "stage:game-over", roundNumber: 1 });
    vi.mocked(gameApi.rematchReady).mockRejectedValueOnce(new Error("The round changed."));
    render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "Test rematch vote" }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "The round changed.");
    expect(screen.getByText("Game table rendered")).toBeDefined();
  });

  it("stops the poll timer after an action reports terminal seat loss", async () => {
    vi.mocked(gameApi.poll).mockResolvedValue({ ...lobby, gameStage: "stage:game-over" });
    vi.mocked(gameApi.rematchReady).mockRejectedValueOnce(new GameApiError("You are no longer seated in this room.", 403, null, "ROOM_SEAT_UNAVAILABLE"));
    const view = render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "Test rematch vote" }));
    expect(await screen.findByRole("heading", { name: "Room unavailable" })).toBeDefined();
    const calls = vi.mocked(gameApi.poll).mock.calls.length;
    await new Promise(resolve => setTimeout(resolve, 1100));
    expect(gameApi.poll).toHaveBeenCalledTimes(calls);
    view.unmount();
  });

  it.each([
    ["start", "start", []], ["ready", "ready", [true]],
    ["reveal-public", "revealPublic", ["card"]], ["reveal-player", "revealPlayer", ["target", "min"]],
    ["substitute-bot", "substituteBot", ["target", 7]], ["remove-seat", "removeSeat", ["target", 7]],
    ["request-control", "requestControl", []],
  ] as const)("pins %s to the displayed actor and target tokens", async (action, method, args) => {
    const state = { ...lobby, gameStage: "stage:game-over" as const, roundNumber: 4, timerRevision: 8, players: [
      { ...lobby.players[0], recovery: { controller: "human" as const, controlRevision: 9, excluded: false, returnRequested: false } },
      { ...lobby.players[0], id: "target", recovery: { controller: "human" as const, controlRevision: 7, excluded: false, returnRequested: false } },
    ] };
    vi.mocked(gameApi.poll).mockResolvedValue(state);
    vi.mocked(gameApi[method]).mockResolvedValue(state);
    render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>);
    fireEvent.click(await screen.findByRole("button", { name: action }));
    await waitFor(() => expect(gameApi[method]).toHaveBeenCalledWith("room1234", ...args, { roundNumber: 4, controlRevision: 9, timerRevision: 8 }));
  });

  it("captures the displayed reveal choice before awaiting transport and rejects older response authority", async () => {
    vi.useFakeTimers();
    let view: ReturnType<typeof render> | undefined;
    try {
      const initial: PublicGameState = { ...lobby, revision: 1, timerRevision: 4, revealTimerSeconds: 30,
        gameStage: "stage:in-game", gameSubStage: "sub:playing",
        revealChoice: { id: "a".repeat(24), playerId: "host", roundNumber: 1, controlRevision: 0, expiresAt: 31_000, startedByTimeout: false } };
      const fresh: PublicGameState = { ...initial, revision: 3,
        revealChoice: { ...initial.revealChoice!, id: "b".repeat(24), expiresAt: 32_000 } };
      let resolveReveal!: (state: PublicGameState) => void;
      vi.mocked(gameApi.poll).mockResolvedValueOnce(initial).mockResolvedValue(fresh);
      vi.mocked(gameApi.revealPublic).mockReturnValueOnce(new Promise(resolve => { resolveReveal = resolve; })).mockResolvedValue(fresh);
      await act(async () => { view = render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>); });
      fireEvent.click(screen.getByRole("button", { name: "reveal-public" }));
      expect(gameApi.revealPublic).toHaveBeenLastCalledWith("room1234", "card", { roundNumber: 1, controlRevision: 0, timerRevision: 4, choiceId: "a".repeat(24) });
      await act(async () => { vi.advanceTimersByTime(1000); });
      expect(gameApi.poll).toHaveBeenCalledTimes(2);
      await act(async () => { resolveReveal({ ...initial, revision: 2 }); });
      fireEvent.click(screen.getByRole("button", { name: "reveal-public" }));
      expect(gameApi.revealPublic).toHaveBeenLastCalledWith("room1234", "card", { roundNumber: 1, controlRevision: 0, timerRevision: 4, choiceId: "b".repeat(24) });
    } finally { view?.unmount(); vi.useRealTimers(); }
  });

  it("freezes bot-controlled game actions while permitting chat and request-control", async () => {
    const state = { ...lobby, gameStage: "stage:game-over" as const, players: [{ ...lobby.players[0], recovery: { controller: "bot" as const, controlRevision: 3, excluded: false, returnRequested: false } }] };
    vi.mocked(gameApi.poll).mockResolvedValue(state);
    vi.mocked(gameApi.chat).mockResolvedValue(state);
    vi.mocked(gameApi.requestControl).mockResolvedValue(state);
    render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "reveal-public" }));
    expect(gameApi.revealPublic).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "chat" }));
    await waitFor(() => expect(gameApi.chat).toHaveBeenCalledWith("room1234", "hello"));
    await waitFor(() => expect((screen.getByRole("button", { name: "request-control" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "request-control" }));
    await waitFor(() => expect(gameApi.requestControl).toHaveBeenCalledWith("room1234", { roundNumber: 1, controlRevision: 3, timerRevision: 0 }));
  });

  it("ignores an in-flight poll after a terminal action error", async () => {
    let resolvePoll!: (state: PublicGameState) => void;
    const pendingPoll = new Promise<PublicGameState>(resolve => { resolvePoll = resolve; });
    vi.mocked(gameApi.poll).mockResolvedValueOnce({ ...lobby, gameStage: "stage:game-over" }).mockReturnValueOnce(pendingPoll);
    vi.mocked(gameApi.rematchReady).mockRejectedValueOnce(new GameApiError("Seat gone", 403, null, "ROOM_SEAT_UNAVAILABLE"));
    render(<ChakraProvider value={defaultSystem}><GameRoomPage /></ChakraProvider>);
    await screen.findByRole("button", { name: "Test rematch vote" });
    await waitFor(() => expect(gameApi.poll).toHaveBeenCalledTimes(2), { timeout: 2000 });
    fireEvent.click(screen.getByRole("button", { name: "Test rematch vote" }));
    await screen.findByText("Seat gone");
    await act(async () => { resolvePoll(lobby); await pendingPoll; });
    expect(screen.getByRole("heading", { name: "Room unavailable" })).toBeDefined();
    expect(screen.queryByRole("main", { name: "NANA waiting room" })).toBeNull();
    expect(gameApi.poll).toHaveBeenCalledTimes(2);
  });
});
