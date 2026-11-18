// @vitest-environment happy-dom
import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { PublicGameState } from "@/types";
import { RecoveryClock } from "@/features/room-recovery/RoomRecovery";
import { TimerAnnouncements } from "./TimerAnnouncements";
const room = (): PublicGameState => ({ gameId: "r", gameStage: "stage:in-game", gameSubStage: "sub:playing", roundNumber: 1,
  viewerId: "host", timestamp: 1, serverNow: 1000, revealTimerSeconds: 30, timerRevision: 1,
  revealChoice: { id: "a".repeat(24), playerId: "host", roundNumber: 1, controlRevision: 0, expiresAt: 2000, startedByTimeout: false },
  players: [{ id: "host", name: "Host", seat: 1, isHost: true, isReady: true, isConnected: true, isWinner: false, isPlaying: true, hand: [], collection: [] }], publicCards: [], messages: [] });
afterEach(() => vi.useRealTimers());
test("initial skip, once-only confirmed config/timeout; ticks/polls/controller replacement never replay", async () => {
  vi.useFakeTimers(); let state = room();
  const tree = () => <RecoveryClock state={state}><TimerAnnouncements state={state} /></RecoveryClock>;
  const view = render(tree()); const region = screen.getByRole("status"); expect(region.textContent).toBe("");
  const observer = vi.fn(); const mutations = new MutationObserver(observer); mutations.observe(region, { childList: true });
  state = { ...state, timerRevision: 2, revealTimerSeconds: 60 }; view.rerender(tree());
  expect(region.textContent).toBe("Time per reveal changed to 60 seconds.");
  act(() => vi.advanceTimersByTime(1000));
  state = { ...state, serverNow: 2000, revealChoice: { ...state.revealChoice!, id: "b".repeat(24), expiresAt: 62000, startedByTimeout: true } }; view.rerender(tree());
  expect(region.textContent).toBe("Time up. Host’s turn.");
  const current = region.firstChild;
  await act(async () => {}); expect(observer).toHaveBeenCalledTimes(1); observer.mockClear();
  state = { ...state, revealChoice: { ...state.revealChoice!, id: "c".repeat(24), controlRevision: 1 }, players: state.players.map(p => ({ ...p, recovery: { controller: "human", controlRevision: 1, excluded: false, returnRequested: false } })) }; view.rerender(tree());
  act(() => vi.advanceTimersByTime(3000)); view.rerender(tree()); expect(region.firstChild).toBe(current);
  await act(async () => {}); expect(observer).not.toHaveBeenCalled();
  mutations.disconnect(); view.unmount(); expect(vi.getTimerCount()).toBe(0);
});
test.each(["initial timeout", "offline catchup", "expired backlog", "round change", "normal turn", "no preceding choice"])("skips %s announcements", reason => {
  vi.useFakeTimers(); let state = room();
  if (reason === "initial timeout") state.revealChoice!.startedByTimeout = true;
  if (reason === "no preceding choice") delete state.revealChoice;
  let error = reason === "offline catchup" ? "Offline" : "";
  const tree = () => <RecoveryClock state={state}><TimerAnnouncements state={state} connectionError={error} /></RecoveryClock>;
  const view = render(tree()); expect(screen.getByRole("status").textContent).toBe("");
  act(() => vi.advanceTimersByTime(reason === "expired backlog" ? 10000 : 1000));
  state = { ...state, serverNow: 2000, roundNumber: reason === "round change" ? 2 : 1,
    revealChoice: { ...room().revealChoice!, id: "b".repeat(24), expiresAt: reason === "expired backlog" ? 3000 : 32000,
      roundNumber: reason === "round change" ? 2 : 1, startedByTimeout: !["normal turn", "initial timeout"].includes(reason) } };
  error = ""; view.rerender(tree()); expect(screen.getByRole("status").textContent).toBe("");
  view.unmount(); expect(vi.getTimerCount()).toBe(0);
});

test("offline configuration catchup is silent; next live confirmed revision announces Off once", () => {
  let state = room(); let connectionError = "";
  const tree = () => <TimerAnnouncements state={state} connectionError={connectionError} />;
  const view = render(tree()); connectionError = "Offline"; view.rerender(tree());
  state = { ...state, timerRevision: 2, revealTimerSeconds: 90 }; view.rerender(tree());
  connectionError = ""; view.rerender(tree()); expect(screen.getByRole("status").textContent).toBe("");
  state = { ...state, timerRevision: 3, revealTimerSeconds: 0, revealChoice: undefined }; view.rerender(tree());
  expect(screen.getByRole("status").textContent).toBe("Time per reveal changed to Off.");
  const node = screen.getByRole("status").firstChild; view.rerender(tree()); expect(screen.getByRole("status").firstChild).toBe(node);
});
