# Compact Hands Implementation Plan

> **For agentic workers:** Use executing-plans inline for the approved compact-hands spec. Do not delegate or create a worktree without permission.

**Goal:** Fit every multiplayer hand in its seat without horizontal scrolling, preserving readable strips and fully exposed reveal targets.

**Architecture:** A pure hand-layout helper computes rows and card positions from the measured hand width and protected indices. PlayerSeat observes only its hand width; stable keyed card wrappers receive positions without changing artwork or actions. Before measurement, ordinary wrapping is the safe fallback.

**Tech Stack:** React, ResizeObserver, CSS Modules, Vitest/Testing Library, existing Chromium CDP harness.

## Steps

- [x] Add failing layout and component regressions.
- [x] Implement responsive compact hand geometry and stable seat integration.
- [x] Verify live geometry, pointer/keyboard controls, private values, and narrow layouts; run automated checks and commit.

## Task 1 — pin geometry and controls

Create `src/features/game-table/model/hand-layout.test.ts` and `hand-layout.ts`. Export `layoutHand(count: number, width: number, protectedIndices: number[])`, returning `{ positions: { left: number; top: number }[]; height: number }`. Cards remain 44×(44×249/163)px, row gap 10px; minimum exposed interior strip is 22px and protected-card advance is 48px. Every row ends with a complete 44px card. Greedily extend a row until its minimum width would exceed the available width, then distribute spare width through unprotected advances up to 48px. Protect both physical ends and the current lowest/highest hidden indices even while actions are disabled.

Tests cover 0/1/5/10 cards, 100/150/195/264/310/500px widths, ordered distinct positions, 22px minimum exposed strips, complete endpoints and hidden-end controls, and bounds `left + 44 <= width`. Run `npm run test:run -- src/features/game-table/model/hand-layout.test.ts` red before implementation. Expand `game-table.test.tsx` to pin no scrolling CSS, preserved own/hidden art and direct low/high actions, including partial reveals.

## Task 2 — integrate without remounting artwork

Modify `PlayerSeat.tsx`: observe the hand with a cleaned-up ResizeObserver, store its content width, derive geometry using current hand length and protected indices, and apply `left`/`top` to the existing keyed card spans with a measured-layout data attribute. Keep the existing `--hand-count` metadata and all native action semantics. No new server state, inferred hidden values, hover requirement, or changes to NanaCard. The same keyed spans stay in the same parent on resize and reveal.

Modify `game-table.module.css`: default hand is wrapping flex with visible overflow and padding for focus. Measured hand is relative with explicit height; its cards are absolutely positioned at computed coordinates. Retain 44px artwork dimensions, existing active seat styling, cues, and focus outline. Later DOM cards cover earlier interior art; protected cards never overlap neighboring positions. Do not use hover z-index lifting that covers another card's number strip. Keep the separate mobile opponent-seat carousel unchanged (this task removes scrolling inside hands, not the seat carousel).

Run focused model/component tests, then `npm run test:run`, `npm run lint`, and `npm run typecheck`.

## Task 3 — browser and build verification

Use disposable Redis and an isolated preview, not the running Docker app. Adapt the existing layout CDP harness to verify two- through six-player rooms at 390/768/1024/1440px and narrow reflow: all cards fit inside their hand, no hand scrollbar, full 44px endpoints, minimum exposed strips, correct row breaks, and no page overflow. Reveal low/high cards through real controls and recheck partial-reveal geometry. Keyboard Tab reaches both ends with visible focus; reduced-motion and injected text spacing remain usable. Capture viewer and opponent hands for visual readability review. Run `npm run build` after stopping the temporary dev preview. Record exact evidence and limitations in `docs/deployment-verification.md`, stop disposable resources, and commit only task files. Do not rebuild/restart the Docker stack, push, or merge.
