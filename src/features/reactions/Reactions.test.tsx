// @vitest-environment happy-dom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { PublicGameState } from "@/types";
import { ReactionPicker } from "./ReactionPicker";
import { ReactionBubble } from "./ReactionBubble";
import { ReactionAnnouncements } from "./ReactionAnnouncements";
import { RecoveryClock } from "@/features/room-recovery/RoomRecovery";
import { estimateServerNow, recordResponseTiming } from "@/lib/client-server-clock";

const room = (): PublicGameState => ({ gameId: "r", viewerId: "p", serverNow: 1000, timestamp: 1, gameStage: "stage:lobby", messages: [], publicCards: [], players: [{ id: "p", name: "Maya", seat: 1, isConnected: true, isHost: true, isReady: false, isWinner: false, isPlaying: false, hand: [], collection: [] }] });
afterEach(() => vi.useRealTimers());
test("six captioned native choices; Escape restores focus; outside pointer does not steal it; send closes", () => {
  const onReaction = vi.fn();
  render(<><button>Elsewhere</button><ReactionPicker state={room()} pending={false} onReaction={onReaction} /></>);
  const trigger = screen.getByRole("button", { name: "React" }); trigger.focus(); fireEvent.click(trigger);
  for (const caption of ["Nice one!", "Haha", "Wow!", "Thinking…", "Oops", "Love it"]) expect(screen.getByRole("button", { name: caption }).tagName).toBe("BUTTON");
  const choice = screen.getByRole("button", { name: "Haha" }); choice.focus(); fireEvent.keyDown(choice, { key: "Escape" });
  expect(document.activeElement).toBe(trigger); expect(trigger.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(trigger); const elsewhere = screen.getByText("Elsewhere"); elsewhere.focus(); fireEvent.pointerDown(elsewhere);
  expect(document.activeElement).toBe(elsewhere); expect(screen.queryByText("Haha")).toBeNull();
  fireEvent.click(trigger); const send = screen.getByRole("button", { name: "Wow!" }); send.focus(); fireEvent.click(send);
  expect(onReaction).toHaveBeenCalledWith("wow"); expect(document.activeElement).toBe(trigger); expect(screen.queryByText("Haha")).toBeNull();
});
test.each(["pending", "offline", "bot", "excluded", "missing", "cooldown"])("gates %s without disabling the focused native trigger", gate => {
  const state = room();
  if (gate === "bot" || gate === "excluded") state.players[0].recovery = { controller: gate === "bot" ? "bot" : "human", excluded: gate === "excluded", controlRevision: 1, returnRequested: false };
  if (gate === "missing") state.viewerId = "missing";
  const send = vi.fn(); render(<ReactionPicker state={state} pending={gate === "pending"} connectionError={gate === "offline" ? "Offline" : ""} cooldownUntil={gate === "cooldown" ? performance.now() + 1000 : undefined} onReaction={send} error="Social error" />);
  const trigger = screen.getByRole("button", { name: "React" }) as HTMLButtonElement;
  expect(trigger.disabled).toBe(false); expect(trigger.getAttribute("aria-disabled")).toBe("true"); fireEvent.click(trigger);
  expect(screen.queryByText("Haha")).toBeNull(); expect(screen.getByRole("alert").textContent).toBe("Social error");
});
test("initial IDs stay silent; new active IDs announce once; precise local expiry stops the single clock", () => {
  vi.useFakeTimers(); const state = room(); state.players[0].reaction = { id: "old", kind: "nice", expiresAt: 2250 };
  const tree = (s: PublicGameState) => <RecoveryClock state={s}><ReactionBubble player={s.players[0]} /><ReactionAnnouncements state={s} /></RecoveryClock>;
  const view = render(tree(state)); expect(screen.getByRole("status").textContent).toBe("");
  const next = structuredClone(state); next.players[0].reaction = { id: "new", kind: "wow", expiresAt: 2250 };
  view.rerender(tree(next)); expect(screen.getByRole("status").textContent).toBe("Maya: Wow!");
  view.rerender(tree(structuredClone(next))); expect(screen.getByRole("status").textContent).toBe("Maya: Wow!");
  act(() => vi.advanceTimersByTime(1250)); expect(screen.queryByText("Wow!")).toBeNull(); expect(vi.getTimerCount()).toBe(0);
  view.unmount(); expect(vi.getTimerCount()).toBe(0);
});
test("a delayed first snapshot is already expired and clock never goes backward on a new response", () => {
  vi.useFakeTimers(); const state = room(); state.players[0].reaction = { id: "old", kind: "nice", expiresAt: 4000 };
  act(() => vi.advanceTimersByTime(4000));
  recordResponseTiming(state, 0, performance.now());
  const view = render(<RecoveryClock state={state}><ReactionBubble player={state.players[0]} /></RecoveryClock>);
  expect(screen.queryByText("Nice one!")).toBeNull();
  view.rerender(<RecoveryClock state={{ ...state }}><ReactionBubble player={state.players[0]} /></RecoveryClock>);
  expect(screen.queryByText("Nice one!")).toBeNull();
});
test("a response between ticks cannot postpone a reaction deadline", () => {
  vi.useFakeTimers(); const state = room(); state.players[0].reaction = { id: "old", kind: "nice", expiresAt: 2250 };
  const tree = (s: PublicGameState) => <RecoveryClock state={s}><ReactionBubble player={s.players[0]} /></RecoveryClock>;
  const view = render(tree(state));
  act(() => vi.advanceTimersByTime(750)); view.rerender(tree(structuredClone(state)));
  act(() => vi.advanceTimersByTime(500)); expect(screen.queryByText("Nice one!")).toBeNull();
});
test.each(["snapshot transition", "connection restored", "seat reconnected"])("an expired ID never announces during %s layout/passive effect ordering", transition => {
  vi.useFakeTimers(); const state = room();
  if (transition === "seat reconnected") state.players[0].isConnected = false;
  act(() => vi.advanceTimersByTime(3000));
  recordResponseTiming(state, 0, performance.now());
  expect(estimateServerNow(state)).toBe(4000);
  const tree = (s: PublicGameState, error = "") => <RecoveryClock state={s}>
    <ReactionBubble player={s.players[0]} /><ReactionPicker state={s} pending={false} onReaction={vi.fn()} />
    <ReactionAnnouncements state={s} connectionError={error} />
  </RecoveryClock>;
  const view = render(tree(state, transition === "connection restored" ? "Offline" : ""));
  const region = screen.getByRole("status"); const setter = vi.spyOn(region, "textContent", "set");
  try {
    // There are no deadlines/ticks: the last published time remains 4000.
    act(() => vi.advanceTimersByTime(2000));
    const next = structuredClone(state); next.serverNow = 2000; next.players[0].isConnected = true;
    next.players[0].reaction = { id: "already-expired", kind: "wow", expiresAt: 5999 };
    recordResponseTiming(next, 4000, performance.now());
    expect(estimateServerNow(next)).toBe(3000);
    // Parent layout advances the floor to 6000; React can flush the child's
    // previous-render passive effect before publishing the new context scalar.
    view.rerender(tree(next));
    expect(setter).not.toHaveBeenCalled(); expect(region.textContent).toBe("");
    expect(screen.queryByText("Wow!")).toBeNull();
    expect(screen.getByRole("button", { name: "React" }).getAttribute("aria-disabled")).toBe("false");
    const active = structuredClone(next); active.players[0].reaction = { id: "still-active", kind: "love", expiresAt: 7000 };
    view.rerender(tree(active));
    expect(setter).toHaveBeenCalledTimes(1); expect(region.textContent).toBe("Maya: Love it");
    expect(screen.getByText("Love it")).toBeDefined();
    expect(screen.getByRole("button", { name: "React" }).getAttribute("aria-disabled")).toBe("true");
    view.rerender(tree(structuredClone(active)));
    act(() => vi.advanceTimersByTime(1000));
    expect(setter).toHaveBeenCalledTimes(1); expect(screen.queryByText("Love it")).toBeNull();
    expect(screen.getByRole("button", { name: "React" }).getAttribute("aria-disabled")).toBe("false");
  } finally { setter.mockRestore(); view.unmount(); }
});
test("a reconnect snapshot never announces an old reaction from the disconnected seat", () => {
  const state = room(); state.players[0].isConnected = false;
  const view = render(<RecoveryClock state={state}><ReactionAnnouncements state={state} /></RecoveryClock>);
  const next = structuredClone(state); next.players[0].isConnected = true;
  next.players[0].reaction = { id: "old", kind: "laugh", expiresAt: 3000 };
  view.rerender(<RecoveryClock state={next}><ReactionAnnouncements state={next} /></RecoveryClock>);
  expect(screen.getByRole("status").textContent).toBe("");
});
test("Retry-After uses the one room clock, expires precisely, and leaves no timer", () => {
  vi.useFakeTimers(); const state = room(); const deadline = performance.now() + 1250;
  const view = render(<RecoveryClock state={state} cooldownUntil={deadline}><ReactionPicker state={state} pending={false} onReaction={vi.fn()} cooldownUntil={deadline} /></RecoveryClock>);
  const trigger = screen.getByRole("button", { name: "React" });
  expect(trigger.getAttribute("aria-disabled")).toBe("true"); expect(vi.getTimerCount()).toBe(1);
  act(() => vi.advanceTimersByTime(1249)); expect(trigger.getAttribute("aria-disabled")).toBe("true");
  act(() => vi.advanceTimersByTime(1)); expect(trigger.getAttribute("aria-disabled")).toBe("false");
  expect(vi.getTimerCount()).toBe(0); view.unmount();
});
test("repeated polls, expiry and restored old IDs never mutate the live announcement again", () => {
  vi.useFakeTimers(); const state = room();
  const tree = (s: PublicGameState, error = "") => <RecoveryClock state={s}><ReactionAnnouncements state={s} connectionError={error} /></RecoveryClock>;
  const view = render(tree(state)); const region = screen.getByRole("status");
  const setter = vi.spyOn(region, "textContent", "set");
  const next = structuredClone(state); next.players[0].reaction = { id: "new", kind: "nice", expiresAt: 2250 };
  view.rerender(tree(next)); expect(setter).toHaveBeenCalledTimes(1);
  view.rerender(tree(structuredClone(next))); act(() => vi.advanceTimersByTime(1250));
  const empty = structuredClone(next); delete empty.players[0].reaction;
  view.rerender(tree(empty)); view.rerender(tree(structuredClone(next)));
  expect(setter).toHaveBeenCalledTimes(1);
  const restored = structuredClone(next); restored.players[0].reaction = { id: "while-offline", kind: "wow", expiresAt: 5000 };
  view.rerender(tree(empty, "Offline")); view.rerender(tree(restored));
  expect(setter).toHaveBeenCalledTimes(1); setter.mockRestore(); view.unmount();
});
test("open picker listeners are removed on close/unmount and native keys are not trapped", () => {
  const add = vi.spyOn(document, "addEventListener"); const remove = vi.spyOn(document, "removeEventListener");
  const view = render(<ReactionPicker state={room()} pending={false} onReaction={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "React" }));
  const choices = screen.getAllByRole("button").slice(1);
  expect(choices).toHaveLength(6);
  for (const choice of choices) {
    expect(choice.tabIndex).toBe(0);
    for (const key of ["Tab", "Enter", " "]) expect(fireEvent.keyDown(choice, { key })).toBe(true);
  }
  const listeners = add.mock.calls.filter(([type]) => type === "pointerdown" || type === "keydown");
  expect(listeners).toHaveLength(2); view.unmount();
  for (const [type, listener] of listeners) expect(remove).toHaveBeenCalledWith(type, listener);
  add.mockRestore(); remove.mockRestore();
});
test("send does not steal focus when the user has moved elsewhere", () => {
  const send = vi.fn(); render(<><button>Elsewhere</button><ReactionPicker state={room()} pending={false} onReaction={send} /></>);
  fireEvent.click(screen.getByRole("button", { name: "React" })); const choice = screen.getByRole("button", { name: "Haha" });
  const elsewhere = screen.getByText("Elsewhere"); elsewhere.focus(); fireEvent.click(choice);
  expect(send).toHaveBeenCalledWith("laugh"); expect(document.activeElement).toBe(elsewhere);
});
test("clock ticks update only context consumers, not the surrounding card tree", () => {
  vi.useFakeTimers(); const state = room(); state.players[0].reaction = { id: "new", kind: "think", expiresAt: 2250 };
  const CardTree = vi.fn(() => <div>Stable cards<ReactionBubble player={state.players[0]} /></div>);
  const view = render(<RecoveryClock state={state}><CardTree /></RecoveryClock>);
  const renders = CardTree.mock.calls.length;
  act(() => vi.advanceTimersByTime(1250));
  expect(CardTree).toHaveBeenCalledTimes(renders); expect(screen.queryByText("Thinking…")).toBeNull();
  view.unmount(); expect(vi.getTimerCount()).toBe(0);
});
