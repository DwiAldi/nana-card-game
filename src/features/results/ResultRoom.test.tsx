// @vitest-environment happy-dom
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import type { PublicGameState } from "@/types";
import { ResultRoom } from "./ResultRoom";
import { RecoveryClock } from "@/features/room-recovery/RoomRecovery";
import { RevealTimerSettings } from "@/features/reveal-timer/RevealTimerSettings";

const state = (): PublicGameState => ({
  gameId: "room1234", gameStage: "stage:game-over", gameSubStage: null, timestamp: 1,
  roundNumber: 6, roundResult: { roundNumber: 6, winnerId: "maya", reason: "three-sets" }, viewerId: "me",
  players: [
    { id: "me", name: "Aldi", seat: 1, wins: 2, isHost: true, isPlaying: false, isWinner: false, isReady: false, rematchReady: false, isConnected: true, hand: [{ id: "private", isRevealed: false, number: 11 }], collection: [] },
    { id: "maya", name: "Maya", seat: 2, wins: 3, isHost: false, isPlaying: false, isWinner: true, isReady: false, rematchReady: false, isConnected: true, hand: [{ id: "hidden", isRevealed: false }], collection: [1, 4, 9].flatMap(number => Array.from({ length: 3 }, (_, i) => ({ id: `${number}-${i}`, number, isRevealed: true as const }))) },
  ], publicCards: [], messages: [],
});
const renderResult = (game = state(), extras = {}) => render(<ChakraProvider value={defaultSystem}><ResultRoom state={game} actionPending={false} onAction={() => undefined} {...extras} /></ChakraProvider>);

test("in-flow timer edit sits beside rematch readiness and confirmed saves retain all winner artwork", () => {
  const game = state(); game.revealTimerSeconds = 0; game.timerRevision = 0;
  const tree = (s: PublicGameState) => <ChakraProvider value={defaultSystem}><ResultRoom state={s} actionPending={false} onAction={vi.fn()}
    timerControls={<RevealTimerSettings state={s} pending={false} onSave={vi.fn()} />} /></ChakraProvider>;
  const view = render(tree(game)); const images = [...view.container.querySelectorAll("img")];
  const select = screen.getByRole("combobox", { name: "Time per reveal" });
  expect(select.closest("section")?.parentElement?.querySelector('button[aria-pressed]')?.textContent).toBe("Ready for rematch");
  expect(screen.getAllByRole("list")).toHaveLength(1);
  fireEvent.change(select, { target: { value: "60" } });
  view.rerender(tree({ ...game, timerRevision: 1, revealTimerSeconds: 60, players: game.players.map(p => ({ ...p, rematchReady: false })) }));
  view.container.querySelectorAll("img").forEach((image, index) => expect(image).toBe(images[index]));
  expect((select as HTMLSelectElement).value).toBe("60");
  expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
});

test("reaction confirmation and local expiry keep all nine winner art nodes and focus; excluded winner has no bubble", () => {
  vi.useFakeTimers();
  try {
    const game = state(); game.serverNow = 1000;
    const tree = (s: PublicGameState) => <ChakraProvider value={defaultSystem}><RecoveryClock state={s}><ResultRoom state={s} actionPending={false} onAction={vi.fn()} reactionControls={<button>React</button>} /></RecoveryClock></ChakraProvider>;
    const view = render(tree(game)); const images = [...view.container.querySelectorAll("img")];
    const expectSameImages = () => { expect(view.container.querySelectorAll("img")).toHaveLength(9); view.container.querySelectorAll("img").forEach((image, index) => expect(image).toBe(images[index])); };
    const trigger = screen.getByRole("button", { name: "React" }); trigger.focus();
    const next = structuredClone(game); next.players[1].reaction = { id: "new", kind: "love", expiresAt: 2250 };
    view.rerender(tree(next)); expect(screen.getByText("Love it")).toBeDefined();
    expect(document.activeElement).toBe(trigger); expectSameImages();
    act(() => vi.advanceTimersByTime(1250)); expect(screen.queryByText("Love it")).toBeNull();
    expectSameImages();
    const excluded = structuredClone(next); excluded.players[1].reaction!.expiresAt = 5000;
    excluded.players[1].recovery = { controller: "human", excluded: true, controlRevision: 1, returnRequested: false };
    view.rerender(tree(excluded)); expect(screen.queryByText("Love it")).toBeNull();
    expectSameImages();
    view.unmount();
  } finally { vi.useRealTimers(); }
});

test("outgoing winner artwork stays mounted while rematch counts omit that seat", () => {
  const game = state(); const view = renderResult(game);
  const image = view.container.querySelector("img");
  game.players[1].recovery = { controller: "human", controlRevision: 2, excluded: true, returnRequested: false };
  view.rerender(<ChakraProvider value={defaultSystem}><ResultRoom state={{ ...game }} actionPending={false} onAction={() => undefined} /></ChakraProvider>);
  expect(view.container.querySelector("img")).toBe(image);
  expect(view.container.querySelectorAll("img")).toHaveLength(9);
  expect(screen.getByText("Leaving next round")).toBeDefined();
  expect(screen.getByText("0 of 1 ready for rematch")).toBeDefined();
});
test("bots are automatically ready despite owner presence; confirmed handback resets Start gate", () => {
  const game = state(); game.players[0].rematchReady = true;
  game.players[1].isConnected = false;
  game.players[1].recovery = { controller: "bot", controlRevision: 2, excluded: false, returnRequested: false };
  const view = renderResult(game);
  expect((screen.getByRole("button", { name: "Start rematch" }) as HTMLButtonElement).disabled).toBe(false);
  expect(screen.getByText("2 of 2 ready for rematch")).toBeDefined();
  game.players[1].recovery.returnRequested = true;
  view.rerender(<ChakraProvider value={defaultSystem}><ResultRoom state={{ ...game }} actionPending={false} onAction={() => undefined} /></ChakraProvider>);
  expect((screen.getByRole("button", { name: "Start rematch" }) as HTMLButtonElement).disabled).toBe(true);
});

test("shows the three-set winner with all nine public faces, no hidden hands, and one roster", () => {
  const { container } = renderResult();
  const heading = screen.getByRole("heading", { name: "Maya wins!" });
  expect(document.activeElement).toBe(heading);
  expect(screen.getByText("Collected three complete sets.")).toBeDefined();
  expect(container.querySelectorAll('img[src^="/img/nana/card_"]')).toHaveLength(9);
  expect(container.querySelector('img[src="/img/nana/card_11.png"]')).toBeNull();
  expect(container.querySelector('img[src="/img/nana/card_back.png"]')).toBeNull();
  expect(screen.getAllByText("Maya")).toHaveLength(1);
});

test("ready/unready sends only the viewer vote with the current round", () => {
  const onAction = vi.fn();
  const game = state();
  const { rerender } = renderResult(game, { onAction });
  fireEvent.click(screen.getByRole("button", { name: "Ready for rematch" }));
  expect(onAction).toHaveBeenCalledWith("rematch-ready", { roundNumber: 6, isReady: true });
  game.players[0].rematchReady = true;
  rerender(<ChakraProvider value={defaultSystem}><ResultRoom state={game} actionPending={false} onAction={onAction} /></ChakraProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Not ready" }));
  expect(onAction).toHaveBeenLastCalledWith("rematch-ready", { roundNumber: 6, isReady: false });
});

test("host Start requires every vote and connected seat; guests cannot start", () => {
  const onAction = vi.fn();
  const game = state();
  const { rerender } = renderResult(game, { onAction });
  expect((screen.getByRole("button", { name: "Start rematch" }) as HTMLButtonElement).disabled).toBe(true);
  for (const player of game.players) player.rematchReady = true;
  rerender(<ChakraProvider value={defaultSystem}><ResultRoom state={game} actionPending={false} onAction={onAction} /></ChakraProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Start rematch" }));
  expect(onAction).toHaveBeenCalledWith("rematch-start", { roundNumber: 6 });
  game.players[1].isConnected = false;
  rerender(<ChakraProvider value={defaultSystem}><ResultRoom state={game} actionPending={false} onAction={onAction} /></ChakraProvider>);
  expect((screen.getByRole("button", { name: "Start rematch" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText("Maya is disconnected.")).toBeDefined();
  game.viewerId = "maya";
  rerender(<ChakraProvider value={defaultSystem}><ResultRoom state={game} actionPending={false} onAction={onAction} /></ChakraProvider>);
  expect(screen.queryByRole("button", { name: "Start rematch" })).toBeNull();
});

test("pending and lost connection disable votes and surface adjacent errors", () => {
  renderResult(state(), { actionPending: true, connectionError: "Reconnecting…", actionError: "The room changed." });
  expect((screen.getByRole("button", { name: "Ready for rematch" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText("Reconnecting…")).toBeDefined();
  expect(screen.getByRole("alert").textContent).toBe("The room changed.");
});

test.each([{ reason: "sevens" as const, numbers: [7], text: "Collected a set of 7s." }, { reason: "sum-seven" as const, numbers: [3, 4], text: "Collected two sets whose numbers add up to 7." }])("renders $reason using its actual collected triplets", ({ reason, numbers, text }) => {
  const game = state();
  game.roundResult!.reason = reason;
  game.players[1].collection = numbers.flatMap(number => Array.from({ length: 3 }, (_, i) => ({ id: `${number}-${i}`, number, isRevealed: true as const })));
  const { container } = renderResult(game);
  expect(screen.getByText(text)).toBeDefined();
  expect(container.querySelectorAll("img")).toHaveLength(numbers.length * 3);
});

test("a missing winner never invents a result or enables a rematch", () => {
  const game = state(); delete game.roundResult; game.players[1].isWinner = false;
  renderResult(game);
  expect(screen.getByRole("heading", { name: "Round complete" })).toBeDefined();
  expect((screen.getByRole("button", { name: "Start rematch" }) as HTMLButtonElement).disabled).toBe(true);
});

test("a repeated poll does not steal focus from a rematch control", () => {
  const game = state();
  const { rerender } = renderResult(game);
  const vote = screen.getByRole("button", { name: "Ready for rematch" });
  vote.focus();
  rerender(<ChakraProvider value={defaultSystem}><ResultRoom state={{ ...game }} actionPending={false} onAction={() => undefined} /></ChakraProvider>);
  expect(document.activeElement).toBe(vote);
});

test("restores focus after a pending readiness request disables the native control", () => {
  const game = state();
  const { rerender } = renderResult(game);
  const vote = screen.getByRole("button", { name: "Ready for rematch" });
  vote.focus(); fireEvent.click(vote);
  rerender(<ChakraProvider value={defaultSystem}><ResultRoom state={game} actionPending onAction={() => undefined} /></ChakraProvider>);
  document.body.tabIndex = -1;
  document.body.focus();
  expect(document.activeElement).toBe(document.body);
  game.players[0].rematchReady = true;
  rerender(<ChakraProvider value={defaultSystem}><ResultRoom state={game} actionPending={false} onAction={() => undefined} /></ChakraProvider>);
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Not ready" }));
  document.body.removeAttribute("tabindex");
});
