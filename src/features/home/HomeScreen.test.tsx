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
    expect(screen.getByRole("button", { name: /Play with friends/ })).toBeDefined();
    expect(screen.getByRole("button", { name: /Join with code/ })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Flip sample card 1" }));
    expect(screen.getByRole("button", { name: "Sample card 1: 3" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: /Play against bots/ }));
    expect(push).toHaveBeenCalledWith("/local");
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
