// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import type { PublicGameState } from "@/types";
import { RoomLobby } from "@/features/lobby/RoomLobby";
import { ResultRoom } from "@/features/results/ResultRoom";
import { RevealTimerSettings } from "./RevealTimerSettings";
import styles from "./reveal-timer.module.css";

const css = readFileSync(resolve("src/features/reveal-timer/reveal-timer.module.css"), "utf8");
const settingsRule = css.match(/\.settings\s*\{([^}]*)\}/)?.[1] ?? "";

test("light timer text owns an opaque raised-felt surface, not the lobby's ivory background", () => {
  // This asserts the CSS token pairing, not browser-computed or measured contrast.
  expect(settingsRule).toMatch(/background(?:-color)?:\s*var\(--nana-surface-raised\)\s*;/);
  expect(settingsRule).toMatch(/color:\s*var\(--nana-text\)\s*;/);
  expect(css).toMatch(/\.settings p\s*\{[^}]*color:\s*var\(--nana-text-muted\)/);
  expect(css).toMatch(/\.settings \.error\s*\{[^}]*color:\s*var\(--nana-status-error\)/);
});

test("the compact surface keeps wrapping, native control target size, and no fixed width", () => {
  expect(settingsRule).toMatch(/min-width:\s*0\s*;/);
  expect(settingsRule).toMatch(/overflow-wrap:\s*anywhere\s*;/);
  expect(settingsRule).not.toMatch(/(?:^|;)\s*width\s*:/);
  expect(css).toMatch(/\.controls\s*\{[^}]*flex-wrap:\s*wrap\s*;/);
  expect(css).toMatch(/\.controls select,\s*\.controls button\s*\{[^}]*min-height:\s*44px\s*;[^}]*max-width:\s*100%/);
});

test.each([
  ["lobby", "host"], ["lobby", "guest"], ["results", "host"], ["results", "guest"],
] as const)("%s %s: actual timer slot encloses label/value, helper, consent and error in the styled surface", (stage, viewerId) => {
  const state: PublicGameState = { gameId: "r", viewerId, timestamp: 1, gameStage: stage === "lobby" ? "stage:lobby" : "stage:game-over",
    revealTimerSeconds: 60, timerRevision: 1, publicCards: [], messages: [], players: ["host", "guest"].map((id, i) => ({
      id, name: id, seat: i + 1, isHost: id === "host", isReady: false, isConnected: true, isPlaying: false, isWinner: false, hand: [], collection: [],
    })) };
  const timerControls = <RevealTimerSettings state={state} pending={false} error="Timer save failed" onSave={vi.fn()} />;
  render(stage === "lobby"
    ? <RoomLobby state={state} actionPending={false} onReady={vi.fn()} onStart={vi.fn()} timerControls={timerControls} />
    : <ResultRoom state={state} actionPending={false} onAction={vi.fn()} timerControls={timerControls} />);
  const surface = screen.getByRole("region", { name: "Time per reveal settings" });
  expect(surface.classList.contains(styles.settings)).toBe(true);
  expect(surface.contains(screen.getByText(/A fresh countdown for each card choice/))).toBe(true);
  if (viewerId === "host") {
    expect(surface.contains(screen.getByLabelText("Time per reveal"))).toBe(true);
    expect(surface.contains(screen.getByText(/Changing this clears human readiness/))).toBe(true);
    expect(surface.contains(screen.getByRole("alert"))).toBe(true);
  } else {
    expect(surface.contains(screen.getByText("60 seconds"))).toBe(true);
    expect(surface.contains(screen.getByText(/Only the host can change/))).toBe(true);
    expect(screen.queryByRole("combobox")).toBeNull();
  }
  expect(surface.closest("main")?.getAttribute("aria-label")).toBe(stage === "lobby" ? "NANA waiting room" : "NANA round results");
});
