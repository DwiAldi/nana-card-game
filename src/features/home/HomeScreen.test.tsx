// @vitest-environment happy-dom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HomeScreen } from "./HomeScreen";
import { gameApi } from "@/lib/client-api";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/lib/client-api", () => ({ gameApi: { host: vi.fn(), join: vi.fn() } }));
vi.mock("@/store/setting-store", () => ({
  useGameSettingsStore: () => ({ playerName: "Aldi", setPlayerName: vi.fn() }),
}));
vi.mock("@/components/GameRuleButton", () => ({ default: () => <button>Rules</button> }));

describe("HomeScreen", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("offers three clear modes without a playable demo blocking them", () => {
    render(<HomeScreen joinParam={null} />);
    expect(screen.getByRole("heading", { level: 1, name: "NANA: a card-matching game" })).toBeDefined();
    expect(screen.getByText("Play with 2–6 people or against bots.")).toBeDefined();
    expect(screen.getByText("Tap a card to flip it.")).toBeDefined();
    expect(screen.queryByText("ONE TABLE · ENDLESS SURPRISES")).toBeNull();
    expect(screen.getByRole("button", { name: /Play with friends/ })).toBeDefined();
    expect(screen.getByRole("button", { name: /Join with code/ })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: /Play against bots/ }));
    expect(push).toHaveBeenCalledWith("/local");
  });

  it("uses the NANA artwork for sample backs and restores it when flipped down", () => {
    render(<HomeScreen joinParam={null} />);
    const backs = screen.getAllByRole("button", { name: /Flip sample card/ });
    expect(backs).toHaveLength(5);
    for (const card of backs) {
      expect(card.querySelector('img[src="/img/nana/card_back.png"][alt=""]')).not.toBeNull();
    }
    fireEvent.click(backs[0]);
    const revealed = screen.getByRole("button", { name: "Sample card 1: 3" });
    expect(revealed.textContent).toBe("3");
    expect(revealed.querySelector("img")).toBeNull();
    fireEvent.click(revealed);
    expect(screen.getByRole("button", { name: "Flip sample card 1" })
      .querySelector('img[src="/img/nana/card_back.png"]')).not.toBeNull();
  });

  it("opens an editable join form for an invitation and preserves input after failure", async () => {
    vi.mocked(gameApi.join).mockRejectedValue(new Error("The room is full"));
    render(<HomeScreen joinParam="room1234" />);
    expect((screen.getByLabelText("Room code") as HTMLInputElement).value).toBe("room1234");
    fireEvent.click(screen.getByRole("button", { name: "Join room" }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "The room is full");
    expect((screen.getByLabelText("Room code") as HTMLInputElement).value).toBe("room1234");
    expect(document.activeElement).toBe(screen.getByLabelText("Room code"));
    expect(screen.getByRole("alert").parentElement).toBe(screen.getByLabelText("Room code").parentElement);
  });

  it("routes to the confirmed server room after creation", async () => {
    vi.mocked(gameApi.host).mockResolvedValue({ gameId: "newroom123" } as never);
    render(<HomeScreen joinParam={null} />);
    fireEvent.click(screen.getByRole("button", { name: /Play with friends/ }));
    fireEvent.click(screen.getByRole("button", { name: "Create room" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/newroom123"));
  });
});
