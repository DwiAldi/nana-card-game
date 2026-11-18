// @vitest-environment happy-dom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { PublicGameState } from "@/types";
import { RoomRecovery, RecoveryClock } from "./RoomRecovery";
import { RecoveryAnnouncements } from "./RecoveryAnnouncements";
import { RecoveryBadge } from "./RecoveryBadge";
import { RevealCountdown } from "@/features/reveal-timer/RevealCountdown";
import { ReactionBubble } from "@/features/reactions/ReactionBubble";

const room = (): PublicGameState => ({ gameId: "r", gameStage: "stage:game-over", viewerId: "host", timestamp: 1, serverNow: 1000, players: [
  { id: "host", name: "Host", seat: 1, isHost: true, isReady: false, isConnected: true, isWinner: false, isPlaying: false, hand: [], collection: [] },
  { id: "guest", name: "Guest", seat: 2, isHost: false, isReady: false, isConnected: false, graceEndsAt: 1000, isWinner: false, isPlaying: false, hand: [], collection: [] },
], publicCards: [], messages: [] });
afterEach(() => vi.useRealTimers());
test("reveal/recovery/reaction deadlines share one schedule, expiry and state replacement clean it up", () => {
  vi.useFakeTimers(); const state = room(); state.gameStage = "stage:in-game"; state.gameSubStage = "sub:playing";
  state.players[0].isPlaying = true; state.players[1].graceEndsAt = 2500;
  state.players[0].reaction = { id: "reaction", kind: "nice", expiresAt: 2000 };
  state.revealTimerSeconds = 30;
  state.revealChoice = { id: "a".repeat(24), playerId: "host", roundNumber: 1, controlRevision: 0, expiresAt: 4000, startedByTimeout: false };
  const tree = (s = state) => <RecoveryClock state={s}><RecoveryBadge player={s.players[1]} /><ReactionBubble player={s.players[0]} /><RevealCountdown state={s} playerId="host" /></RecoveryClock>;
  const view = render(tree()); expect(vi.getTimerCount()).toBe(1);
  act(() => vi.advanceTimersByTime(1500)); expect(screen.getByText("Disconnected")).toBeDefined(); expect(screen.queryByText("Nice one!")).toBeNull();
  expect(screen.getByText("2s to reveal")).toBeDefined(); expect(vi.getTimerCount()).toBe(1);
  view.rerender(tree({ ...state, revealTimerSeconds: 0, revealChoice: undefined }));
  expect(vi.getTimerCount()).toBe(0); expect(screen.queryByText(/to reveal/)).toBeNull();
  view.unmount(); expect(vi.getTimerCount()).toBe(0);
});
test.each(["reconnect", "host transfer", "controller token"])("poll %s restores focus when it removes a focused confirmation", change => {
  const state = room();
  const tree = () => <RoomRecovery state={{ ...state }} actionPending={false} onAction={vi.fn()} />;
  const view = render(tree());
  fireEvent.click(screen.getByText("Room recovery"));
  const remove = screen.getByRole("button", { name: "Remove Guest" });
  fireEvent.click(remove);
  screen.getByRole("button", { name: change === "host transfer" ? "Cancel" : "Confirm removal" }).focus();
  if (change === "reconnect") state.players[1].isConnected = true;
  else if (change === "host transfer") { state.players[0].isHost = false; state.players[1].isHost = true; }
  else state.players[1].recovery = { controller: "human", controlRevision: 3, returnRequested: false, excluded: false };
  view.rerender(tree());
  expect(screen.queryByRole("button", { name: "Confirm removal" })).toBeNull();
  expect(document.activeElement).toBe(change === "controller token" ? remove : screen.getByText("Room recovery"));
});
test.each(["reconnect", "host transfer"])("poll %s never steals focus outside the invalidated confirmation", change => {
  const state = room();
  const tree = () => <><button>Elsewhere</button><RoomRecovery state={{ ...state }} actionPending={false} onAction={vi.fn()} /></>;
  const view = render(tree()); fireEvent.click(screen.getByText("Room recovery"));
  fireEvent.click(screen.getByRole("button", { name: "Remove Guest" }));
  screen.getByRole("button", { name: "Confirm removal" }).focus();
  const elsewhere = screen.getByText("Elsewhere"); elsewhere.focus();
  if (change === "reconnect") state.players[1].isConnected = true;
  else { state.players[0].isHost = false; state.players[1].isHost = true; }
  view.rerender(tree());
  expect(screen.queryByRole("button", { name: "Confirm removal" })).toBeNull();
  expect(document.activeElement).toBe(elsewhere);
});
test("confirmed exclusion clears removal confirmation and restores focus without stealing later focus", () => {
  const state = room(); const onAction = vi.fn();
  const tree = () => <><button>Elsewhere</button><RoomRecovery state={{ ...state }} actionPending={false} onAction={onAction} /></>;
  const view = render(tree()); fireEvent.click(screen.getByText("Room recovery"));
  fireEvent.click(screen.getByRole("button", { name: "Remove Guest" }));
  const confirm = screen.getByRole("button", { name: "Confirm removal" }); confirm.focus(); fireEvent.click(confirm);
  state.players[1].recovery = { controller: "human", controlRevision: 3, excluded: true, returnRequested: false };
  view.rerender(tree());
  expect(document.activeElement).toBe(screen.getByText("Room recovery"));
  expect(screen.queryByRole("button", { name: "Confirm removal" })).toBeNull();
  state.players[1].recovery.excluded = false;
  view.rerender(tree());
  expect(screen.queryByRole("button", { name: "Confirm removal" })).toBeNull();
  const elsewhere = screen.getByText("Elsewhere"); elsewhere.focus();
  view.rerender(tree()); expect(document.activeElement).toBe(elsewhere);
});
test("one native disclosure; removal requires confirmation and cancel restores focus", () => {
  const onAction = vi.fn(); const { container } = render(<RoomRecovery state={room()} actionPending={false} onAction={onAction} />);
  expect(container.querySelectorAll("details")).toHaveLength(1);
  fireEvent.click(screen.getByText("Room recovery"));
  const remove = screen.getByRole("button", { name: "Remove Guest" }); remove.focus(); fireEvent.click(remove);
  expect(onAction).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(document.activeElement).toBe(remove);
  fireEvent.click(remove); fireEvent.click(screen.getByRole("button", { name: "Confirm removal" }));
  expect(onAction).toHaveBeenCalledWith("remove-seat", { targetPlayerId: "guest" });
});
test("guests see status but no host actions; pending and offline controls are disabled", () => {
  const state = room(); state.viewerId = "guest";
  const view = render(<RoomRecovery state={state} actionPending={false} onAction={vi.fn()} />);
  fireEvent.click(screen.getByText("Room recovery"));
  expect(screen.queryByRole("button", { name: "Substitute bot for Guest" })).toBeNull();
  state.viewerId = "host";
  view.rerender(<RoomRecovery state={state} actionPending onAction={vi.fn()} />);
  expect((screen.getByRole("button", { name: "Substitute bot for Guest" }) as HTMLButtonElement).disabled).toBe(true);
  view.rerender(<RoomRecovery state={state} actionPending={false} connectionError="Offline" onAction={vi.fn()} />);
  expect((screen.getByRole("button", { name: "Remove Guest" }) as HTMLButtonElement).disabled).toBe(true);
});
test("takeover failure is adjacent; bot owner return stays pending until confirmed handback", () => {
  const state = room(); const onAction = vi.fn();
  const view = render(<RoomRecovery state={state} actionPending={false} actionError="Seat reconnected" onAction={onAction} />);
  fireEvent.click(screen.getByText("Room recovery"));
  fireEvent.click(screen.getByRole("button", { name: "Substitute bot for Guest" }));
  expect(onAction).toHaveBeenCalledWith("substitute-bot", { targetPlayerId: "guest" });
  expect(screen.getByText("Seat reconnected").closest("details")).not.toBeNull();
  state.viewerId = "guest"; state.players[1].isConnected = true;
  state.players[1].recovery = { controller: "bot", controlRevision: 2, returnRequested: false, excluded: false };
  view.rerender(<RoomRecovery state={state} actionPending={false} onAction={onAction} />);
  fireEvent.click(screen.getByRole("button", { name: "Return to my seat" }));
  expect(onAction).toHaveBeenLastCalledWith("request-control");
  state.players[1].recovery.returnRequested = true;
  view.rerender(<RoomRecovery state={state} actionPending={false} onAction={onAction} />);
  expect(screen.getByText(/Waiting for a safe turn boundary/)).toBeDefined();
  expect(screen.queryByRole("button", { name: "Return to my seat" })).toBeNull();
});
test("one clock ticks badges without live announcements, steals no focus, and cleans up", () => {
  vi.useFakeTimers(); const state = room(); state.players[1].graceEndsAt = 3000;
  const tree = (s = state, error = "") => <RecoveryClock state={s}><button>Keep focus</button><RecoveryBadge player={s.players[1]} /><RecoveryAnnouncements state={s} connectionError={error} /><RoomRecovery state={s} actionPending={false} onAction={vi.fn()} /></RecoveryClock>;
  const view = render(tree()); const focus = screen.getByText("Keep focus"); focus.focus();
  expect(screen.getByRole("status").textContent).toBe("");
  expect(screen.getByText("Reconnecting 2s")).toBeDefined();
  vi.setSystemTime(new Date("2040-01-01T00:00:00Z"));
  view.rerender(tree());
  expect(screen.getByText("Reconnecting 2s")).toBeDefined();
  act(() => vi.advanceTimersByTime(2000));
  expect(screen.getByText("Disconnected")).toBeDefined();
  expect(screen.getByRole("status").textContent).toBe("");
  view.rerender(tree({ ...state, serverNow: 3000 })); expect(document.activeElement).toBe(focus);
  view.rerender(tree(state, "Offline")); expect(screen.getByRole("status").textContent).toContain("Connection interrupted");
  const text = screen.getByRole("status").textContent;
  view.rerender(tree({ ...state }, "Offline")); expect(screen.getByRole("status").textContent).toBe(text);
  view.rerender(tree()); expect(screen.getByRole("status").textContent).toContain("Connection restored");
  view.unmount(); expect(vi.getTimerCount()).toBe(0);
});
test("announces semantic takeover, return, host transfer and exclusion, not poll ticks", () => {
  const state = room(); const view = render(<RecoveryAnnouncements state={state} />);
  state.players[1].recovery = { controller: "bot", controlRevision: 2, returnRequested: false, excluded: false };
  view.rerender(<RecoveryAnnouncements state={structuredClone(state)} />);
  expect(screen.getByRole("status").textContent).toContain("Guest is now bot-controlled");
  state.players[1].recovery.controller = "human"; state.players[1].isHost = true; state.players[0].isHost = false;
  view.rerender(<RecoveryAnnouncements state={structuredClone(state)} />);
  expect(screen.getByRole("status").textContent).toContain("Guest is now host");
  expect(screen.getByRole("status").textContent).toContain("Guest has control back");
  state.players[1].recovery.excluded = true;
  view.rerender(<RecoveryAnnouncements state={structuredClone(state)} />);
  expect(screen.getByRole("status").textContent).toContain("Guest is leaving next round");
});
