// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import NanaCard from "@/components/NanaCard";
import type { MultiplayerAction, PublicGameState, PublicPlayer } from "@/types";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, test, vi } from "vitest";
import { ChallengeRibbon } from "./ChallengeRibbon";
import { TurnHud } from "./TurnHud";
import { PlayerSeat } from "./PlayerSeat";
import { GameTable } from "./GameTable";
import { RecoveryClock } from "@/features/room-recovery/RoomRecovery";

const renderCard = (card: ReactNode) =>
  render(<ChakraProvider value={defaultSystem}>{card}</ChakraProvider>);

test.each([2, 3, 4, 5, 6])("%s seats: countdown stays by active identity, ticks and config snapshots retain artwork and controls", count => {
  vi.useFakeTimers();
  try {
    const player: PublicPlayer = { id: "me", name: "Long active player name that wraps", seat: 1, isHost: true, isConnected: true, isReady: false, isWinner: false, isPlaying: true, hand: [{ id: "own", number: 7, isRevealed: false }], collection: [] };
    const state: PublicGameState = { gameId: "r", viewerId: "me", gameStage: "stage:in-game", gameSubStage: "sub:playing", timestamp: 1, serverNow: 1000, revealTimerSeconds: 30, timerRevision: 1,
      revealChoice: { id: "a".repeat(24), playerId: "me", roundNumber: 1, controlRevision: 0, expiresAt: 3000, startedByTimeout: false },
      players: [player, ...Array.from({ length: count - 1 }, (_, i) => ({ ...player, id: `guest-${i}`, name: `Guest ${i}`, seat: i + 2, isPlaying: false, isHost: false, hand: [] }))], publicCards: [{ id: "public", isRevealed: false }], messages: [] };
    const onAction = vi.fn();
    const tree = (s = state) => <ChakraProvider value={defaultSystem}><RecoveryClock state={s}><GameTable state={s} actionPending={false} onAction={onAction} reactionControls={<button>React</button>} /></RecoveryClock></ChakraProvider>;
    const view = render(tree()); const images = [...view.container.querySelectorAll("img")];
    expect(screen.getByText("2s to reveal").closest("header")?.querySelector("h2")?.textContent).toContain(player.name);
    expect(screen.getByText("Time per reveal · 30 seconds").closest("[data-viewer]")).not.toBeNull();
    const react = screen.getByRole("button", { name: "React" }); react.focus();
    act(() => vi.advanceTimersByTime(2000));
    expect(screen.getByText("Time up · updating…")).toBeDefined(); expect(onAction).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(react); expect(screen.getByText("Active turn")).toBeDefined();
    view.rerender(tree({ ...state, revision: 2 }));
    view.container.querySelectorAll("img").forEach((image, index) => expect(image).toBe(images[index]));
    view.unmount(); expect(vi.getTimerCount()).toBe(0);
  } finally { vi.useRealTimers(); }
});

test("viewer social controls live beside the hand and sending/expiry preserve all card nodes", () => {
  vi.useFakeTimers();
  try {
    const player: PublicPlayer = { id: "me", name: "Maya", seat: 1, isHost: true, isConnected: true, isReady: false, isWinner: false, isPlaying: true, hand: [{ id: "own", number: 7, isRevealed: false }], collection: [] };
    const state: PublicGameState = { gameId: "r", viewerId: "me", gameStage: "stage:in-game", gameSubStage: "sub:playing", timestamp: 1, serverNow: 1000, players: [player, { ...player, id: "guest", seat: 2, name: "Guest", isHost: false, isPlaying: false, hand: [] }], publicCards: [{ id: "public", isRevealed: false }], messages: [] };
    const tree = (s: PublicGameState) => <ChakraProvider value={defaultSystem}><RecoveryClock state={s}><GameTable state={s} actionPending={false} onAction={vi.fn()} reactionControls={<button>React</button>} /></RecoveryClock></ChakraProvider>;
    const view = render(tree(state)); const images = [...view.container.querySelectorAll("img")];
    const expectSameImages = () => { expect(view.container.querySelectorAll("img")).toHaveLength(images.length); view.container.querySelectorAll("img").forEach((image, index) => expect(image).toBe(images[index])); };
    expect(screen.getByRole("button", { name: "React" }).closest("[data-viewer]")).not.toBeNull();
    const next = structuredClone(state); next.players[0].reaction = { id: "new", kind: "nice", expiresAt: 2250 };
    view.rerender(tree(next)); expect(screen.getByText("Nice one!")).toBeDefined();
    expectSameImages();
    act(() => vi.advanceTimersByTime(1250)); expect(screen.queryByText("Nice one!")).toBeNull();
    expectSameImages();
    view.unmount();
  } finally { vi.useRealTimers(); }
});

test("uses the approved local table texture with a solid-color fallback", () => {
  const css = readFileSync(resolve("src/features/game-table/components/game-table.module.css"), "utf8");
  const asset = readFileSync(resolve("public/img/table/nana-felt.webp"));
  expect(asset.subarray(0, 4).toString()).toBe("RIFF");
  expect(css).toMatch(/\.table\s*\{[^}]*--nana-night-felt[^}]*nana-felt\.webp/);
});

describe("NanaCard", () => {
  test("keeps the face mounted when a reveal changes action availability", () => {
    const props = { cardId: "own-7", number: 7, isRevealed: true, w: "44px", h: "68px", label: "Your card 7", onClick: () => undefined };
    const { container, rerender } = renderCard(<NanaCard {...props} interactive />);
    const face = container.querySelector('img[src="/img/nana/card_7.png"]');
    rerender(<ChakraProvider value={defaultSystem}><NanaCard {...props} interactive={false} /></ChakraProvider>);
    expect(container.querySelector('img[src="/img/nana/card_7.png"]')).toBe(face);
  });

  test("renders an already-known face without an entrance flip", () => {
    const { container } = renderCard(<NanaCard cardId="known" number={7} isRevealed interactive={false} w="44px" h="68px" label="Known card 7" onClick={() => undefined} />);
    const faceLayer = container.querySelector('img[src="/img/nana/card_7.png"]')?.parentElement?.parentElement;
    expect(faceLayer?.style.transform ?? "").not.toContain("180deg");
  });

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
  test("shows revealed card artwork without a separate numeral", () => {
    const { container } = renderCard(
      <ChallengeRibbon
        cards={[{ id: "a", number: 7 }]}
        status="settling"
      />,
    );

    expect(screen.getByText("Checking the challenge…")).toBeDefined();
    expect(screen.getAllByTestId("challenge-slot")).toHaveLength(3);
    const slot = screen.getAllByTestId("challenge-slot")[0];
    expect(slot.getAttribute("aria-label")).toBe("Card 7");
    expect(slot.querySelector('img[src="/img/nana/card_7.png"]')).not.toBeNull();
    expect(slot.textContent).toBe("");
    expect(container.querySelectorAll('img[src="/img/nana/card_7.png"]')).toHaveLength(1);
  });
});

describe("PlayerSeat", () => {
  const player: PublicPlayer = {
    id: "me",
    name: "Aldi",
    seat: 1,
    isReady: false,
    isConnected: true,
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

  test("shows the viewer's collection face-up and allows the last hidden card", () => {
    const onReveal = vi.fn();

    renderCard(
      <PlayerSeat
        player={player}
        position="south"
        isViewer
        canReveal
        revealPending={false}
        onReveal={onReveal}
      />,
    );

    screen.getByRole("button", { name: "Reveal Aldi's last hidden card" }).click();
    expect(onReveal).toHaveBeenCalledWith("min");
    expect(screen.getByText(/1 set/)).toBeDefined();
    expect(screen.getByText("Active turn")).toBeDefined();
    expect(screen.getByRole("group", { name: "Set of 4s" }).querySelectorAll('[role="img"]')).toHaveLength(3);
    expect(screen.getByText("Collected sets")).toBeDefined();
    expect(screen.getByText("4 × 3")).toBeDefined();
  });

  test("shows an opponent's collected set without exposing hidden hand numbers", () => {
    renderCard(
      <PlayerSeat
        player={{ ...player, name: "Maya", isPlaying: false, hand: [{ id: "unknown", isRevealed: false }] }}
        position="north"
        isViewer={false}
        canReveal={false}
        revealPending={false}
        onReveal={() => undefined}
      />,
    );

    expect(screen.getByRole("group", { name: "Maya's collected sets" })).toBeDefined();
    expect(screen.getAllByRole("img", { name: "Collected card 4" })).toHaveLength(3);
    expect(screen.getByRole("img", { name: "Hidden Maya card" })).toBeDefined();
    expect(screen.queryByRole("button", { name: /Reveal Maya/ })).toBeNull();
  });

  test("keeps ten hidden opponent cards as distinct backs", () => {
    const hand = Array.from({ length: 10 }, (_, index) => ({
      id: `hidden-${index}`,
      isRevealed: false as const,
    }));
    const { container } = renderCard(
      <PlayerSeat
        player={{ ...player, id: "maya", name: "Maya", isPlaying: false, hand }}
        position="north"
        isViewer={false}
        canReveal
        revealPending={false}
        onReveal={() => undefined}
      />,
    );
    const handElement = screen.getByLabelText("Maya's hand");
    expect(handElement.querySelectorAll('[role="img"], button')).toHaveLength(10);
    expect(handElement.querySelectorAll('img[src="/img/nana/card_back.png"]')).toHaveLength(10);
    expect(container.querySelector('img[src="/img/nana/card_7.png"]')).toBeNull();
    expect(screen.getByRole("button", { name: "Reveal Maya's lowest card" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Reveal Maya's highest card" })).toBeDefined();
  });

  test("reflows the same card nodes when the hand width changes", () => {
    let resize!: (entries: { contentRect: { width: number } }[]) => void;
    const disconnect = vi.fn();
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: typeof resize) { resize = callback; }
      observe() {}
      disconnect() { disconnect(); }
    });
    const hand = Array.from({ length: 10 }, (_, i) => ({ id: `own-${i}`, number: i + 1, isRevealed: false as const }));
    const { unmount } = renderCard(<PlayerSeat player={{ ...player, hand }} position="south" isViewer canReveal revealPending={false} onReveal={() => undefined} />);
    const element = screen.getByLabelText("Aldi's hand");
    const images = [...element.querySelectorAll("img")];
    act(() => resize([{ contentRect: { width: 310 } }]));
    expect(element.getAttribute("data-measured")).toBe("true");
    const last = element.lastElementChild as HTMLElement;
    expect(last.style.top).toBe("6px");
    act(() => resize([{ contentRect: { width: 150 } }]));
    expect(parseFloat(last.style.top)).toBeGreaterThan(70);
    expect([...element.querySelectorAll("img")]).toEqual(images);
    unmount();
    expect(disconnect).toHaveBeenCalledOnce();
    expect(images).toHaveLength(20);
    vi.unstubAllGlobals();
  });

  test("only the two hidden edge cards act; pending action disables both", () => {
    const onReveal = vi.fn();
    renderCard(
      <PlayerSeat
        player={{ ...player, hand: [
          { id: "low", isRevealed: false, number: 2 },
          { id: "middle", isRevealed: false, number: 5 },
          { id: "high", isRevealed: false, number: 9 },
        ] }}
        position="south"
        isViewer
        canReveal
        revealPending
        onReveal={onReveal}
      />,
    );
    expect(screen.getByRole("img", { name: "Your card 5" })).toBeDefined();
    expect(screen.getByLabelText("Aldi's hand").style.getPropertyValue("--hand-count")).toBe("3");
    expect(screen.queryByRole("button", { name: /Your card 5/ })).toBeNull();
    expect((screen.getByRole("button", { name: "Reveal Aldi's lowest card" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Reveal Aldi's highest card" }) as HTMLButtonElement).disabled).toBe(true);
  });

  test("uses the remaining hidden ends after an earlier card is revealed", () => {
    const onReveal = vi.fn();
    renderCard(
      <PlayerSeat
        player={{ ...player, hand: [
          { id: "revealed", isRevealed: true, number: 2 },
          { id: "lowest", isRevealed: false, number: 4 },
          { id: "middle", isRevealed: false, number: 5 },
          { id: "highest", isRevealed: false, number: 9 },
        ] }}
        position="south"
        isViewer
        canReveal
        revealPending={false}
        onReveal={onReveal}
      />,
    );
    screen.getByRole("button", { name: "Reveal Aldi's lowest card" }).click();
    screen.getByRole("button", { name: "Reveal Aldi's highest card" }).click();
    expect(onReveal.mock.calls).toEqual([["min"], ["max"]]);
    expect(screen.getByRole("img", { name: "Your card 2" })).toBeDefined();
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
    isReady: id !== "me",
    isConnected: true,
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

  test("reveals player edge cards and public cards with existing action payloads", () => {
    const onAction = vi.fn();
    renderGame(gameState({players: [
      player("me", 1),
      player("maya", 2, { isPlaying: false, hand: [
        { id: "maya-low", isRevealed: false },
        { id: "maya-high", isRevealed: false },
      ] }),
    ]}), onAction);

    fireEvent.click(
      screen.getByRole("button", { name: "Reveal Maya's lowest card" }),
    );
    expect(onAction).toHaveBeenCalledWith("reveal-player", {
      targetPlayerId: "maya",
      minMax: "min",
    });

    fireEvent.click(screen.getByRole("button", { name: "Reveal Maya's highest card" }));
    expect(onAction).toHaveBeenCalledWith("reveal-player", {
      targetPlayerId: "maya", minMax: "max",
    });
    fireEvent.click(screen.getByRole("button", { name: "Reveal public card 1" }));
    expect(onAction).toHaveBeenCalledWith("reveal-public", {
      cardId: "public-1",
    });
  });

  test("preserves legal self-targeting", () => {
    const onAction = vi.fn();
    renderGame(gameState(), onAction);

    fireEvent.click(screen.getByRole("button", { name: "Reveal Aldi's last hidden card" }));

    expect(onAction).toHaveBeenCalledWith("reveal-player", {
      targetPlayerId: "me",
      minMax: "min",
    });
  });

  test("recovery polls preserve compact hands and private faces while only confirmed handback unlocks reveals", () => {
    const state = gameState();
    const view = renderGame(state);
    const hand = screen.getByLabelText("Aldi's hand");
    const images = [...hand.querySelectorAll("img")];
    const rerender = () => view.rerender(<ChakraProvider value={defaultSystem}><GameTable state={{ ...state }} actionPending={false} onAction={() => undefined} /></ChakraProvider>);
    state.players[0].recovery = { controller: "bot", controlRevision: 3, returnRequested: false, excluded: false };
    rerender();
    expect(screen.getAllByRole("button", { name: /Reveal/ }).every(button => (button as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.getByRole("img", { name: "Your card 4" })).toBeDefined();
    expect(screen.getByLabelText("Aldi's hand")).toBe(hand);
    expect([...hand.querySelectorAll("img")]).toEqual(images);
    state.players[0].recovery.returnRequested = true; rerender();
    expect(screen.getAllByRole("button", { name: /Reveal/ }).every(button => (button as HTMLButtonElement).disabled)).toBe(true);
    state.players[0].recovery = { controller: "human", controlRevision: 5, returnRequested: false, excluded: false }; rerender();
    expect(screen.getByRole("button", { name: "Reveal Aldi's last hidden card" })).toBeDefined();
    expect([...hand.querySelectorAll("img")]).toEqual(images);
  });

  test("does not leave a selected target after the server timestamp advances", () => {
    const { rerender } = renderGame(gameState());
    expect(
      screen.getByRole("button", { name: "Reveal Maya's last hidden card" }),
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

    expect(screen.queryByRole("button", { name: "Select Maya" })).toBeNull();
    expect(screen.getByRole("button", { name: "Reveal Maya's last hidden card" })).toBeDefined();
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

    expect(screen.getByLabelText("Current challenge cards").querySelectorAll('img[src="/img/nana/card_7.png"]')).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Select Maya" })).toBeNull();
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
                 hand: [{ id: "maya-1", isRevealed: true, number: 3 }],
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
      expect(Array.from(ribbon.querySelectorAll('img[src^="/img/nana/card_"]:not([src$="card_back.png"])'), (image) => image.getAttribute("src")))
        .toEqual(["/img/nana/card_7.png", "/img/nana/card_3.png"]);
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
