// @vitest-environment happy-dom

import type { PublicGameState } from "@/types";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import GameMain from "./GameMain";

vi.mock("@/features/game-table/components/GameTable", () => ({
  GameTable: ({ actionPending }: { actionPending: boolean }) => (
    <div data-testid="game-table" data-pending={actionPending} />
  ),
}));

vi.mock("@/components/ChatArea", () => ({
  default: () => <div data-testid="chat-area" />,
}));

vi.mock("@/components/BigToast", () => ({
  default: ({ message }: { message?: string }) =>
    message ? <div data-testid="big-toast">{message}</div> : null,
}));

vi.mock("@/lib/use-window-size", () => ({
  useWindowSize: () => ({ width: 1280, height: 800 }),
}));

vi.mock("@/lib/use-game-toast", () => ({
  useGameToast: () => ({ toastInfo: vi.fn() }),
}));

vi.mock("@/lib/use-game-sound", () => ({
  useGameSound: () => ({
    playWoosh: vi.fn(),
    playWin: vi.fn(),
    playDingDong: vi.fn(),
  }),
}));

vi.mock("framer-motion", async (importOriginal) => {
  const original = await importOriginal<typeof import("framer-motion")>();
  return { ...original, useReducedMotion: () => false };
});

vi.mock("react-confetti", () => ({
  default: ({ run }: { run: boolean }) => (
    <div data-testid="confetti" data-run={run} />
  ),
}));

const state = (overrides: Partial<PublicGameState> = {}): PublicGameState => ({
  gameId: "N7K2",
  gameStage: "stage:in-game",
  gameSubStage: "sub:playing",
  timestamp: 1,
  viewerId: "me",
  players: [
    {
      id: "me",
      name: "Aldi",
      seat: 1,
      isReady: false,
      isConnected: true,
      isHost: true,
      isWinner: false,
      isPlaying: true,
      hand: [{ id: "me-1", isRevealed: false, number: 4 }],
      collection: [],
    },
    {
      id: "maya",
      name: "Maya",
      seat: 2,
      isReady: true,
      isConnected: true,
      isHost: false,
      isWinner: false,
      isPlaying: false,
      hand: [{ id: "maya-1", isRevealed: false }],
      collection: [],
    },
  ],
  publicCards: [{ id: "public-1", isRevealed: false }],
  messages: [],
  ...overrides,
});

const renderMain = (serverState: PublicGameState) =>
  render(
    <ChakraProvider value={defaultSystem}>
      <GameMain
        serverState={serverState}
        act={() => undefined}
        actionPending={false}
      />
    </ChakraProvider>,
  );

describe("GameMain", () => {
  test("uses GameTable while preserving chat and room controls", () => {
    renderMain(state());

    expect(screen.getByTestId("game-table")).toBeDefined();
    expect(screen.getByTestId("chat-area")).toBeDefined();
    expect(screen.getByRole("button", { name: "Copy invite link" })).toBeDefined();
  });

  test("replaces the table with results rather than a toast or confetti overlay", () => {
    const { rerender } = renderMain(state());

    expect(screen.queryByTestId("big-toast")).toBeNull();

    rerender(
      <ChakraProvider value={defaultSystem}>
        <GameMain
          serverState={state({ gameStage: "stage:game-over" })}
          act={() => undefined}
          actionPending={false}
        />
      </ChakraProvider>,
    );

    expect(screen.getByRole("heading", { name: "Round complete" })).toBeDefined();
    expect(screen.queryByTestId("game-table")).toBeNull();
    expect(screen.queryByTestId("big-toast")).toBeNull();
    expect(screen.queryByTestId("confetti")).toBeNull();
  });
});
