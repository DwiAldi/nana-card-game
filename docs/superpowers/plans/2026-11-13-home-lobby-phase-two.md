# Home and Lobby Phase 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace NANA's gray mode chooser and in-table waiting state with the approved animated home screen and real, server-backed lobby.

**Architecture:** Keep the authenticated action API and atomic room repository as the only source of lobby state. Project readiness and derived presence to clients; derive disabled Start reasons from that same projection, but always enforce Start in the engine. Separate home UI, lobby UI, and lobby state helpers; leave the Phase 1 game table and local bot engine alone.

**Tech Stack:** Next 16.4 App Router, React 19, Chakra UI 3, CSS Modules, Redis repository, Vitest/Testing Library. Read `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/use-search-params.md`, `01-app/01-getting-started/03-layouts-and-pages.md`, and `01-app/01-getting-started/11-css.md` before editing pages. Spec: `docs/superpowers/specs/2026-11-13-nana-home-lobby-design.md`.

---

## File boundaries

- `src/lib/server/lobby-state.ts`: pure readiness, presence and Start eligibility; no browser or Redis dependencies. Test alongside server tests.
- `src/types/index.ts`, `src/lib/server/game-engine.ts`, `src/lib/server/game-repository.ts`, `src/lib/server/public-state.ts`: extend existing state, transitions, persistence whitelist and public projection; preserve card payloads.
- `src/lib/server/validation.ts`, `src/lib/server/game-api.ts`, `src/lib/client-api.ts`: strict ready-action request, authenticated update, heartbeat on a *lobby* poll, browser method.
- `src/features/home/HomeScreen.tsx` and `home.module.css`: mode chooser, one-time sample-card animation, create/join forms, invite prefill. `src/app/page.tsx`: thin client entrypoint (keep `useSearchParams` under the existing route's Suspense boundary if required by Next's build).
- `src/features/lobby/RoomLobby.tsx`, `lobby.module.css`, `lobby-view.ts`: six-seat display, deal facts, role-specific actions, one-time seat/ready transitions and copy feedback. `src/app/[id]/page.tsx`: stage switch, mutation/poll errors and action wiring. `src/components/GameMain.tsx`: remove the lobby-only Start; keep in-game/game-over presentation.
- Focused tests next to the modules; `docs/deployment-verification.md` records manual two-browser/accessibility checks.

## Task 1 — Lobby state contract and persistence

**Files:** Modify `src/types/index.ts`, `src/lib/server/game-repository.ts`; create `src/lib/server/lobby-state.ts`, `src/lib/server/__tests__/lobby-state.test.ts`; modify `src/lib/server/__tests__/game-repository.test.ts`.

- [ ] Write failing tests for new guest default not-ready, older player records missing both fields, invalid fields rejected by normalization, and the exact 15-second boundary. In `lobby-state.test.ts` use a `ServerState` fixture from `createGameState("room1234", hostId, "Host", 1000)` with a guest `{id: guestId, name: "Guest", seat: 2, hand: [], collection: [], isReady: false, lastSeenAt: 1000}` and assert:

```ts
expect(isConnected(guest, 15999)).toBe(true);
expect(isConnected(guest, 16000)).toBe(false);
expect(startBlocker(state, 1000)).toBe("Waiting for Guest to ready up.");
expect(startBlocker({ ...state, players: [state.players[0]] }, 1000))
  .toBe("Waiting for at least one guest.");
```

- [ ] Run `npm run test:run -- src/lib/server/__tests__/lobby-state.test.ts src/lib/server/__tests__/game-repository.test.ts`; expect failure before implementation.
- [ ] Add optional `isReady?: boolean` and `lastSeenAt?: number` to `Player` (old records may lack them). Add required `isReady: boolean` and `isConnected: boolean` to `PublicPlayer`. Implement the pure helpers:

```ts
export const LOBBY_HEARTBEAT_MS = 5000;
export const LOBBY_DISCONNECT_MS = 15000;
export function isConnected(player: Pick<Player, "lastSeenAt">, now: number): boolean {
  return player.lastSeenAt !== undefined &&
    now >= player.lastSeenAt && now - player.lastSeenAt < LOBBY_DISCONNECT_MS;
}
export function startBlocker(state: ServerState, now: number): string | null {
  if (state.players.length < 2) return "Waiting for at least one guest.";
  if (state.players.length > 6) return "Room is full.";
  for (const guest of state.players.filter((p) => !p.isHost)) {
    if (!isConnected(guest, now)) return `${guest.name} is disconnected.`;
    if (guest.isReady !== true) return `Waiting for ${guest.name} to ready up.`;
  }
  return null;
}
```

  In `normalizePlayer`, add the two keys to `hasOnlyKeys`, validate optional boolean and nonnegative safe-integer timestamp, and preserve only validated keys when returning. Keep old records missing both valid. Do not add the timestamp to the public type.
- [ ] Re-run the focused tests; expect pass. The new required public fields will make typecheck red until Task 3 updates projection and affected fixtures; commit Tasks 1–3 together rather than leaving a broken intermediate commit.

## Task 2 — Engine-authoritative readiness and Start

**Files:** Modify `src/lib/server/game-engine.ts`, `src/lib/server/__tests__/game-engine.test.ts`.

- [ ] Add failing tests proving a guest can ready and unready only themselves in a lobby; host, stranger and in-game callers are denied; Start fails with an unready guest, a guest whose presence is exactly 15 seconds old, or fewer than two players; a reconnected/ready guest can be started. Verify failed transitions leave original state unchanged. Keep the existing deterministic deck test as regression.
- [ ] Run `npm run test:run -- src/lib/server/__tests__/game-engine.test.ts`; expect the new tests to fail.
- [ ] Extend `GameAction` with `{ type: "ready"; isReady: boolean }`. Set host `isReady: false, lastSeenAt: now` at creation; new joiners `isReady: false, lastSeenAt: now`. When an existing member calls Join again, keep their original name and ready state, but update only their own `lastSeenAt` before returning the cloned state. In `applyGameAction`, after `requireMember`, add a lobby-only ready case that rejects hosts (`ForbiddenError`), copies state, changes the actor's fields to `isReady`/`lastSeenAt: now`, and returns the clone. In Start, after player-count/rule checks but **before** deck creation, call `startBlocker(next, now)` and throw `ConflictError(reason)` when non-null; mark the acting host's `lastSeenAt = now` on successful Start. Host Start is a fresh authenticated action; do not require a fresh host heartbeat. The existing atomic repository `updateGame` wraps both transitions; do not introduce a separate unlocked check. Update existing engine test fixtures that intentionally Start with valid joined guests so they explicitly make those guests ready and recently seen; preserve tests for invalid starts.
- [ ] Re-run focused tests; include engine/tests in the joint Tasks 1–3 commit after projection is type-safe.

## Task 3 — Presence projection and throttled authenticated poll

**Files:** Modify `src/lib/server/game-repository.ts`, `src/lib/server/public-state.ts`, `src/lib/server/game-api.ts`, `src/lib/server/__tests__/game-repository.test.ts`, `src/lib/server/__tests__/public-state.test.ts`, and the API integration tests exercising `createGameApi`.

- [ ] Add failing tests using an injected clock: first authenticated lobby poll of an old room writes its viewer's presence; repeated poll at `now + 4999` reads without extending TTL; poll at `now + 5000` writes through `updateGame`; other guest presence is untouched; unauthorized/unknown room cannot heartbeat; poll after Start keeps the old settlement path. Test that public state exposes boolean presence/ready but never `lastSeenAt`, `cardDeck`, session information or other players' hidden numbers. Cover the exactly-15-second disconnect boundary and legacy records.
- [ ] Run `npm run test:run -- src/lib/server/__tests__/game-repository.test.ts src/lib/server/__tests__/public-state.test.ts`; expect the new tests to fail.
- [ ] In repository `pollGame`, after the member check and before settlement handling, implement the lobby branch:

```ts
if (state.gameStage === "stage:lobby") {
  const viewer = state.players.find((p) => p.id === playerId)!;
  if (viewer.lastSeenAt !== undefined &&
      now >= viewer.lastSeenAt && now - viewer.lastSeenAt < LOBBY_HEARTBEAT_MS) return state;
  return this.updateGame(roomId, (current) => {
    if (current.gameStage !== "stage:lobby") return current;
    const member = current.players.find((p) => p.id === playerId);
    if (!member) throw new ForbiddenError("You are not in this game");
    if (member.lastSeenAt !== undefined &&
        now >= member.lastSeenAt && now - member.lastSeenAt < LOBBY_HEARTBEAT_MS) return current;
    member.lastSeenAt = now;
    return current;
  });
}
```

  Note: the repository's `updateGame` always writes; the second clock check inside the retry prevents stale writes but may commit an unchanged state on a race. Test and document this behavior; do not weaken the retry/TTL contract. Add a required `now` argument to `toPublicState(state, viewerId, now)` and update the public-state tests and all call sites; `toPublicPlayer` emits `isReady: player.isReady === true` and `isConnected: isConnected(player, now)` in lobby only. For in-game/game-over retain boolean compatibility but do not label players disconnected based on lobby-only presence. Pass `now()` from all `game-api.ts` projections, including host and join. Do not derive it from `state.timestamp`.
- [ ] Re-run the repository/projection/API tests; run `npm run typecheck` and `npm run lint`; commit Tasks 1–3 together on green.

## Task 4 — Ready API and browser client

**Files:** Modify `src/lib/server/validation.ts`, `src/lib/server/game-api.ts`, `src/lib/client-api.ts`, `src/types/index.ts`, `src/lib/server/__tests__/validation.test.ts`, API tests.

- [ ] Test `parseActionInput({action: "ready", roomId: "room1234", isReady: true})`; reject string booleans, extra keys, supplied `playerId`/`lastSeenAt` and wrong room IDs. API tests cover guest success, host/stranger rejection, game-already-started rejection, and confirmed response projection.
- [ ] Run `npm run test:run -- src/lib/server/__tests__/validation.test.ts`; expect failure of the new cases.
- [ ] Add `{ action: "ready"; roomId: string; isReady: boolean }` to `ActionRequest`; add the `ready` parser case using `requireFields(input, ["action", "roomId", "isReady"])`, `validateRoomId`, and `typeof input.isReady === "boolean"` (otherwise `BadRequestError("Invalid ready state")`). Map it to the engine's ready action in `toEngineAction`; the existing authenticated/rate-limited action path and atomic repository update do the rest. Add `gameApi.ready(roomId, isReady)` and `"ready"` to `MultiplayerAction`. Do not expose timestamps or acting IDs in the request.
- [ ] Run validation/API tests, `npm run typecheck`, and commit on green.

## Task 5 — Home mode chooser and entry forms

**Files:** Modify `src/app/page.tsx`; create `src/features/home/HomeScreen.tsx`, `src/features/home/home.module.css`, `src/features/home/HomeScreen.test.tsx`.

- [ ] Write failing Testing Library tests for three mode actions, saved-name prefill, `?join=<roomId>` opening a prefilled join form, editable name and code, retaining fields after a 404/409/429, inline error with focus on relevant input, pending submit disabled, successful router push to `/${state.gameId}`, and bot routing to `/local`. Stub `gameApi` and `useRouter`, not a Redis connection.
- [ ] Run `npm run test:run -- src/features/home/HomeScreen.test.tsx`; expect failure before the new component exists.
- [ ] Build a semantic `<main>` with three native buttons and distinct create/join `<form onSubmit>` panels, associated `<label>`s, and `role="alert"` for submit errors. Reuse `useGameSettingsStore`, `useJoinRoomId` and `gameApi`; never read a query param as a trusted room identity. Keep the existing local route untouched. Move the home layout to the existing felt/ivory/gold CSS tokens; make cards/buttons wrap at narrow widths and 200% zoom. Decorative sample cards are native buttons with local-only face/back state; use CSS Modules `@keyframes` once on mount, with `prefers-reduced-motion: reduce` disabling the deal/lift. Do not make flips a prerequisite for choosing a mode.
- [ ] Run focused test, `npm run typecheck`, `npm run lint`, and commit on green.

## Task 6 — Connected six-seat lobby and transition to table

**Files:** Create `src/features/lobby/lobby-view.ts`, `RoomLobby.tsx`, `lobby.module.css`, `lobby-view.test.ts`, `RoomLobby.test.tsx`; modify `src/app/[id]/page.tsx`, `src/components/GameMain.tsx`, `src/components/GameMain.test.tsx`.

- [ ] Test pure seat mapping (six stable positions, existing `seat` order), initials for empty/Unicode/long names, real 2–6-player deal counts from `GAME_RULES` (2: 10/10; 3: 8/9; 4: 7/8; 5: 6/6; 6: 5/6), the one-player explanation, and disabled-Start reason priority from `PublicGameState`. UI tests: only the guest has Ready/Not ready, only host has Start, host Start disabled with a visible reason, status text changes only after confirmed server state, correct clipboard success/failure, and table not rendered while in lobby.
- [ ] Run `npm run test:run -- src/features/lobby src/components/GameMain.test.tsx`; expect the new tests to fail.
- [ ] In `lobby-view.ts`, define `publicStartBlocker(state: PublicGameState): string | null` mirroring the pure server helper's reason order, but reading the projected `isConnected` and `isReady` flags rather than importing a server-only module. Implement lobby component props `{state: PublicGameState; onReady: (ready: boolean) => void; onStart: () => void; actionPending: boolean; connectionError?: string}`. Use state `viewerId` to decide role; map server `seat` 1..6 to stable visual positions, render textual presence/readiness and initials avatars with `aria-hidden="true"`, show invite link via `${window.location.origin}?join=${state.gameId}` with `.catch`-visible failure. Use a server-confirmed newly occupied seat ID to trigger a one-time entry class, and server-confirmed `isReady` transition to trigger a short stamp; never replay on routine polls, never show a demo action. CSS motion is transform/opacity, ends after one play, and is suppressed by `prefers-reduced-motion`.
- [ ] In `src/app/[id]/page.tsx`, keep the polling loop but branch on confirmed `gameStage`: `RoomLobby` for lobby, existing `GameMain` for in-game and game-over. Add `ready` to action dispatch; retain last confirmed view through transient poll failures (retry at a bounded interval and show notice/disable actions), respect 429 `retryAfterSeconds`, and show a route-home action only for permanent 401/403/404. Surface start/ready errors inline in lobby; retain existing gameplay toasts. Remove lobby Start from `GameMain`; leave its game controls/table and end-game effects as-is. Keep Start guarded by `actionPending`, `publicStartBlocker`, and connection/poll status; engine is final authority.
- [ ] Run focused tests, `npm run typecheck`, `npm run lint`, and commit on green.

## Task 7 — End-to-end verification and accessibility

**Files:** Modify `docs/deployment-verification.md`; update focused tests if a verified regression is discovered.

- [ ] Run `npm run test:run`, `npm run typecheck`, `npm run lint`, `npm run build`; record exact output, not just a claim. Recheck Next 16 app-route docs before revising page behavior after a build error.
- [ ] Against a running local stack, use two browser sessions to verify create → link/code join → ready → unready → ready → Start; reconnect a disconnected guest and verify the 15-second gate. For six players, verify cards-per-hand and public-card counts, no double start, and that active gameplay still reveals the expected payload. Verify bots separately through `/local`. Do not mark browser checks done unless a local stack is actually available.
- [ ] Check at 390, 768, 1024 and 1440 px, 200% zoom, keyboard-only, and reduced-motion setting. Confirm home card flips are optional; seat entry/ready stamps settle; assistive technology does not announce every unchanged seat on a poll; focused Start/Ready buttons stay reachable. Record pass/fail and remaining deployment prerequisites in `docs/deployment-verification.md`. Commit the verification record when complete.

## Handoff

Execute sequentially: state and storage → engine → projection/heartbeat → API → home → lobby → verification. Tests must be written before each implementation change. Do not alter untracked `.superpowers/`, the existing broad spec or the Phase 1 plan. Do not implement rematch, custom avatars, lobby seat removal, or bot replacement. Do not push or merge this branch without asking.
