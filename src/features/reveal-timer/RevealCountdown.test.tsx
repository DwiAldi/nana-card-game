// @vitest-environment happy-dom
import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { PublicGameState } from "@/types";
import { RecoveryClock } from "@/features/room-recovery/RoomRecovery";
import { recordResponseTiming } from "@/lib/client-server-clock";
import { RevealCountdown } from "./RevealCountdown";

const room = (): PublicGameState => ({ gameId: "r", gameStage: "stage:in-game", gameSubStage: "sub:playing", roundNumber: 1,
  viewerId: "host", timestamp: 1, serverNow: 1000, revealTimerSeconds: 30, timerRevision: 1,
  revealChoice: { id: "a".repeat(24), playerId: "host", roundNumber: 1, controlRevision: 0, expiresAt: 4000, startedByTimeout: false },
  players: [{ id: "host", name: "Host", seat: 1, isHost: true, isReady: true, isConnected: true, isWinner: false, isPlaying: true, hand: [], collection: [] }], publicCards: [], messages: [] });
afterEach(() => vi.useRealTimers());

test("shared clock counts authoritative deadline, stops at zero, preserves board/focus, cleans up", () => {
  vi.useFakeTimers(); const state = room(); const childRender = vi.fn();
  function Board() { childRender(); return <button>Confirmed board</button>; }
  const tree = (s = state) => <RecoveryClock state={s}><Board /><RevealCountdown state={s} playerId="host" /></RecoveryClock>;
  const view = render(tree()); const board = screen.getByText("Confirmed board"); board.focus();
  expect(screen.getByText("3s to reveal")).toBeDefined(); expect(vi.getTimerCount()).toBe(1);
  act(() => vi.advanceTimersByTime(1000)); expect(screen.getByText("2s to reveal")).toBeDefined(); expect(childRender).toHaveBeenCalledTimes(1);
  vi.setSystemTime(new Date("2040-01-01"));
  view.rerender(tree({ ...state, serverNow: 500 })); expect(screen.getByText("2s to reveal")).toBeDefined();
  act(() => vi.advanceTimersByTime(2000)); expect(screen.getByText("Time up · updating…")).toBeDefined();
  expect(vi.getTimerCount()).toBe(0); expect(document.activeElement).toBe(board); expect(state.players[0].isPlaying).toBe(true);
  view.unmount(); expect(vi.getTimerCount()).toBe(0);
});

test("late transport and reload never restart full duration", () => {
  vi.useFakeTimers(); const state = room(); act(() => vi.advanceTimersByTime(2500)); recordResponseTiming(state, 0, performance.now());
  const view = render(<RecoveryClock state={state}><RevealCountdown state={state} playerId="host" /></RecoveryClock>);
  expect(screen.getByText("1s to reveal")).toBeDefined(); view.unmount();
  act(() => vi.advanceTimersByTime(500));
  const reload = render(<RecoveryClock state={state}><RevealCountdown state={state} playerId="host" /></RecoveryClock>);
  expect(screen.getByText("Time up · updating…")).toBeDefined(); reload.unmount(); expect(vi.getTimerCount()).toBe(0);
});

test.each(["off", "settling", "lobby", "other seat", "round", "controller", "inactive"])("no running countdown for %s", reason => {
  const state = room(); let playerId = "host";
  if (reason === "off") state.revealTimerSeconds = 0;
  if (reason === "settling") state.gameSubStage = "sub:next-turn";
  if (reason === "lobby") state.gameStage = "stage:lobby";
  if (reason === "other seat") playerId = "guest";
  if (reason === "round") state.roundNumber = 2;
  if (reason === "controller") state.revealChoice!.controlRevision = 1;
  if (reason === "inactive") state.players[0].isPlaying = false;
  const { container } = render(<RecoveryClock state={state}><RevealCountdown state={state} playerId={playerId} /></RecoveryClock>);
  expect(container.textContent).toBe("");
});
