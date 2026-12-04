# Tabletop Clarity Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the multiplayer game's repeated player panels with an accessible, responsive desktop-first table that makes the active turn, challenge progress, selected target, and legal reveal actions continuously understandable.

**Architecture:** Keep `PublicGameState` and the existing action API authoritative. Add pure presentation selectors under `src/features/game-table/model/`, then render their view model through focused client components under `src/features/game-table/components/`. `GameMain` remains the multiplayer shell; `GameTable` owns ephemeral target selection and translates Action Dock intents into the existing `MultiplayerAction` payloads.

**Tech Stack:** Next.js 16.4 App Router, React 19.3, TypeScript 6.0 with the TypeScript 7 native preview used by Next.js, Chakra UI 3.38, Framer Motion 14, Vitest 5, Testing Library, CSS Modules, `next/font`.

---

## Scope Boundary

This is the first of several implementation plans derived from `docs/superpowers/specs/2026-11-13-nana-experience-redesign-design.md`.

Included here:

- multiplayer table presentation selectors;
- responsive seat placement for two through six players;
- NANA color and typography tokens;
- Turn HUD;
- Challenge Ribbon;
- contextual player/public-card target selection and Action Dock;
- accessible card semantics, focus, status announcements, and reduced motion;
- migration of `GameMain` to the new table;
- focused browser verification at desktop and mobile widths.

Deferred to later plans:

1. local bot-mode parity using the same table view-model contract;
2. mode chooser and dedicated room lobby;
3. Event Rail and server-backed public event history;
4. result room, scoreboard, and rematch voting;
5. social reactions, reconnect UI, room settings, and PWA work;
6. generated production artwork and its provenance manifest;
7. the separate Learn NANA tutorial mode.

## File Structure

### Create

- `src/features/game-table/model/game-table-view.ts` — converts `PublicGameState` into stable presentation state.
- `src/features/game-table/model/game-table-view.test.ts` — selector tests for lobby, active turns, challenge progress, settlement, and game over.
- `src/features/game-table/model/seat-layout.ts` — maps viewer-relative players to named table positions.
- `src/features/game-table/model/seat-layout.test.ts` — two-through-six-player seat mapping tests.
- `src/features/game-table/components/TurnHud.tsx` — persistent phase, active-player, and reveal-step status.
- `src/features/game-table/components/ChallengeRibbon.tsx` — up to three revealed-card slots and settlement status.
- `src/features/game-table/components/ActionDock.tsx` — legal actions for the selected player or public card.
- `src/features/game-table/components/PlayerSeat.tsx` — compact player identity, hand, collection count, and target selection.
- `src/features/game-table/components/GameTable.tsx` — table composition and target-selection orchestration.
- `src/features/game-table/components/game-table.module.css` — responsive layout, focus, felt surface, paper controls, and reduced-motion rules.
- `src/features/game-table/components/game-table.test.tsx` — interaction and accessible-name tests.
- `src/test/setup-dom.ts` — DOM test cleanup and `next/image` mock.

### Modify

- `src/app/layout.tsx` — self-host Bricolage Grotesque and DM Sans and restore accessible viewport scaling.
- `src/app/globals.css` — replace unused starter tokens with NANA semantic tokens and global typography defaults.
- `src/components/GameMain.tsx` — become a thin adapter around `GameTable`, room controls, chat, sound, and status announcements.
- `src/components/NanaCard.tsx` — support semantic interactive/non-interactive rendering, selected state, accurate alternatives, and reduced motion.
- all existing `NanaCard` call sites — provide explicit interaction state and accessible labels.
- `src/components/GameRuleButton.tsx` — correct the accessible name.
- `src/app/page.tsx` — correct the GitHub button's accessible name.
- `vitest.config.mts` — add the React plugin, DOM setup, and CSS support for component tests.
- `package.json` and `package-lock.json` — add `@vitejs/plugin-react` and `vite-tsconfig-paths` required by the current Next.js Vitest guide.

## Task 1: Configure React component tests

**Files:**
- Modify: `package.json`
- Modify: `package-lock.json`
- Modify: `vitest.config.mts`
- Create: `src/test/setup-dom.ts`

- [x] **Step 1: Install the Vitest React plugins documented by the repository's Next.js version**

Run:

```bash
npm install --save-dev @vitejs/plugin-react vite-tsconfig-paths
```

Expected: `package.json` and `package-lock.json` add both packages without changing runtime dependencies.

- [x] **Step 2: Configure Vitest for React and shared cleanup**

Replace `vitest.config.mts` with:

```ts
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import tsconfigPaths from "vite-tsconfig-paths";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [tsconfigPaths(), react()],
  test: {
    globals: true,
    environment: "node",
    setupFiles: ["./src/test/setup-dom.ts"],
    css: true,
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
});
```

Create `src/test/setup-dom.ts`:

```tsx
import { cleanup } from "@testing-library/react";
import React from "react";
import { afterEach, vi } from "vitest";

afterEach(() => cleanup());

vi.mock("next/image", () => ({
  default: ({ fill: _fill, priority: _priority, ...props }: React.ImgHTMLAttributes<HTMLImageElement> & { fill?: boolean; priority?: boolean }) =>
    React.createElement("img", props),
}));
```

- [x] **Step 3: Add a DOM harness smoke test**

Create `src/test/setup-dom.test.tsx`:

```tsx
// @vitest-environment happy-dom

import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";

describe("component test harness", () => {
  test("renders and cleans up DOM components", () => {
    render(<button type="button">Ready</button>);
    expect(screen.getByRole("button", { name: "Ready" })).toBeDefined();
  });
});
```

- [x] **Step 4: Run the smoke test and commit the passing harness**

Run:

```bash
npx vitest run src/test/setup-dom.test.tsx
```

Expected: PASS with one test.

```bash
git add package.json package-lock.json vitest.config.mts src/test/setup-dom.ts src/test/setup-dom.test.tsx
git commit -m "test: add game table component harness"
```

## Task 2: Derive multiplayer table presentation state

**Files:**
- Create: `src/features/game-table/model/game-table-view.ts`
- Create: `src/features/game-table/model/game-table-view.test.ts`

- [x] **Step 1: Write selector tests for active, settling, lobby, and game-over states**

Create `src/features/game-table/model/game-table-view.test.ts` with a `state()` fixture returning a complete `PublicGameState`, then assert these cases:

```ts
import { describe, expect, test } from "vitest";
import type { PublicGameState, PublicPlayer } from "@/types";
import { createMultiplayerTableView } from "./game-table-view";

const player = (id: string, overrides: Partial<PublicPlayer> = {}): PublicPlayer => ({
  id,
  name: id,
  seat: id === "me" ? 1 : 2,
  isHost: id === "me",
  isWinner: false,
  isPlaying: id === "me",
  hand: [{ id: `${id}-1`, isRevealed: false }],
  collection: [],
  ...overrides,
});

const state = (overrides: Partial<PublicGameState> = {}): PublicGameState => ({
  gameId: "N7K2",
  gameStage: "stage:in-game",
  gameSubStage: "sub:playing",
  timestamp: 1,
  viewerId: "me",
  players: [player("me"), player("maya", { isPlaying: false })],
  publicCards: [{ id: "public-1", isRevealed: false }],
  messages: [],
  ...overrides,
});

describe("createMultiplayerTableView", () => {
  test("derives the viewer's first reveal", () => {
    expect(createMultiplayerTableView(state())).toMatchObject({
      status: "playing",
      activePlayerName: "me",
      isViewerTurn: true,
      revealStep: 1,
      canReveal: true,
      revealedCards: [],
    });
  });

  test("derives the second reveal from the public projection", () => {
    const view = createMultiplayerTableView(state({
      publicCards: [{ id: "public-1", isRevealed: true, number: 7 }],
    }));
    expect(view.revealStep).toBe(2);
    expect(view.revealedCards.map((card) => card.number)).toEqual([7]);
  });

  test("freezes actions while the server settles", () => {
    expect(createMultiplayerTableView(state({ gameSubStage: "sub:settling" }))).toMatchObject({
      status: "settling",
      canReveal: false,
    });
  });

  test("does not enable actions for an unknown or incomplete stage", () => {
    expect(createMultiplayerTableView(state({
      gameStage: "stage:in-game",
      gameSubStage: null,
    })).canReveal).toBe(false);
  });

  test("labels lobby and game-over stages", () => {
    expect(createMultiplayerTableView(state({ gameStage: "stage:lobby", gameSubStage: null })).status).toBe("lobby");
    expect(createMultiplayerTableView(state({ gameStage: "stage:game-over", gameSubStage: null })).status).toBe("game-over");
  });
});
```

- [x] **Step 2: Run the selector test and verify it fails**

Run:

```bash
npx vitest run src/features/game-table/model/game-table-view.test.ts
```

Expected: FAIL because `game-table-view.ts` does not exist.

- [x] **Step 3: Implement the pure selector**

Create `src/features/game-table/model/game-table-view.ts`:

```ts
import type { PublicCard, PublicGameState, PublicPlayer } from "@/types";

export type TableStatus = "lobby" | "playing" | "settling" | "game-over";

export interface MultiplayerTableView {
  status: TableStatus;
  viewer?: PublicPlayer;
  activePlayer?: PublicPlayer;
  activePlayerName: string;
  isViewerTurn: boolean;
  canReveal: boolean;
  revealStep: 1 | 2 | 3;
  revealedCards: Array<Extract<PublicCard, { isRevealed: true }>>;
}

const tableStatus = (state: PublicGameState): TableStatus => {
  if (state.gameStage === "stage:lobby") return "lobby";
  if (state.gameStage === "stage:game-over") return "game-over";
  return state.gameSubStage === "sub:settling" ? "settling" : "playing";
};

export function createMultiplayerTableView(state: PublicGameState): MultiplayerTableView {
  const viewer = state.players.find((item) => item.id === state.viewerId);
  const activePlayer = state.players.find((item) => item.isPlaying);
  const revealedCards = [
    ...state.players.flatMap((item) => item.hand),
    ...state.publicCards,
  ].filter((card): card is Extract<PublicCard, { isRevealed: true }> => card.isRevealed);
  const status = tableStatus(state);
  const isViewerTurn = activePlayer?.id === state.viewerId;

  return {
    status,
    viewer,
    activePlayer,
    activePlayerName: activePlayer?.name ?? "Waiting for players",
    isViewerTurn,
    canReveal:
      state.gameStage === "stage:in-game" &&
      state.gameSubStage === "sub:playing" &&
      isViewerTurn,
    revealStep: Math.min(3, revealedCards.length + 1) as 1 | 2 | 3,
    revealedCards,
  };
}
```

- [x] **Step 4: Run the selector tests**

Run:

```bash
npx vitest run src/features/game-table/model/game-table-view.test.ts
```

Expected: PASS with five tests.

- [x] **Step 5: Commit the presentation selector**

```bash
git add src/features/game-table/model/game-table-view.ts src/features/game-table/model/game-table-view.test.ts
git commit -m "feat: derive multiplayer table view"
```

**Approved correction completed during review:** The existing public projection conflated a value known privately to the viewer with a card revealed to the table. `PublicCard`, `toPublicState`, their security/API tests, and `HandArea` were corrected so viewer-owned hidden cards may carry a known number while remaining `isRevealed: false`. This preserves owner visibility, lets the selector count only genuine challenge reveals (including self-reveals), and leaves the game engine and action payloads unchanged. The correction is covered by projection, API, rendering, selector, and opponent-turn tests.

## Task 3: Map viewer-relative seats for two through six players

**Files:**
- Create: `src/features/game-table/model/seat-layout.ts`
- Create: `src/features/game-table/model/seat-layout.test.ts`

- [x] **Step 1: Write the seat mapping tests**

Create `src/features/game-table/model/seat-layout.test.ts`:

```ts
import { describe, expect, test } from "vitest";
import { createSeatLayout } from "./seat-layout";

describe("createSeatLayout", () => {
  test.each([
    [2, ["south", "north"]],
    [3, ["south", "north-west", "north-east"]],
    [4, ["south", "west", "north", "east"]],
    [5, ["south", "south-west", "north-west", "north-east", "south-east"]],
    [6, ["south", "south-west", "north-west", "north", "north-east", "south-east"]],
  ])("maps %i players", (count, expected) => {
    const players = Array.from({ length: count }, (_, index) => ({ id: `p${index}` }));
    expect(createSeatLayout(players, "p0").map((seat) => seat.position)).toEqual(expected);
  });

  test("rotates the viewer to the south position", () => {
    const players = [{ id: "p0" }, { id: "p1" }, { id: "p2" }, { id: "p3" }];
    expect(createSeatLayout(players, "p2").map((seat) => seat.player.id)).toEqual(["p2", "p3", "p0", "p1"]);
  });

  test("orders players by seat before rotating around the viewer", () => {
    const players = [
      { id: "p3", seat: 3 },
      { id: "p1", seat: 1 },
      { id: "p4", seat: 4 },
      { id: "p2", seat: 2 },
    ];
    expect(createSeatLayout(players, "p2").map((seat) => seat.player.id)).toEqual([
      "p2", "p3", "p4", "p1",
    ]);
  });
});
```

- [x] **Step 2: Run the test and verify it fails**

Run:

```bash
npx vitest run src/features/game-table/model/seat-layout.test.ts
```

Expected: FAIL because `seat-layout.ts` does not exist.

- [x] **Step 3: Implement the named-position mapping**

Create `src/features/game-table/model/seat-layout.ts`:

```ts
export type SeatPosition =
  | "south"
  | "south-west"
  | "west"
  | "north-west"
  | "north"
  | "north-east"
  | "east"
  | "south-east";

const positions: Record<number, SeatPosition[]> = {
  2: ["south", "north"],
  3: ["south", "north-west", "north-east"],
  4: ["south", "west", "north", "east"],
  5: ["south", "south-west", "north-west", "north-east", "south-east"],
  6: ["south", "south-west", "north-west", "north", "north-east", "south-east"],
};

export function createSeatLayout<T extends { id: string; seat: number }>(players: T[], viewerId: string) {
  const seated = [...players].sort((a, b) => a.seat - b.seat);
  const viewerIndex = seated.findIndex((player) => player.id === viewerId);
  if (viewerIndex < 0 || !positions[seated.length]) return [];
  const ordered = [...seated.slice(viewerIndex), ...seated.slice(0, viewerIndex)];
  return ordered.map((player, index) => ({ player, position: positions[seated.length][index] }));
}
```

- [x] **Step 4: Run the seat mapping tests**

Run:

```bash
npx vitest run src/features/game-table/model/seat-layout.test.ts
```

Expected: PASS with seven tests.

- [x] **Step 5: Commit seat placement**

```bash
git add src/features/game-table/model/seat-layout.ts src/features/game-table/model/seat-layout.test.ts
git commit -m "feat: map responsive table seats"
```

## Task 4: Add NANA tokens, fonts, and accessible viewport behavior

**Files:**
- Modify: `src/app/layout.tsx`
- Modify: `src/app/globals.css`

- [x] **Step 1: Update the root font and viewport contract**

In `src/app/layout.tsx`, import and configure the two variable fonts:

```tsx
import { Bricolage_Grotesque, DM_Sans } from "next/font/google";

const displayFont = Bricolage_Grotesque({
  subsets: ["latin"],
  variable: "--font-display",
});

const bodyFont = DM_Sans({
  subsets: ["latin"],
  variable: "--font-body",
});
```

Replace the viewport export and `<html>` opening tag with:

```tsx
export const viewport: Viewport = {
  initialScale: 1,
  width: "device-width",
};

<html lang="en" className={`${displayFont.variable} ${bodyFont.variable}`}>
```

This removes `maximumScale: 0.5` and `userScalable: false`; browser zoom must remain available.

- [x] **Step 2: Replace starter color variables with semantic NANA tokens**

At the top of `src/app/globals.css`, define:

```css
:root {
  --nana-night-felt: #102f27;
  --nana-table-felt: #1d614b;
  --nana-card-ivory: #fff4d6;
  --nana-turn-gold: #f5c85b;
  --nana-player-coral: #e9875f;
  --nana-ink: #18211e;
  --nana-text: #f7fbf9;
  --nana-text-muted: #c7ded5;
  --nana-border: rgb(245 200 91 / 45%);
  --nana-focus: #fff4d6;
}

body {
  min-height: 100dvh;
  color: var(--nana-text);
  background: var(--nana-night-felt);
  font-family: var(--font-body, "DM Sans", sans-serif);
}

h1,
h2,
h3 {
  font-family: var(--font-display, "Bricolage Grotesque", sans-serif);
}

button,
input,
select,
textarea {
  font: inherit;
}
```

Preserve `.layout-cards` only if its experimental routes still use it; remove unused Next.js starter variables and `.main`, `.description`, `.grid`, and `.center` rules from `page.module.css` in a later home-screen plan.

- [x] **Step 3: Run static verification**

Run:

```bash
npm run typecheck
npm run lint
```

Expected: both commands exit 0.

- [x] **Step 4: Commit the visual foundation**

```bash
git add src/app/layout.tsx src/app/globals.css
git commit -m "feat: add nana visual tokens"
```

**Approved accessibility hardening completed during review:** Added contrast-tested felt-safe accent, border, surface, on-card, focus, and status tokens; made the dark canvas/UA color scheme coherent; added theme color, focus-visible, and tabular-number utilities; removed confirmed orphan starter styles; and corrected interim multiplayer and local layouts so restoring browser zoom does not make controls unreachable at 360–390px. Browser measurements cover local games with two through six players, and the final verification includes the full test suite, typecheck, lint, and production build.

## Task 5: Make cards semantic and reduced-motion safe

**Files:**
- Modify: `src/components/NanaCard.tsx`
- Modify: `src/components/PublicArea.tsx`
- Modify: `src/components/HandArea.tsx`
- Modify: `src/components/CollectionArea.tsx`
- Modify: `src/components/CardDeck.tsx`
- Modify: `src/app/local/components/LocalPublicArea.tsx`
- Modify: `src/app/local/components/LocalPlayerArea.tsx`
- Modify: `src/app/deal-multi-player/page.tsx`
- Create: `src/features/game-table/components/game-table.test.tsx`

- [x] **Step 1: Add failing tests for card semantics**

Create `game-table.test.tsx` with the Happy DOM directive, Testing Library/Vitest imports, and these tests:

```tsx
// @vitest-environment happy-dom

import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import NanaCard from "@/components/NanaCard";

describe("NanaCard", () => {
test("renders actionable cards as named buttons", () => {
  render(
    <NanaCard
      cardId="public-7"
      number={7}
      isRevealed
      w="90px"
      h="120px"
      interactive
      selected
      label="Select revealed public card 7"
      onClick={() => undefined}
    />,
  );
  const card = screen.getByRole("button", { name: "Select revealed public card 7" });
  expect(card.getAttribute("aria-pressed")).toBe("true");
});

test("keeps display-only cards out of the tab order", () => {
  render(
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
  expect(screen.getByLabelText("Hidden opponent card")).toBeDefined();
});
});
```

- [x] **Step 2: Run the focused test and verify the new props fail type-checking or rendering**

Run:

```bash
npx vitest run src/features/game-table/components/game-table.test.tsx
```

Expected: FAIL because `interactive`, `selected`, and `label` are not accepted.

- [x] **Step 3: Extend `NanaCard` without changing card-flip behavior**

Add these props:

```ts
interactive?: boolean;
selected?: boolean;
disabled?: boolean;
label: string;
```

Use `useReducedMotion()` from Framer Motion. Render the outer element as `motion.button` when `interactive` is true and as `motion.div` otherwise. The button contract is:

```tsx
<motion.button
  type="button"
  aria-label={label}
  aria-pressed={selected}
  disabled={disabled}
  onClick={() => onClick(cardId)}
  whileHover={reducedMotion || disabled ? undefined : { scale: 1.04 }}
  style={{
    ...style,
    perspective: "1200px",
    width: w,
    height: h,
    cursor: disabled ? "not-allowed" : "pointer",
    border: selected ? "3px solid var(--nana-turn-gold)" : 0,
    borderRadius: "12px",
    background: "transparent",
    padding: 0,
  }}
>
  {cardBody}
</motion.button>
```

The non-interactive wrapper must use `role="img"` and `aria-label={label}`. Set both internal `next/image` alternatives to empty strings because the wrapper provides the meaningful accessible name. Disable pointer-driven X/Y tilt and hover scaling when `reducedMotion` is true. Keep the short card flip because it communicates a state change, but remove its spring overshoot in reduced-motion mode.

- [x] **Step 4: Update existing call sites with explicit semantics**

Use these rules until `GameTable` replaces the old areas:

- `PublicArea`: `interactive={!card.isRevealed}`, `label={card.isRevealed ? `Public card ${card.number}` : "Reveal public card"}`.
- `HandArea`: `interactive={false}`, `label={card.isRevealed && card.number ? `Revealed card ${card.number}` : "Hidden player card"}`.
- `LocalPublicArea`: preserve current legality in `interactive={isMyTurn && !card.isRevealed}`.
- `LocalPlayerArea`: display hand cards as non-interactive because Lowest/Highest remains the local-mode action until its parity plan.
- `CollectionArea`: non-interactive, with `Collected card ${number}`.
- `CardDeck`: non-interactive, with `Card deck`.
- `src/app/deal-multi-player/page.tsx`: preserve each prototype interaction and add a label matching its current action. Do not redesign this experimental route in this phase.

Use `grep -R "<NanaCard" src --include='*.tsx'` after the edit and confirm every call site supplies `interactive` and `label`.

- [x] **Step 5: Run the card tests and static checks**

Run:

```bash
npx vitest run src/features/game-table/components/game-table.test.tsx
npm run typecheck
npm run lint
```

Expected: all commands exit 0.

- [x] **Step 6: Commit accessible cards**

```bash
git add src/components/NanaCard.tsx src/components/PublicArea.tsx src/components/HandArea.tsx src/components/CollectionArea.tsx src/components/CardDeck.tsx src/app/local/components/LocalPublicArea.tsx src/app/local/components/LocalPlayerArea.tsx src/app/deal-multi-player/page.tsx src/features/game-table/components/game-table.test.tsx
git commit -m "feat: make nana cards accessible"
```

## Task 6: Build the Turn HUD and Challenge Ribbon

**Files:**
- Create: `src/features/game-table/components/TurnHud.tsx`
- Create: `src/features/game-table/components/ChallengeRibbon.tsx`
- Modify: `src/features/game-table/components/game-table.test.tsx`

- [x] **Step 1: Add the first failing Turn HUD test**

Append the `TurnHud` import and this describe block to the existing `game-table.test.tsx`:

```tsx
import { TurnHud } from "./TurnHud";

describe("TurnHud", () => {
  test("announces the viewer's active reveal step", () => {
    render(
      <TurnHud activePlayerName="Aldi" isViewerTurn revealStep={2} status="playing" />,
    );
    expect(screen.getByRole("status").textContent).toContain("Your turn");
    expect(screen.getByRole("status").textContent).toContain("Reveal 2 of 3");
  });
});
```

Run `npx vitest run src/features/game-table/components/game-table.test.tsx` and expect failure because `TurnHud` does not exist.

- [x] **Step 2: Extend component tests for opponent turns and challenge slots**

Add:

```tsx
import { ChallengeRibbon } from "./ChallengeRibbon";

test("names an opponent turn without presenting an action", () => {
  render(
    <TurnHud activePlayerName="Maya" isViewerTurn={false} revealStep={1} status="playing" />,
  );
  expect(screen.getByRole("status").textContent).toContain("Maya's turn");
});

test("renders three challenge slots and settling feedback", () => {
  render(<ChallengeRibbon cards={[{ id: "a", number: 7 }]} status="settling" />);
  expect(screen.getByText("Checking the challenge…")).toBeDefined();
  expect(screen.getAllByTestId("challenge-slot")).toHaveLength(3);
  expect(screen.getByText("7")).toBeDefined();
});
```

- [x] **Step 3: Implement `TurnHud`**

Create `TurnHud.tsx`:

```tsx
import type { TableStatus } from "../model/game-table-view";

export function TurnHud({
  activePlayerName,
  isViewerTurn,
  revealStep,
  status,
}: {
  activePlayerName: string;
  isViewerTurn: boolean;
  revealStep: 1 | 2 | 3;
  status: TableStatus;
}) {
  const message = status === "lobby"
    ? "Waiting for the host to start"
    : status === "game-over"
      ? "Game over"
      : status === "settling"
        ? "Checking the challenge"
        : isViewerTurn
          ? `Your turn · Reveal ${revealStep} of 3`
          : `${activePlayerName}'s turn · Reveal ${revealStep} of 3`;

  return <div role="status" aria-live="polite" aria-atomic="true">{message}</div>;
}
```

- [x] **Step 4: Implement `ChallengeRibbon`**

Create `ChallengeRibbon.tsx`:

```tsx
import type { TableStatus } from "../model/game-table-view";

export function ChallengeRibbon({
  cards,
  status,
}: {
  cards: Array<{ id: string; number: number }>;
  status: TableStatus;
}) {
  return (
    <section aria-labelledby="challenge-title">
      <h2 id="challenge-title">Build a set of three</h2>
      <p>{status === "settling" ? "Checking the challenge…" : `${cards.length} of 3 revealed`}</p>
      <div aria-label="Current challenge cards">
        {Array.from({ length: 3 }, (_, index) => (
          <div data-testid="challenge-slot" key={cards[index]?.id ?? `empty-${index}`}>
            {cards[index]?.number ?? ""}
          </div>
        ))}
      </div>
    </section>
  );
}
```

- [x] **Step 5: Run the component tests**

Run:

```bash
npx vitest run src/features/game-table/components/game-table.test.tsx
```

Expected: all Turn HUD and Challenge Ribbon tests pass.

- [x] **Step 6: Commit persistent game state UI**

```bash
git add src/features/game-table/components/TurnHud.tsx src/features/game-table/components/ChallengeRibbon.tsx src/features/game-table/components/game-table.test.tsx
git commit -m "feat: add turn and challenge status"
```

## Task 7: Build contextual seat selection and Action Dock

**Files:**
- Create: `src/features/game-table/components/ActionDock.tsx`
- Create: `src/features/game-table/components/PlayerSeat.tsx`
- Modify: `src/features/game-table/components/game-table.test.tsx`

- [x] **Step 1: Write failing Action Dock tests**

Add tests that render a selected player and selected public card:

```tsx
import { ActionDock, type TableTarget } from "./ActionDock";

test("offers lowest and highest for a selected player", () => {
  const actions: string[] = [];
  const target: TableTarget = { kind: "player", playerId: "maya", playerName: "Maya" };
  render(<ActionDock target={target} disabled={false} onReveal={(choice) => actions.push(choice.kind === "player" ? choice.minMax : "public")} />);
  screen.getByRole("button", { name: "Reveal Maya's lowest card" }).click();
  screen.getByRole("button", { name: "Reveal Maya's highest card" }).click();
  expect(actions).toEqual(["min", "max"]);
});

test("offers one explicit public-card reveal", () => {
  const target: TableTarget = { kind: "public", cardId: "public-1" };
  render(<ActionDock target={target} disabled={false} onReveal={() => undefined} />);
  expect(screen.getByRole("button", { name: "Reveal selected public card" })).toBeDefined();
});
```

- [x] **Step 2: Implement the Action Dock contract**

Create `ActionDock.tsx` with:

```ts
export type TableTarget =
  | { kind: "player"; playerId: string; playerName: string }
  | { kind: "public"; cardId: string };

export type RevealChoice =
  | { kind: "player"; playerId: string; minMax: "min" | "max" }
  | { kind: "public"; cardId: string };
```

Render no dock when `target` is null. For a player target, render two native buttons with the exact accessible names in the test. For a public target, render one button. Disable every button when `disabled` is true.

- [x] **Step 3: Implement compact `PlayerSeat` selection**

`PlayerSeat` receives:

```ts
interface PlayerSeatProps {
  player: PublicPlayer;
  position: SeatPosition;
  isViewer: boolean;
  canSelect: boolean;
  selected: boolean;
  onSelect: (player: PublicPlayer) => void;
}
```

Render the seat as a `<section data-position={position}>` with the player name as its heading, a visible active-turn label, collection-set count (`Math.floor(collection.length / 3)`), hand-card count, and a compact fan/row of `NanaCard` instances. The target button must be named `Select ${player.name}` and expose `aria-pressed={selected}`. **The viewer's own seat remains selectable:** revealing your own lowest or highest card is legal under the existing engine and action contract. Hidden opponent cards stay unnamed as values; the viewer's private hand may display its known values.

- [x] **Step 4: Run tests and static checks**

Run:

```bash
npx vitest run src/features/game-table/components/game-table.test.tsx
npm run typecheck
npm run lint
```

Expected: all commands exit 0.

- [x] **Step 5: Commit contextual actions**

```bash
git add src/features/game-table/components/ActionDock.tsx src/features/game-table/components/PlayerSeat.tsx src/features/game-table/components/game-table.test.tsx
git commit -m "feat: add contextual reveal actions"
```

## Task 8: Compose the responsive multiplayer Game Table

**Files:**
- Create: `src/features/game-table/components/GameTable.tsx`
- Create: `src/features/game-table/components/game-table.module.css`
- Modify: `src/features/game-table/components/game-table.test.tsx`

- [x] **Step 1: Write an integration test for target selection and action payloads**

Create a four-player `PublicGameState` fixture in the test file. Render `GameTable` with `onAction={vi.fn()}`. Click `Select Maya`, click `Reveal Maya's lowest card`, and assert:

```ts
expect(onAction).toHaveBeenCalledWith("reveal-player", {
  targetPlayerId: "maya",
  minMax: "min",
});
```

Select a hidden public card, click `Reveal selected public card`, and assert:

```ts
expect(onAction).toHaveBeenCalledWith("reveal-public", { cardId: "public-1" });
```

Also select the viewer's seat and assert `Reveal Aldi's highest card` emits `targetPlayerId: "me"` and `minMax: "max"`. This is a regression test for the legal self-targeting rule.

- [x] **Step 2: Implement `GameTable` as the selection owner**

`GameTable` accepts:

```ts
interface GameTableProps {
  state: PublicGameState;
  actionPending: boolean;
  onAction: (action: MultiplayerAction, data?: unknown) => void;
}
```

Use `createMultiplayerTableView(state)`, `createSeatLayout(state.players, state.viewerId)`, and local state `TableTarget | null`. Clear the target whenever `state.timestamp` changes or `view.canReveal` becomes false. Disable target selection and Action Dock buttons when `actionPending` is true.

Also preserve the observed reveal sequence in local state: when a poll introduces a newly revealed card ID, append it; when the projection has no revealed cards, clear the sequence. On initial load/reconnect, seed from the selector's stable player-seat/public-area order because the current server projection does not expose historical reveal order. Add a rerender test covering public-first then player-second reveals and a reset to zero revealed cards. This keeps normal play accurate without changing the server contract; the later Event Rail phase will make event order reconnect-safe.

Render:

1. `TurnHud` in the top bar;
2. `PlayerSeat` for each named seat position;
3. a central `<section aria-label="Public cards">` containing public `NanaCard` targets;
4. `ChallengeRibbon` above the selected action;
5. `ActionDock` below the ribbon.

The public-card label is `Select hidden public card ${index + 1}`. Revealed cards are display-only and named `Public card ${number}`.

The seat layout intentionally returns an empty array for fewer than two players and for a viewer who is not seated. Render an explicit "Waiting for players" placeholder in both cases so a lobby with a single player never shows a blank table.

- [x] **Step 3: Implement the responsive CSS contract**

In `game-table.module.css`, use a centered CSS grid rather than fixed pixel coordinates. Add `data-player-count={state.players.length}` to the board so CSS can tune three explicit desktop compositions: 2–3 players use wider central space, 4 players use the cardinal seats, and 5–6 players use the corner/edge seats with compact hands. The desktop shell uses `min-height: 100dvh`, a maximum table width of `1440px`, and viewer-relative position hooks. A valid starting contract is:

```css
.table {
  min-height: 100dvh;
  overflow: clip;
  background:
    radial-gradient(circle at 50% 45%, rgb(29 97 75 / 96%), var(--nana-night-felt) 74%);
}

.board {
  display: grid;
  grid-template-columns: minmax(9rem, 1fr) minmax(12rem, 2fr) minmax(9rem, 1fr);
  grid-template-rows: auto minmax(18rem, 1fr) auto;
  grid-template-areas:
    "north-west north north-east"
    "west center east"
    "south-west south south-east";
}

.seat[data-position="south"] { grid-area: south; }
.seat[data-position="north"] { grid-area: north; }
.seat[data-position="west"] { grid-area: west; }
.seat[data-position="east"] { grid-area: east; }
.seat[data-position="north-west"] { grid-area: north-west; }
.seat[data-position="north-east"] { grid-area: north-east; }
.seat[data-position="south-west"] { grid-area: south-west; }
.seat[data-position="south-east"] { grid-area: south-east; }
.center { grid-area: center; }
```

At widths below `768px`, switch to a scroll-safe compact composition: central board first, opponents in a horizontally scrollable row, viewer hand and Action Dock sticky at the bottom. Do not shrink card text below 16 CSS pixels and do not disable browser zoom.

Add `:focus-visible` with a 3px `var(--nana-focus)` outline and `@media (prefers-reduced-motion: reduce)` rules that remove nonessential transitions and transforms.

- [x] **Step 4: Run focused tests**

Run:

```bash
npx vitest run src/features/game-table/components/game-table.test.tsx src/features/game-table/model
```

Expected: all table component and selector tests pass.

- [x] **Step 5: Commit table composition**

```bash
git add src/features/game-table/components/GameTable.tsx src/features/game-table/components/game-table.module.css src/features/game-table/components/game-table.test.tsx
git commit -m "feat: compose responsive game table"
```

## Task 9: Migrate `GameMain` and correct control semantics

**Files:**
- Modify: `src/components/GameMain.tsx`
- Modify: `src/components/GameRuleButton.tsx`
- Modify: `src/app/page.tsx`
- Modify: `src/app/[id]/page.tsx`

- [x] **Step 1: Replace repeated `PlayerArea` rendering with `GameTable`**

Keep the current sound effects, chat, invite-copy behavior, host Start game action, and `BigToast` only for game-over transition. Keep confetti for game over when reduced motion is not requested; use Framer Motion's `useReducedMotion()` and set `run={gameOver && !reducedMotion}`. Replace the three-column player layout and central `PublicArea` with:

```tsx
<GameTable
  state={serverState}
  actionPending={actionPending}
  onAction={act}
/>
```

Move the room ID, invite-copy action, and host Start game action into a compact top toolbar layered above `GameTable`. Keep `ChatArea` in its existing bottom corner, with a constrained responsive width, until the Social Rail plan; do not add a new collapse interaction in this phase.

- [x] **Step 2: Keep exactly one polite live region**

`TurnHud` is the single `role="status"`/`aria-live="polite"` region for turn and settlement changes. Do not add another live region in `GameMain`, because duplicate regions announce every transition twice. Confirm the HUD message is derived from semantic state rather than the poll timestamp, so unchanged one-second polls do not alter its text.

Add a `GameTable` component test that rerenders the same semantic game state with only `timestamp` changed; assert that the single status region's text remains identical.

- [x] **Step 3: Correct mislabeled controls**

Change:

- `GameRuleButton` `aria-label="Mute"` to `aria-label="Open game rules"`.
- Home GitHub `aria-label="Mute"` to `aria-label="Open NANA source code on GitHub"`.
- Keep `VolumeButton` as `aria-label="Sound"` and `FullScreenButton` as `aria-label="Fullscreen"`.

In `src/app/[id]/page.tsx`, wrap the fixed Fullscreen/Sound/Rules group in a named utility navigation (`aria-label="Game controls"`) and give it a z-index above the table toolbar without covering the Turn HUD.

- [x] **Step 4: Run component, type, and lint checks**

Run:

```bash
npx vitest run src/features/game-table
npm run typecheck
npm run lint
```

Expected: all commands exit 0.

- [x] **Step 5: Commit multiplayer integration**

```bash
git add src/components/GameMain.tsx src/components/GameRuleButton.tsx src/app/page.tsx src/app/[id]/page.tsx
git commit -m "feat: integrate tabletop game experience"
```

## Task 10: Verify responsive gameplay and release quality

**Files:**
- Modify if verification finds a defect: `src/features/game-table/components/game-table.module.css`
- Modify if verification finds a defect: `src/features/game-table/components/GameTable.tsx`
- Update: `docs/deployment-verification.md`

- [x] **Step 1: Run the full automated verification gate**

Use the repository-required Node version and run:

```bash
npm run test:run
npm run typecheck
npm run lint
npm run build
```

Expected:

- all existing and new Vitest tests pass;
- TypeScript reports no errors;
- ESLint reports zero warnings;
- Next.js production build exits 0.

- [x] **Step 2: Start the real dependencies and production application**

Use the documented Redis environment, then run:

```bash
npm run build
npm run start
```

Expected: the app serves on the configured production port and `/api/health` reports healthy Redis connectivity.

- [x] **Step 3: Complete a two-player browser session**

In two independent browser profiles:

1. create a room as Host;
2. copy the invite link;
3. join as Maya;
4. start the game;
5. verify both clients show the same active player and reveal step;
6. select Maya and reveal lowest/highest through the Action Dock;
7. select a public card and confirm it through the Action Dock;
8. verify the Challenge Ribbon shows each revealed number and settlement state;
9. verify target selection clears after the confirmed state changes;
10. verify chat, mute, fullscreen, rules, invite copy, and game-over sound still work.

Expected: no stale selection, duplicated action, clipped seat, or unexplained turn transition.

- [x] **Step 4: Verify the responsive matrix**

Use browser responsive mode at:

- `390 × 844`;
- `768 × 1024`;
- `1024 × 768`;
- `1440 × 900`.

For two, four, and six players verify:

- every player name and collection count remains visible;
- the public area, Turn HUD, Challenge Ribbon, and Action Dock do not overlap;
- keyboard focus is never hidden by chat or the sticky mobile action area;
- cards never require a horizontal page scroll;
- 200% browser zoom preserves access to every action;
- reduced-motion mode removes tilt, large card movement, and confetti.

- [x] **Step 5: Record verification evidence**

Append a dated section to `docs/deployment-verification.md` containing:

- the four automated commands and pass counts;
- tested browser and viewport matrix;
- two/four/six-player results;
- keyboard, zoom, and reduced-motion results;
- any deferred visual defects linked to a follow-up task.

- [x] **Step 6: Commit verification evidence**

```bash
git add docs/deployment-verification.md
git commit -m "docs: verify tabletop experience"
```

## Plan Self-Review

- Spec coverage: this plan covers the first deliverable only. Lobby, Event Rail, result room, generated assets, local parity, PWA, and tutorial mode are explicitly assigned to later plans rather than silently omitted.
- Placeholders: no implementation step uses `TBD`, `TODO`, or an unspecified error-handling instruction.
- Sequencing: every red test is followed by its implementation and a green verification before the task's commit; no commit intentionally leaves the test suite failing.
- Rules integrity: selecting the viewer's own hand remains supported, and all emitted action payloads keep the current server contract (`targetPlayerId`, `minMax`, and `cardId`).
- Type consistency: `TableStatus`, `MultiplayerTableView`, `SeatPosition`, `TableTarget`, `RevealChoice`, and `GameTableProps` are defined once and reused consistently.
- Next.js alignment: interactive state remains inside Client Components; `next/font` self-hosts both fonts; local images remain under `public`; Vitest follows the installed Next.js 16.4 guide.
