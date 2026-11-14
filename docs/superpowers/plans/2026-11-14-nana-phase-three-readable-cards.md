# NANA Phase 3 Readable Cards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the table a restrained felt surface, keep every opponent card back visible, and show existing NANA face artwork, including on the Challenge Ribbon, across desktop, mobile, and 200% zoom.

**Architecture:** Preserve the existing server projection and direct end-card reveal action. Render face artwork with the existing `NanaCard` component, and use CSS-contained hand scrolling rather than overlapping or shrinking cards. Do not change rules, events, lobby, or the running Docker container in this slice.

**Tech Stack:** Next.js 16 App Router, React 19, CSS Modules, Chakra UI 3, Framer Motion 14, Vitest 5, Testing Library.

---

## Scope and sequence

This is the first, independently shippable slice of `docs/superpowers/specs/2026-11-14-nana-phase-three-gameplay-design.md`. Follow it with a separate plan for authoritative event history and reconnect-safe reveal order, then a plan for confirmed-only motion, Event Rail, and the remaining accessibility pass. Do not mistake completion of this plan for completion of Phase 3.

The Phase 2 home sample-card preview and the local bot screen are not part of this slice. Do not replace the art's printed numeral; the user's request is to avoid **extra plain-number tiles or overlays**, not to remove the numeral printed inside the existing face image.

## File structure

- Modify `src/features/game-table/components/ChallengeRibbon.tsx`: display revealed face art through `NanaCard`, retain semantic card labels and three slots.
- Modify `src/features/game-table/components/game-table.module.css`: approved table surface, readable opponent and viewer hand cards; rail-free scroll containment; responsive challenge slot/card sizing.
- Modify `src/features/game-table/components/game-table.test.tsx`: red/green component assertions for artwork, hidden-value safety, and direct end-card actions.
- Create `public/img/table/nana-felt.webp`: optimized export of the approved generated felt texture.
- Create `docs/design/assets.md`: source prompt, model, generation date, approved use, output format and review notes.
- Update `docs/deployment-verification.md` only after browser measurements are complete, recording widths and keyboard/zoom results.

## Task 0: Approved felt background

**Files:** `src/features/game-table/components/game-table.module.css`, `src/features/game-table/components/game-table.test.tsx`, `public/img/table/nana-felt.webp`, `docs/design/assets.md`

- [x] **Step 1: Add a failing asset contract test in `game-table.test.tsx`.** Add `import { readFileSync } from "node:fs";` and `import { resolve } from "node:path";` near the other imports, then:

```tsx
test("uses the approved local table texture with a solid-color fallback", () => {
  const css = readFileSync(resolve("src/features/game-table/components/game-table.module.css"), "utf8");
  const asset = readFileSync(resolve("public/img/table/nana-felt.webp"));
  expect(asset.subarray(0, 4).toString()).toBe("RIFF");
  expect(css).toMatch(/\.table\s*\{[^}]*--nana-night-felt[^}]*nana-felt\.webp/);
});
```

- [x] **Step 2: Run `npm run test:run -- src/features/game-table/components/game-table.test.tsx`.** Expected: FAIL because `nana-felt.webp` does not exist.
- [x] **Step 3: Export the approved draft (`/tmp/opencode/nana-table-felt-draft.png`) to `public/img/table/nana-felt.webp` with ImageMagick `convert ... -quality 82 ...`.** Preserve its 1672 × 941 landscape dimensions and check `file` and `du -h` before committing; target less than 500 KB. If quality 82 exceeds the target, lower it to 76 and compare visually with the approved draft before acceptance.
- [x] **Step 4: Replace `.table`'s decorative gradient/pattern with the approved image:**

```css
.table {
  min-height: 100dvh;
  width: 100%;
  overflow: clip;
  color: var(--nana-text);
  background: var(--nana-night-felt) url("/img/table/nana-felt.webp") center / cover no-repeat;
}
```

No baked-in UI, word or card belongs in the asset. Keep card, ribbon and HUD backgrounds opaque enough for text readability.
- [x] **Step 5: Add `docs/design/assets.md` with the exact approved generation prompt, `openai/gpt-image-2`, generation date, draft path, optimized export path, intended gameplay-table use, crop/contrast review and whether artifact/text issues were found.** Keep this local in the repository; do not add it to the runtime UI.
- [x] **Step 6: Re-run the focused test, lint and typecheck.** Expected: all pass; the browser contrast and responsive review follows in Task 3.
- [x] **Step 7: Commit only the test, CSS, asset, manifest, spec and plan updates:** `git add src/features/game-table/components/game-table.test.tsx src/features/game-table/components/game-table.module.css public/img/table/nana-felt.webp docs/design/assets.md docs/superpowers/specs/2026-11-14-nana-phase-three-gameplay-design.md docs/superpowers/plans/2026-11-14-nana-phase-three-readable-cards.md && git commit -m "Add NANA felt table background"`.

## Task 1: Render NANA faces in the Challenge Ribbon

**Files:** `src/features/game-table/components/ChallengeRibbon.tsx`, `src/features/game-table/components/game-table.module.css`, `src/features/game-table/components/game-table.test.tsx`

- [x] **Step 1: Replace the old plain-number assertion with a failing artwork assertion.** In the `ChallengeRibbon` describe block of `game-table.test.tsx`, replace its one test with:

```tsx
test("shows revealed card artwork without a separate numeral", () => {
  const { container } = renderCard(
    <ChallengeRibbon cards={[{ id: "a", number: 7 }]} status="settling" />,
  );
  expect(screen.getByText("Checking the challenge…")).toBeDefined();
  expect(screen.getAllByTestId("challenge-slot")).toHaveLength(3);
  const slot = screen.getAllByTestId("challenge-slot")[0];
  expect(slot.getAttribute("aria-label")).toBe("Card 7");
  expect(slot.querySelector('img[src="/img/nana/card_7.png"]')).not.toBeNull();
  expect(slot.textContent).toBe("");
  expect(container.querySelectorAll('img[src="/img/nana/card_7.png"]')).toHaveLength(1);
});
```

- [x] **Step 2: Run `npm run test:run -- src/features/game-table/components/game-table.test.tsx`.** Expected: the artwork assertion fails because the ribbon currently prints `7` as text.

- [x] **Step 3: Replace the plain-number child inside each filled `<li>` with the existing card component.** Add `import NanaCard from "@/components/NanaCard";` to `ChallengeRibbon.tsx`, then replace the `<li>` children expression with:

```tsx
{card ? (
  <NanaCard
    cardId={card.id}
    number={card.number}
    isRevealed
    interactive={false}
    label={`Revealed card ${card.number}`}
    onClick={() => undefined}
    w="100%"
    h="100%"
  />
) : null}
```

Keep `<li>`'s `aria-label` and the three-slot count. The `NanaCard` image `alt=""` is intentional: the accessible label is on its wrapper. A later accessibility pass may remove redundant nested labels, but do not remove the number from assistive technology.

- [x] **Step 4: Size each filled ribbon slot as a real card, without stretching the face.** In `game-table.module.css`, replace the `.center > section:first-child li` rule with:

```css
.center > section:first-child li {
  width: clamp(44px, 6vw, 68px);
  aspect-ratio: 163 / 249;
  justify-self: center;
  display: grid;
  place-items: center;
  color: var(--nana-ink);
  background: rgb(24 33 30 / 6%);
  border: 2px dashed rgb(24 33 30 / 38%);
  border-radius: 0.65rem;
}
```

The `NanaCard` fills this sized `<li>` and retains its natural face ratio. The three slots remain distinct at mobile and zoom widths.

- [x] **Step 5: Run the same focused test and `npm run typecheck`.** Expected: both pass.
- [x] **Step 6: Commit these three files:** `git add src/features/game-table/components/ChallengeRibbon.tsx src/features/game-table/components/game-table.module.css src/features/game-table/components/game-table.test.tsx && git commit -m "Use NANA face artwork in challenge ribbon"`.

## Task 2: Show full, unoverlapped opponent card backs

**Files:** `src/features/game-table/components/game-table.module.css`, `src/features/game-table/components/game-table.test.tsx`

- [x] **Step 1: Add a ten-card opponent rendering regression test to the `PlayerSeat` describe block.** `GAME_RULES[2]` deals ten cards per hand; six players receive five each. The existing `player` fixture and `renderCard` helper remain in scope:

```tsx
test("keeps ten hidden opponent cards as separate complete backs", () => {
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
  expect(container.querySelector('img[src^="/img/nana/card_7.png"]')).toBeNull();
  expect(screen.getByRole("button", { name: "Reveal Maya's lowest card" })).toBeDefined();
  expect(screen.getByRole("button", { name: "Reveal Maya's highest card" })).toBeDefined();
});
```

- [x] **Step 2: Run `npm run test:run -- src/features/game-table/components/game-table.test.tsx`.** Expected: the rendering regression passes; it confirms all ten backs and end controls are intact. This is not the red test for CSS geometry. Before changing CSS, in a real browser with a two-player full opponent hand, measure adjacent cards using `getBoundingClientRect()` and confirm `next.left < previous.right + 3` (the existing overlap). Record this failing geometry check. If a multiplayer room cannot be reached, pause this task rather than claim TDD for an untested CSS change.

- [x] **Step 3: Replace the overlapping CSS hand rules.** In `game-table.module.css`, replace `.board [data-player-hand]`, `.handCard`, `.handCard + .handCard`, `.handCard:first-child`, `.handCard:last-child`, and `.handCard:has(button)` with this complete block. Preserve the focus/hover emphasis rule below them, and remove the now-unused `--hand-count` dependency from CSS only (the DOM test still verifies the count):

```css
.board [data-player-hand] {
  display: flex;
  justify-content: flex-start;
  align-items: flex-end;
  gap: 0.25rem;
  width: 100%;
  min-height: 4.5rem;
  overflow-x: auto;
  overflow-y: hidden;
  padding: 0.3rem 0.2rem 0.6rem;
  scrollbar-color: var(--nana-turn-gold) var(--nana-night-felt);
  scrollbar-width: thin;
  scroll-padding-inline: 0.25rem;
}

.handCard {
  position: relative;
  flex: 0 0 44px;
  width: 44px;
  aspect-ratio: 163 / 249;
  filter: drop-shadow(0 0.25rem 0.2rem rgb(0 0 0 / 35%));
}

.handCard:has(button) { z-index: 2; }
```

Keep the card width at 44px in this slice; do not shrink it. Keep the responsive `.opponents` scroll at <=767px. Remove the now-unused mobile `justify-content: flex-start` override and the reduced-motion `transform: none` rules for the deleted hand rotations. Do not change collected-card grouping or backend privacy.

- [x] **Step 4: Repeat the same browser geometry measurement.** Expected: each width >=44, each next left >= previous right + 3, and each card can be scrolled into view without page-level horizontal overflow.
- [x] **Step 5: Run the focused test, `npm run lint` and `npm run typecheck`.** Expected: all pass; the full ten-card back count and end controls remain intact.
- [x] **Step 6: Commit only these two files:** `git add src/features/game-table/components/game-table.module.css src/features/game-table/components/game-table.test.tsx && git commit -m "Keep opponent card backs individually visible"`.

## Task 3: Browser matrix, focus and contrast

**Files:** `src/features/game-table/components/game-table.module.css` if verification exposes clipping, `docs/deployment-verification.md`

- [x] **Step 1: Run `npm run test:run`, `npm run lint`, `npm run typecheck`, `npm run build`.** Expected: all exit 0. Record the actual test pass/skip counts, not a guessed count.
- [x] **Step 2: Run the updated app in a local preview without modifying the running Docker stack.** Use the repository's documented environment and a non-conflicting port. In two browser contexts, create/join a room, mark guest Ready, start a game, and confirm the actual opponent backs and revealed face art in play. If a local server cannot connect to Redis, stop and report the blocker instead of claiming a browser pass.
- [ ] **Step 3: At widths 390, 768, 1024, and 1440 CSS pixels, and at 200% zoom, inspect a two-player ten-card opponent hand and a six-player five-card opponent hand.** For each card, confirm its bounding box width is >=44 CSS pixels, that `left[next] >= right[previous] + 3px`, and that every back is fully reachable through the hand's own scroll; verify `document.documentElement.scrollWidth <= window.innerWidth`. Check keyboard Tab to both end cards, visible focus and focus-driven scroll. Test with text spacing overrides and reduced motion. Any defect gets a regression assertion before a CSS fix.
  - Browser matrix, keyboard, text spacing, and reduced motion passed. The 195px effective-width reflow check simulates 200% zoom from 390px, but actual browser-chrome 200% zoom remains unverified; keep this step open.
- [x] **Step 4: Append a dated section to `docs/deployment-verification.md` with the tested browsers/viewport matrix, geometry and keyboard findings, and the four automated command results.** Note any browser checks that could not be completed. Do not claim Phase 3's Event Rail or motion is complete.
- [x] **Step 5: Commit verification evidence:** `git add docs/deployment-verification.md && git commit -m "docs: verify readable multiplayer cards"`.

## Self-review

- This plan covers the opponent-card/artwork slice only. Server event order, Event Rail, confirmed motion, disconnect live announcements, and focus management for dialogs remain separate Phase 3 work.
- The existing `NanaCard` already selects `/img/nana/card_<number>.png` for known faces and `card_back.png` for hidden cards. The Challenge Ribbon is currently the plain-number exception.
- The owner's known hidden numbers stay visible only in that owner's projection; an opponent's hidden numbers are never inferred from card IDs or exposed by this UI.
- Do not stage `.superpowers/` or the pre-existing untracked `docs/superpowers` files that belong to earlier work.
