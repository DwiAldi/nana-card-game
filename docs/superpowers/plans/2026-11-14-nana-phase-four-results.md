# NANA Phase 4 Results Implementation Plan

> **For agentic workers:** Use executing-plans inline for the already-approved prototype and result/rematch behavior. Track each coarse step below.

**Goal:** Replace the game-over toast with a winner-led result room, exact-once room-win totals, and unanimous host-started rematches.

**Architecture:** Add optional legacy-compatible score/result metadata to the existing room document. Finalize scores inside settlement; rematch actions recheck the current round and all readiness/presence gates in the same transaction. A shared winning-reason selector and a client result view render only public collected cards, never reveal history.

**Tech Stack:** Next.js App Router, React, CSS Modules, existing TypeScript engine/Redis repository, Vitest/Testing Library.

## Steps

- [x] Server result/score contracts, strict schema, projection, and exact-once settlement tests.
- [x] Authenticated round-scoped rematch votes/start, result presence, API/client wiring, and Redis race tests.
- [x] Approved responsive result UI, score/readiness rows, winning art, pending/error/reconnect behavior, and focused UI tests.
- [x] Full automated checks and live two-client verification; record evidence and commit.

## Task 1 — current-round result

Create `src/lib/round-result.ts` with `WinningReason = "three-sets" | "sevens" | "sum-seven"`, `RoundResult = { roundNumber: number; winnerId: string; reason: WinningReason }`, and `winningReason(collection)` matching the existing engine's precedence: nine collected cards, a set of 7s, then two collected sets whose numbers sum to seven. Export `winningReasonText` for plain result copy. Add optional `roundNumber`, `roundResult` to `ServerState`/`PublicGameState`, and optional `wins`, `rematchReady` to both player contracts.

Create `src/lib/server/round-result.ts` to finalize an existing confirmed winner exactly once on a cloned game-over snapshot. If a current result exists, return unchanged. Otherwise require a real winning collection, increment that winner's safe-integer win count once, store the current marker, and reset all rematch votes. Call it after winning settlement and for legitimate legacy game-over access; do not change the existing game-over/no-winner guard behavior.

Extend the closed normalizers in `src/lib/server/game-repository.ts`: validate safe nonnegative wins, booleans, positive round numbers, and a whitelist-only result matching the room's round/member/reason; continue dropping deprecated `history`. Extend `src/lib/server/public-state.ts` with explicit primitive metadata mapping (never copy arbitrary result/player properties). Test in `src/lib/server/__tests__/round-result.test.ts`, including nine cards → one win, all sum pairs, reload/poll idempotence, malformed metadata, legacy rooms, and absent history. Run the focused suite red before implementation, then green.

## Task 2 — rematch actions

Add `rematch-ready` (`roomId`, `roundNumber`, `isReady`) and `rematch-start` (`roomId`, `roundNumber`) to the strict request union in `src/lib/server/validation.ts`, the internal engine union in `src/lib/server/game-engine.ts`, and `MultiplayerAction`. Reject client-supplied scores, winner identity, result metadata, or unrelated fields. Map these in `src/lib/server/game-api.ts`; add matching methods in `src/lib/client-api.ts` and dispatch in `src/app/[id]/page.tsx`.

Extract the existing fresh-deal code into a private engine helper used by initial start and rematch start. Preserve initial-lobby permissions. Result votes update only the acting member's vote/presence. Result start requires the host, current round/result, 2–6 members, every vote true, and every member connected; refresh the acting host's presence from its authenticated request. Increment the safe round counter, keep wins/identity/room/chat, clear old result/collections/votes/winner flags, and create fresh opaque card IDs.

Reuse result-screen presence heartbeats in repository polling. Recheck stage inside the heartbeat transaction so a racing rematch cannot be overwritten. Expand `src/lib/server/__tests__/redis.integration.test.ts` to prove one score under racing settlement and one fresh round under racing starts, plus last-vote/withdrawal conflicts and stale-round rejection. Verify every API projection still omits history/foreign hidden values.

## Task 3 — result room

Create `src/features/results/ResultRoom.tsx`, `result-view.ts`, and `results.module.css`. Input: confirmed state, pending boolean, onAction callback, connectionError/actionError. Derive the winner from current result; safe fallback uses a valid legacy winner collection. Group only winning public collection cards into triplets. Use `NanaCard` display-only or existing `next/image` conventions, with real art, accessible labels, minimum 44px width, and no separate numeric tiles. Render all three triplets for the three-set condition.

Use the existing felt/ivory/gold tokens and the refined hierarchy: winner and art first, then a single scoreboard sorted by wins (seat breaks ties), ready/waiting/disconnected status in the same player row, then the ready toggle and host-only Start. Only the currently available main action is gold. Explain the blocker adjacent to controls; surface action failures and connection retries without clearing confirmed results. Focus the result heading on entry, not every poll; return focus to the game table after a successful rematch. Use a plain list/semantic headings, no new modal or perpetual animation.

Integrate in `src/components/GameMain.tsx` while retaining chat and room sound preferences; replace the old game-over toast/confetti treatment. Prevent fixed table utility controls from covering results in `src/app/[id]/page.tsx`. Add `ResultRoom.test.tsx`, update `GameMain.test.tsx` and route/client tests as needed. Verify nine face images and no hidden-hand art; host/guest, unready/pending/disconnected/errors; result heading focus; and polling stability. Run focused tests red, implement, then green.

## Task 4 — verification

Run `npm run test:run`, `npm run lint`, `npm run typecheck`, `TEST_REDIS_URL=<disposable Redis> npm run test:run`, and `npm run build`. Use isolated sessions and a disposable room to complete a winning collection, verify both results and unchanged wins on reload, toggle both rematch votes, verify host-only gating, start once, and confirm fresh concealed cards with scores/room/sessions retained. Inspect the actual UI at 390/768/1024/1440px and reduced motion; report any unavailable actual browser 200% zoom check without claiming it passed. Save evidence in `docs/deployment-verification.md`, stop temporary resources, commit only task files, and leave Docker/push/merge decisions to the owner.
