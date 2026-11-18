// @vitest-environment happy-dom

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PublicGameState } from "@/types";
import { RoomLobby } from "./RoomLobby";
import { RevealTimerSettings } from "@/features/reveal-timer/RevealTimerSettings";

const state: PublicGameState = {
  gameId: "room1234", gameStage: "stage:lobby", gameSubStage: null,
  timestamp: 1000, viewerId: "host", publicCards: [], messages: [],
  players: [
    { id: "host", name: "Aldi", seat: 1, isHost: true, isReady: false,
      isConnected: true, isPlaying: false, isWinner: false, hand: [], collection: [] },
    { id: "guest", name: "Maya", seat: 2, isHost: false, isReady: false,
      isConnected: true, isPlaying: false, isWinner: false, hand: [], collection: [] },
  ],
};

describe("RoomLobby", () => {
  it("places the timer slot with setup while preserving Ready/Start and a single roster", () => {
    const { container } = render(<RoomLobby state={state} onReady={vi.fn()} onStart={vi.fn()} actionPending={false}
      timerControls={<RevealTimerSettings state={state} pending={false} onSave={vi.fn()} />} />);
    expect(screen.getByRole("combobox").closest('[aria-label="Game setup"]')).not.toBeNull();
    expect(screen.getByRole("button", { name: "Start game" })).toBeDefined();
    expect(container.querySelectorAll("[data-seat]")).toHaveLength(6);
  });
  it("shows the NANA card back on all three decorative center cards", () => {
    const { container } = render(<RoomLobby state={state} onReady={vi.fn()} onStart={vi.fn()} actionPending={false} />);
    const backs = container.querySelectorAll('img[src="/img/nana/card_back.png"]');
    expect(backs).toHaveLength(3);
    for (const back of backs) expect(back.getAttribute("alt")).toBe("");
  });

  it("renders six seats and a host-only disabled Start with a persistent reason", () => {
    render(<RoomLobby state={state} onReady={vi.fn()} onStart={vi.fn()} actionPending={false} />);
    expect(screen.getByRole("heading", { level: 1, name: "Waiting to start" })).toBeDefined();
    expect(screen.getByText(/Host authority can transfer after reconnect grace/)).toBeDefined();
    expect(screen.queryByText("TONIGHT'S TABLE")).toBeNull();
    expect(screen.getByText("Waiting for Maya to ready up.")).toBeDefined();
    expect((screen.getByRole("button", { name: "Start game" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByText("Waiting for player")).toHaveLength(4);
    expect(screen.queryByRole("button", { name: "Ready" })).toBeNull();
  });

  it("lets a guest request Ready without claiming it before the server responds", () => {
    const onReady = vi.fn();
    render(<RoomLobby state={{ ...state, viewerId: "guest" }} onReady={onReady}
      onStart={vi.fn()} actionPending={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Ready" }));
    expect(onReady).toHaveBeenCalledWith(true);
    expect(screen.queryByRole("button", { name: "Start game" })).toBeNull();
    expect(screen.getByText((_, element) => element?.tagName === "SMALL" && element.textContent === "Not ready · Connected")).toBeDefined();
  });

  it("unlocks Start only when confirmed guest state is ready and connected", () => {
    const onStart = vi.fn();
    const ready = { ...state, players: state.players.map((player) =>
      player.id === "guest" ? { ...player, isReady: true } : player) };
    render(<RoomLobby state={ready} onReady={vi.fn()} onStart={onStart} actionPending={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Start game" }));
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it("offers the room code if clipboard access fails", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
    });
    render(<RoomLobby state={state} onReady={vi.fn()} onStart={vi.fn()} actionPending={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Copy invite link" }));
    expect(await screen.findByText("Could not copy the link. Share the room code instead.")).toBeDefined();
    expect(screen.getByText("room1234")).toBeDefined();
  });
});
