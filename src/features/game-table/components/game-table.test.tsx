// @vitest-environment happy-dom

import NanaCard from "@/components/NanaCard";
import type { MultiplayerAction, PublicGameState, PublicPlayer } from "@/types";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, test, vi } from "vitest";
import { ChallengeRibbon } from "./ChallengeRibbon";
import { TurnHud } from "./TurnHud";
import { ActionDock, type TableTarget } from "./ActionDock";
import { PlayerSeat } from "./PlayerSeat";
import { GameTable } from "./GameTable";

const renderCard = (card: ReactNode) =>
  render(<ChakraProvider value={defaultSystem}>{card}</ChakraProvider>);

describe("NanaCard", () => {
  test("renders an actionable card as a named native button", () => {
    const onClick = vi.fn();

    renderCard(
      <NanaCard
        cardId="public-7"
        number={7}
        isRevealed
        w="90px"
        h="120px"
        interactive
        selected
        label="Select public card 7"
        onClick={onClick}
      />,
    );

    const card = screen.getByRole("button", { name: "Select public card 7" });
    expect(card.getAttribute("aria-pressed")).toBe("true");

    card.click();
    expect(onClick).toHaveBeenCalledWith("public-7");
  });

  test("disables an actionable card with native semantics", () => {
    renderCard(
      <NanaCard
        cardId="public-hidden"
        isRevealed={false}
        w="90px"
        h="120px"
        interactive
        disabled
        label="Reveal public card"
        onClick={() => undefined}
      />,
    );

    expect(
      (screen.getByRole("button", { name: "Reveal public card" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  test("keeps display-only cards out of the tab order", () => {
    renderCard(
      <NanaCard
        cardId="opponent-hidden"
        isRevealed={false}
        w="90px"
        h="120px"
        interactive={false}
        label="Hidden opponent card"
        onClick={() => undefined}
      />,
    );

    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("img", { name: "Hidden opponent card" })).toBeDefined();
  });
});

describe("TurnHud", () => {
  test("announces the viewer's active reveal step", () => {
    render(
      <TurnHud
        activePlayerName="Aldi"
        isViewerTurn
        revealStep={2}
        status="playing"
      />,
    );

    expect(screen.getByRole("status").textContent).toContain("Your turn");
    expect(screen.getByRole("status").textContent).toContain("Reveal 2 of 3");
  });

  test("names an opponent turn without presenting an action", () => {
    render(
      <TurnHud
        activePlayerName="Maya"
        isViewerTurn={false}
        revealStep={1}
        status="playing"
      />,
    );

    expect(screen.getByRole("status").textContent).toContain("Maya's turn");
  });

  test("keeps the status message stable when semantic state is unchanged", () => {
    const { rerender } = render(
      <TurnHud
        activePlayerName="Maya"
        isViewerTurn={false}
        revealStep={1}
        status="playing"
      />,
    );
    const initialMessage = screen.getByRole("status").textContent;

    rerender(
      <TurnHud
        activePlayerName="Maya"
        isViewerTurn={false}
        revealStep={1}
        status="playing"
      />,
    );

    expect(screen.getByRole("status").textContent).toBe(initialMessage);
  });
});

describe("ChallengeRibbon", () => {
  test("renders three challenge slots and settling feedback", () => {
    render(
      <ChallengeRibbon
        cards={[{ id: "a", number: 7 }]}
        status="settling"
      />,
    );

    expect(screen.getByText("Checking the challenge…")).toBeDefined();
    expect(screen.getAllByTestId("challenge-slot")).toHaveLength(3);
    expect(screen.getByText("7")).toBeDefined();
  });
});

describe("ActionDock", () => {
  test("offers lowest and highest for a selected player", () => {
    const onReveal = vi.fn();
    const target: TableTarget = {
      kind: "player",
      playerId: "maya",
      playerName: "Maya",
    };

    render(<ActionDock target={target} disabled={false} onReveal={onReveal} />);
    screen.getByRole("button", { name: "Reveal Maya's lowest card" }).click();
    screen.getByRole("button", { name: "Reveal Maya's highest card" }).click();

    expect(onReveal).toHaveBeenNthCalledWith(1, {
      kind: "player",
      playerId: "maya",
      minMax: "min",
    });
    expect(onReveal).toHaveBeenNthCalledWith(2, {
      kind: "player",
      playerId: "maya",
      minMax: "max",
    });
  });

  test("offers one explicit public-card reveal", () => {
    const onReveal = vi.fn();
    const target: TableTarget = { kind: "public", cardId: "public-1" };

    render(<ActionDock target={target} disabled={false} onReveal={onReveal} />);
    screen.getByRole("button", { name: "Reveal selected public card" }).click();

    expect(onReveal).toHaveBeenCalledWith({
      kind: "public",
      cardId: "public-1",
    });
  });

  test("renders nothing without a selected target", () => {
    const { container } = render(
      <ActionDock target={null} disabled={false} onReveal={() => undefined} />,
    );

    expect(container.childElementCount).toBe(0);
  });
});

describe("PlayerSeat", () => {
  const player: PublicPlayer = {
    id: "me",
    name: "Aldi",
    seat: 1,
    isHost: true,
    isWinner: false,
    isPlaying: true,
    hand: [{ id: "known-seven", isRevealed: false, number: 7 }],
    collection: [
      { id: "set-1", isRevealed: true, number: 4 },
      { id: "set-2", isRevealed: true, number: 4 },
      { id: "set-3", isRevealed: true, number: 4 },
    ],
  };

  test("keeps the viewer seat selectable for legal self-reveals", () => {
    const onSelect = vi.fn();

    renderCard(
      <PlayerSeat
        player={player}
        position="south"
        isViewer
        canSelect
        selected={false}
        onSelect={onSelect}
      />,
    );

    screen.getByRole("button", { name: "Select Aldi" }).click();
    expect(onSelect).toHaveBeenCalledWith(player);
    expect(screen.getByText(/1 set/)).toBeDefined();
    expect(screen.getByText("Active turn")).toBeDefined();
    expect(screen.getByRole("img", { name: "Your card 7" })).toBeDefined();
  });

  test("disables target selection when reveal actions are unavailable", () => {
    renderCard(
      <PlayerSeat
        player={player}
        position="south"
        isViewer
        canSelect={false}
        selected={false}
        onSelect={() => undefined}
      />,
    );

    expect(
      (screen.getByRole("button", { name: "Select Aldi" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });
});

describe("GameTable", () => {
  const player = (
    id: string,
    seat: number,
    overrides: Partial<PublicPlayer> = {},
  ): PublicPlayer => ({
    id,
    name: id === "me" ? "Aldi" : id[0].toUpperCase() + id.slice(1),
    seat,
    isHost: id === "me",
    isWinner: false,
    isPlaying: id === "me",
    hand: [
      id === "me"
        ? { id: `${id}-1`, isRevealed: false, number: 4 }
        : { id: `${id}-1`, isRevealed: false },
    ],
    collection: [],
    ...overrides,
  });

  const gameState = (
    overrides: Partial<PublicGameState> = {},
  ): PublicGameState => ({
    gameId: "N7K2",
    gameStage: "stage:in-game",
    gameSubStage: "sub:playing",
    timestamp: 1,
    viewerId: "me",
    players: [
      player("me", 1),
      player("maya", 2, { isPlaying: false }),
      player("noah", 3, { isPlaying: false }),
      player("zara", 4, { isPlaying: false }),
    ],
    publicCards: [{ id: "public-1", isRevealed: false }],
    messages: [],
    ...overrides,
  });

  const renderGame = (
    state: PublicGameState,
    onAction: (action: MultiplayerAction, data?: unknown) => void = () => undefined,
  ) =>
    render(
      <ChakraProvider value={defaultSystem}>
        <GameTable state={state} actionPending={false} onAction={onAction} />
      </ChakraProvider>,
    );

  test("translates selected player and public-card targets to existing actions", () => {
    const onAction = vi.fn();
    renderGame(gameState(), onAction);

    fireEvent.click(screen.getByRole("button", { name: "Select Maya" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Reveal Maya's lowest card" }),
    );
    expect(onAction).toHaveBeenCalledWith("reveal-player", {
      targetPlayerId: "maya",
      minMax: "min",
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Select hidden public card 1" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Reveal selected public card" }),
    );
    expect(onAction).toHaveBeenCalledWith("reveal-public", {
      cardId: "public-1",
    });
  });

  test("preserves legal self-targeting", () => {
    const onAction = vi.fn();
    renderGame(gameState(), onAction);

    fireEvent.click(screen.getByRole("button", { name: "Select Aldi" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Reveal Aldi's highest card" }),
    );

    expect(onAction).toHaveBeenCalledWith("reveal-player", {
      targetPlayerId: "me",
      minMax: "max",
    });
  });

  test("clears a selected target when the server timestamp advances", () => {
    const { rerender } = renderGame(gameState());

    fireEvent.click(screen.getByRole("button", { name: "Select Maya" }));
    expect(
      screen.getByRole("button", { name: "Reveal Maya's lowest card" }),
    ).toBeDefined();

    rerender(
      <ChakraProvider value={defaultSystem}>
        <GameTable
          state={gameState({ timestamp: 2 })}
          actionPending={false}
          onAction={() => undefined}
        />
      </ChakraProvider>,
    );

    expect(
      screen.queryByRole("button", { name: "Reveal Maya's lowest card" }),
    ).toBeNull();
  });

  test("keeps the single status message stable across timestamp-only polls", () => {
    const { rerender } = renderGame(gameState());
    const initialMessage = screen.getByRole("status").textContent;

    rerender(
      <ChakraProvider value={defaultSystem}>
        <GameTable
          state={gameState({ timestamp: 2 })}
          actionPending={false}
          onAction={() => undefined}
        />
      </ChakraProvider>,
    );

    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(screen.getByRole("status").textContent).toBe(initialMessage);
  });

  test("tracks a confirmed reveal even when the server timestamp is unchanged", () => {
    const { rerender } = renderGame(gameState());

    fireEvent.click(screen.getByRole("button", { name: "Select Maya" }));
    rerender(
      <ChakraProvider value={defaultSystem}>
        <GameTable
          state={gameState({
            publicCards: [{ id: "public-1", isRevealed: true, number: 7 }],
          })}
          actionPending={false}
          onAction={() => undefined}
        />
      </ChakraProvider>,
    );

    expect(screen.getByLabelText("Current challenge cards").textContent).toBe(
      "7",
    );
    expect(
      screen.queryByRole("button", { name: "Reveal Maya's lowest card" }),
    ).toBeNull();
  });

  test("keeps observed challenge order and clears it after settlement", async () => {
    const initial = gameState();
    const { rerender } = renderGame(initial);

    rerender(
      <ChakraProvider value={defaultSystem}>
        <GameTable
          state={gameState({
            timestamp: 2,
            publicCards: [{ id: "public-1", isRevealed: true, number: 7 }],
          })}
          actionPending={false}
          onAction={() => undefined}
        />
      </ChakraProvider>,
    );

    rerender(
      <ChakraProvider value={defaultSystem}>
        <GameTable
          state={gameState({
            timestamp: 3,
            players: [
              player("me", 1),
              player("maya", 2, {
                isPlaying: false,
                hand: [{ id: "maya-1", isRevealed: true, number: 7 }],
              }),
              player("noah", 3, { isPlaying: false }),
              player("zara", 4, { isPlaying: false }),
            ],
            publicCards: [{ id: "public-1", isRevealed: true, number: 7 }],
          })}
          actionPending={false}
          onAction={() => undefined}
        />
      </ChakraProvider>,
    );

    await waitFor(() => {
      const ribbon = screen.getByLabelText("Current challenge cards");
      expect(ribbon.textContent).toBe("77");
    });

    rerender(
      <ChakraProvider value={defaultSystem}>
        <GameTable
          state={gameState({ timestamp: 4 })}
          actionPending={false}
          onAction={() => undefined}
        />
      </ChakraProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("0 of 3 revealed")).toBeDefined();
    });
  });

  test("shows a waiting placeholder when only one player is seated", () => {
    renderGame(
      gameState({
        gameStage: "stage:lobby",
        gameSubStage: null,
        players: [player("me", 1, { isPlaying: false })],
      }),
    );

    expect(screen.getByText("Waiting for players")).toBeDefined();
  });
});
