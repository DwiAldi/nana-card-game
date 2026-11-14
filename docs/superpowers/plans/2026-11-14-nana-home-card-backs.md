# NANA Home Card Backs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show the existing NANA back artwork on unrevealed home sample cards without changing their flip interaction.

**Architecture:** Keep state and button labels in `HomeScreen.tsx`; render the existing asset inside the button only when unrevealed. Size the image inside the existing CSS-module card box. No new assets, routing, or game state changes.

**Tech Stack:** React, Next.js public assets, CSS Modules, Vitest/Testing Library.

---

### Task 1: Replace the home sample-card backs

**Files:**
- Modify: `src/features/home/HomeScreen.test.tsx`
- Modify: `src/features/home/HomeScreen.tsx`
- Modify: `src/features/home/home.module.css`

- [x] **Step 1: Write failing coverage.** In `HomeScreen.test.tsx`, render the home screen and assert that each of its five initially unrevealed sample buttons contains an `img[src="/img/nana/card_back.png"]`. Click the first button, assert its accessible name becomes `Sample card 1: 3`, its back image disappears, and the button displays `3`. Click again and assert its image is restored with the `Flip sample card 1` accessible name. Keep the existing bot navigation assertion.
- [x] **Step 2: Check red.** Run `npm run test:run -- src/features/home/HomeScreen.test.tsx`; expect a failure on missing artwork.
- [x] **Step 3: Implement.** Import `Image` from `next/image`; in the sample-card button body replace `{revealed.includes(index) ? value : "✳"}` with `{revealed.includes(index) ? value : <Image src="/img/nana/card_back.png" alt="" width={165} height={249} unoptimized className={styles.cardBack} />}`. Set the button's back-side border to 0 so the asset's own ivory edge remains visible; add `.cardBack { display: block; width: 100%; height: 100%; object-fit: fill; border-radius: inherit; pointer-events: none; }`. Keep existing button focus, animation and reduced-motion rules; revealed numbers use the existing ivory style.
- [x] **Step 4: Verify.** Run the focused test, `npm run lint`, `npm run typecheck`, `npm run build`, and inspect the home page at desktop and mobile widths (if the app is available). Ensure the image and its ivory outline are legible and no layout shifts occur.
- [x] **Step 5: Commit.** Stage only the home component, CSS, test, and this plan, then commit as `feat: use NANA artwork on home card backs`. Leave pre-existing untracked user files untouched.
