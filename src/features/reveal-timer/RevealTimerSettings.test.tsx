// @vitest-environment happy-dom
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import type { PublicGameState } from "@/types";
import { RevealTimerSettings } from "./RevealTimerSettings";

const room = (): PublicGameState => ({ gameId: "r", gameStage: "stage:lobby", viewerId: "host", timestamp: 1,
  revealTimerSeconds: 0, timerRevision: 0, players: [{ id: "host", name: "Host", seat: 1, isHost: true,
    isReady: true, isConnected: true, isWinner: false, isPlaying: false, hand: [], collection: [] }], publicCards: [], messages: [] });

test("native labeled select has only Off/30/60/90; unchanged save disabled; no optimistic readiness", () => {
  const state = room(); const onSave = vi.fn();
  render(<RevealTimerSettings state={state} pending={false} onSave={onSave} />);
  const select = screen.getByRole("combobox", { name: "Time per reveal" });
  expect(screen.getAllByRole("option").map(option => option.textContent)).toEqual(["Off", "30 seconds", "60 seconds", "90 seconds"]);
  const save = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  fireEvent.change(select, { target: { value: "60" } }); fireEvent.click(save);
  expect(onSave).toHaveBeenCalledWith(60); expect(state.players[0].isReady).toBe(true); expect(state.revealTimerSeconds).toBe(0);
  expect(screen.getByText(/collected sets stay safe/)).toBeDefined();
});

test("draft survives same-revision polls/failure, resets on new revision and host loss", () => {
  const state = room(); const props = { pending: false, onSave: vi.fn() };
  const view = render(<RevealTimerSettings state={state} {...props} />);
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "90" } });
  view.rerender(<RevealTimerSettings state={{ ...state, timestamp: 2 }} {...props} error="Save failed" />);
  expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("90");
  expect(screen.getByRole("alert").textContent).toBe("Save failed");
  view.rerender(<RevealTimerSettings state={{ ...state, timerRevision: 1, revealTimerSeconds: 30 }} {...props} />);
  expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("30");
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "60" } });
  view.rerender(<RevealTimerSettings state={{ ...state, players: [{ ...state.players[0], isHost: false }] }} {...props} />);
  expect(screen.queryByRole("combobox")).toBeNull(); expect(screen.getByText(/Only the host/)).toBeDefined();
  view.rerender(<RevealTimerSettings state={state} {...props} />);
  expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("0");
});

test.each(["pending", "offline"])("%s disables select and save without removing native controls", reason => {
  const state = room(); const props = { state, pending: false, onSave: vi.fn() };
  const view = render(<RevealTimerSettings {...props} />);
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "30" } });
  view.rerender(<RevealTimerSettings {...props} pending={reason === "pending"} connectionError={reason === "offline" ? "Offline" : ""} />);
  expect((screen.getByRole("combobox") as HTMLSelectElement).disabled).toBe(true);
  expect((screen.getByRole("button", { name: /Save|Saving/ }) as HTMLButtonElement).disabled).toBe(true);
});

test.each(["guest", "disconnected", "bot", "excluded", "active"])("%s cannot edit and sees confirmed value", reason => {
  const state = room(); state.revealTimerSeconds = 60;
  if (reason === "guest") state.players[0].isHost = false;
  if (reason === "disconnected") state.players[0].isConnected = false;
  if (reason === "bot" || reason === "excluded") state.players[0].recovery = { controller: reason === "bot" ? "bot" : "human", controlRevision: 1, excluded: reason === "excluded", returnRequested: false };
  if (reason === "active") state.gameStage = "stage:in-game";
  render(<RevealTimerSettings state={state} pending={false} onSave={vi.fn()} />);
  expect(screen.queryByRole("combobox")).toBeNull(); expect(screen.getByText("60 seconds")).toBeDefined();
});

test.each([false, true])("pending save returns keyboard focus to select only when focus was lost (elsewhere=%s)", elsewhere => {
  const state = room(); const props = { pending: false, onSave: vi.fn() };
  const tree = (pending: boolean, s = state) => <><button>Elsewhere</button><RevealTimerSettings state={s} {...props} pending={pending} /></>;
  const view = render(tree(false));
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "30" } });
  const save = screen.getByRole("button", { name: "Save" }); save.focus(); fireEvent.click(save);
  view.rerender(tree(true));
  (document.activeElement as HTMLElement).blur();
  if (elsewhere) screen.getByText("Elsewhere").focus();
  view.rerender(tree(false, { ...state, revealTimerSeconds: 30, timerRevision: 1 }));
  expect(document.activeElement).toBe(elsewhere ? screen.getByText("Elsewhere") : screen.getByRole("combobox"));
});
