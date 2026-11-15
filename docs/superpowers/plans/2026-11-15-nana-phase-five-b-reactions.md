# NANA Phase 5B Quick Reactions Implementation Plan

> **For agentic workers:** Use `executing-plans` inline, or `subagent-driven-development` only if the owner chooses delegation and capacity is available. Run tasks sequentially because schema, protocol, and UI share the room contract. Keep the current feature branch/workspace unless the owner requests isolation.

**Goal:** Add the approved six captioned emoji reactions throughout multiplayer rooms, with authoritative three-second expiry/cooldown and no game-state side effects or retained feed.

**Architecture:** One optional current-reaction slot belongs to each seat in the existing Redis room document. A dedicated authenticated reaction transition bypasses gameplay reconciliation while preserving membership/controller checks and room revisions. The client uses a separate social request lane and a shared server-derived clock to render and expire bubbles without blocking card controls.

**Tech Stack:** TypeScript, Next.js App Router, React, CSS Modules, existing Redis WATCH transactions, Vitest/Testing Library, isolated Chromium CDP.

**Approved spec:** `docs/superpowers/specs/2026-11-15-nana-phase-five-b-reactions-design.md`, commit `5444911`.

## Steps

- [ ] Add the closed reaction contract, pure authoritative send/expiry helpers, projection, and lifecycle clearing.
- [ ] Wire an isolated reaction API path, TTL preservation, cooldown responses, and deterministic Redis races.
- [ ] Implement the approved accessible picker/bubbles and independent client request/clock/announcement behavior.
- [ ] Verify real room flows and responsive/focus behavior, run all gates, record evidence, and commit task files.

## Boundaries and design checks

- No new reveal/reaction history arrays, chat messages, bot reactions, free text, sound, sticker assets, turn nudges, general settings, PWA work, or local-bot parity.
- `createRoomReconciler` currently performs settlement, handback, election, and bot scheduling. **Do not route reaction sends through it or through `applyGameAction`.** The reaction path may record its authenticated owner's heartbeat but cannot settle a challenge or drive an unrelated transition.
- Preserve the existing round/controller preconditions, closed storage/public projection, monotonic snapshot acceptance, compact card DOM, exact-once scoring, and Phase 5A recovery flow.
- `activityFingerprint` must discard the current-reaction slot alongside coordination fields, so sending and cleanup do not renew room expiry. Other card/chat/recovery activity retains its current TTL behavior.
- Three seconds is the server lifetime and cooldown, not three seconds after each received poll. A delayed first response must not receive a new full display period.
- Do not rebuild/restart the running Docker app, push, merge, or touch unrelated untracked files. Use only disposable Redis and an isolated preview for live checks.
- Read installed Next guides `node_modules/next/dist/docs/01-app/01-getting-started/05-server-and-client-components.md` and `11-css.md` before component edits.

## Task 1 — authoritative reaction state and lifecycle

**Files:**
- Create `src/lib/reactions.ts`, `src/lib/server/reactions.ts`, and `src/lib/server/__tests__/reactions.test.ts`.
- Modify `src/types/index.ts`, `src/lib/server/game-repository.ts`, `public-state.ts`, `room-reconciliation.ts`, `game-engine.ts`, `recovery-actions.ts`, and `recovery-state.ts`.

### 1.1 Write failing contract and transition regressions

Create local tests using `createGameState` and `applyGameAction` to build the room. Use opaque IDs and a fixed clock:

```ts
const HOST = "a1".repeat(16);
const GUEST = "b2".repeat(16);
const T0 = 1_700_000_000_000;
const reactionId = () => "11".repeat(12);
const expected = (state: ServerState, id: string) => ({
  roundNumber: state.roundNumber ?? 1,
  controlRevision: recoveryOf(state.players.find(p => p.id === id)!).controlRevision,
});
```

Pin all six kinds, all three room stages, out-of-turn eligibility, source immutability, stale round/controller, unknown/excluded/bot owners, invalid random IDs, cooldown at 2,999ms versus exactly 3,000ms, and overflow. Compare every field other than the sender's current reaction and allowed heartbeat/legacy initialization bookkeeping: gameplay timestamp, revealed cards, bot deadline, host flags, readiness, wins, result, and chat must be identical. Include a deliberately overdue settling fixture and an expired host grace to prove sending a reaction does not reconcile either.

Storage tests reject unknown reaction keys, arbitrary strings/emoji/captions, malformed event IDs, unsafe/fractional/negative expiry, and arrays. Projection tests omit expired/disconnected/bot/excluded reactions and all arbitrary injected fields while preserving hidden-value safety. Legacy rooms without reaction fields remain unchanged.

Run `npm run test:run -- src/lib/server/__tests__/reactions.test.ts`; observe the missing-feature failures before implementation.

### 1.2 Add exact shared contracts and checked helpers

Create client-safe `src/lib/reactions.ts`:

```ts
export const REACTION_DURATION_MS = 3000;
export const REACTIONS = {
  nice: { emoji: "👏", caption: "Nice one!" },
  laugh: { emoji: "😂", caption: "Haha" },
  wow: { emoji: "😮", caption: "Wow!" },
  think: { emoji: "🤔", caption: "Thinking…" },
  oops: { emoji: "😅", caption: "Oops" },
  love: { emoji: "❤️", caption: "Love it" },
} as const;
export type ReactionKind = keyof typeof REACTIONS;
export interface SeatReaction {
  id: string;
  kind: ReactionKind;
  expiresAt: number;
}
```

Export a closed `isReactionKind(value: unknown): value is ReactionKind` using own-property membership, not truthiness on an inherited object key. Add optional `reaction?: SeatReaction` to both `Player` and `PublicPlayer`. Never store a caption, sender name, card values, or a list of old IDs inside the reaction slot.

Server helpers:

```ts
export function applyReaction(
  state: ServerState, kind: ReactionKind, actorId: string,
  expected: ControlPrecondition, now: number,
  generateId: () => string,
): ServerState;
export function clearExpiredReactions(state: ServerState, now: number): ServerState;
```

Check membership/non-exclusion, human controller, displayed round/controller tokens, kind/time/ID validity, and the existing slot's `expiresAt > now` before changing anything. Record the authenticated human's heartbeat with the existing helper, which proves current connectivity; reject unusable/future-clock presence. Calculate `now + 3000` with checked arithmetic, not saturation. Use `crypto.randomBytes(12).toString("hex")` at the API boundary; tests inject deterministic IDs. The engine is not the source of reaction IDs.

Export `ReactionCooldownError` from `src/lib/server/reactions.ts`, extending the central `ApiError` with status 429 and a bounded positive `retryAfterSeconds = ceil((expiresAt - now) / 1000)` for the API. Other safe authorization/conflict errors reuse central error types. Failed sends do not alter source snapshots or clear other players' slots.

`clearExpiredReactions` copies only affected players and removes expired slots, never appends history. Cleanup on authenticated poll/action access runs after the requester's membership check. The dedicated reaction path also cleans expired slots after its own authority checks. Projection independently hides expired slots even before cleanup; a pure read of an inactive room need not perform a write.

### 1.3 Integrate schema, projection, and clearing points

Extend the closed player normalizer with an explicitly mapped `{ id, kind, expiresAt }` record. Use the 24-lowercase-hex opaque event-ID format and a safe expiry capable of representing a three-second duration. No expiry-time comparison belongs in storage normalization; runtime projection/cleanup supplies `now`.

Pass `now` and existing presence/controller facts into the public player serializer. Return a fresh mapped reaction only while `expiresAt > now` and its owner is connected, human-controlled, and nonexcluded. Never forward arbitrary properties even if called directly with an injected fixture.

Clear slots in the shared fresh-deal path (initial and rematch), bot substitution, safe human handback, exclusion, and physical removal. Ordinary host transfer keeps each unchanged owner's slot. On poll/normal action reconciliation, clean expired slots without changing game logic. Do not make `settleIfOverdue` itself an event-expiry clock or add reaction behavior to bot decisions.

### 1.4 Verify and commit

Run focused reaction/schema/projection/Phase 4/recovery/no-history suites and typecheck. Commit task-owned files with `feat: define ephemeral seat reactions`.

## Task 2 — isolated API, expiry preservation, and real races

**Files:**
- Modify `src/lib/server/validation.ts`, `game-api.ts`, `game-repository.ts`, and `src/lib/client-api.ts`.
- Create `src/lib/server/__tests__/reactions.integration.test.ts`; update `src/app/api/__tests__/game-api.test.ts` and `src/lib/client-api.test.ts`.

### 2.1 Write API and TTL tests red

API tests cover authenticated send in each phase, unknown kinds/keys, missing/stale displayed preconditions, foreign/excluded/bot seats, cooldown status/header, no-store responses, generic internal errors, and no gameplay side effects in overdue-settlement/host-expiry/due-bot fixtures. Assert the reaction branch does not call the normal reconciliation factory.

The public request is exactly:

```ts
{ action: "react", roomId, kind, roundNumber, controlRevision }
```

No acting ID, target, caption, expiry, event ID, bot context, or arbitrary `data` object is accepted. Keep `react` outside the internal gameplay `GameAction` union and bot intent union. A standalone `gameApi.react(roomId, kind, expected)` method uses the same explicit-field `control(expected)` serializer as existing controls.

### 2.2 Add the dedicated authenticated branch

After existing origin/session/action-rate checks, recognize `react` before `toEngineAction`. Create one fixed request timestamp and one request-scoped generated event ID. Use `repository.updateGame` with `applyReaction`; each WATCH attempt rechecks the current slot/tokens. A losing concurrent send must encounter the committed cooldown, not replace the winner.

Return the ordinary viewer-scoped state with repository-owned revision and projection `serverNow`. On `ReactionCooldownError`, return 429 with a safe error, `retryAfterSeconds`, `Retry-After`, and `Cache-Control: no-store`; do not expose raw error data. This is a local social-action rejection, not a reason to pause room polling.

Extend `activityFingerprint` to remove only `player.reaction` in addition to its existing coordination exclusions. Retain all other recovery/readiness/card/chat fields. Both sending and expiry cleanup then use `KEEPTTL`, and actual other activity still renews expiry. A reaction-only revision increment is expected and remains useful for response ordering.

### 2.3 Force real WATCH conflicts

Use a unique per-run key prefix and explicit `TEST_REDIS_URL`; no `.env` fallback. Following the Phase 5A barrier helper, force these transactions to read the same starting document before release:

1. Two same-seat sends: one event commits, the other gets cooldown, one current slot and no new chat/score/card effects.
2. Different-seat sends: both latest slots survive a retry, no overwritten room state.
3. Expiry cleanup versus a new send at the boundary: retry cannot erase the newly committed unexpired slot.
4. Send versus rematch/substitution/handback/exclusion: stale authority cannot show the old reaction after the lifecycle transition; valid commit order clears as specified.
5. Presence/reaction/cleanup PTTL remains positive and non-increasing. A real reveal/chat still renews expiry. No-op access without expiry changes does not increment revision.

Use controlled timestamps and exact watched-read/attempt assertions; plain `Promise.all` without a barrier is not proof of conflict. Delete only suite-owned keys and release all barriers/clients in `finally` blocks.

### 2.4 Verify and commit

Run focused API/client/reaction/Redis tests, then the full suite with and without disposable Redis, lint, and typecheck. Commit with `feat: deliver reactions without advancing gameplay`.

## Task 3 — picker, bubbles, independent requests, and clock safety

**Files:**
- Create `src/features/reactions/ReactionPicker.tsx`, `ReactionBubble.tsx`, `ReactionAnnouncements.tsx`, `reactions.module.css`, and corresponding tests.
- Create `src/lib/client-server-clock.ts` and `src/lib/client-server-clock.test.ts`.
- Modify `src/lib/client-api.ts`, `src/app/[id]/page.tsx`, `src/features/room-recovery/RoomRecovery.tsx`, `src/features/game-table/components/PlayerSeat.tsx`, `src/features/lobby/RoomLobby.tsx`, `src/features/results/ResultRoom.tsx`, `src/components/GameMain.tsx`, and affected tests.

### 3.1 Pin client behavior before implementation

Use the existing happy-dom/Chakra conventions. Test six fixed visible labels, named native trigger and choices, keyboard activation, Escape focus return, outside-click focus preservation, pending/error/cooldown hints, bot/excluded/offline gating, once-only announcements, initial/reloaded snapshots without an entrance announcement, expiry while polling fails, and no timer leaks after close/unmount.

Route tests hold a reaction promise unresolved while triggering a legal reveal: the card action must still dispatch. Reverse response order and assert `acceptConfirmedState` preserves the newest gameplay/controller snapshot. A reaction failure must not clear game/recovery errors or start a terminal loop; existing terminal codes still stop all interaction safely. Double clicks before React flushes state must not dispatch two local sends.

Assert that sending/expiring a bubble preserves the same hand image nodes and all nine winning-art nodes. Outgoing winner rows must stay legible and do not display reactions once excluded.

### 3.2 Share accurate server-derived time without changing public JSON

Record monotonic request start/receipt times in the client API's successful-response path. Keep timing metadata in a client-local `WeakMap<PublicGameState, ResponseTiming>` so it does not become stored/public protocol data or a historical event log.

```ts
interface ResponseTiming {
  receivedAt: number;
  conservativeServerNow: number;
}
```

Use `performance.now()` and `serverNow + full request elapsed time` at receipt as a conservative upper estimate, then add elapsed monotonic time. This may expire a bubble slightly early on a slow request, but must never restart or extend an already-expired reaction. Validate timing arithmetic; direct unit fixtures without response metadata fall back to their fixed `serverNow`. Never trust a synchronized client wall clock.

Extend the route's existing `RecoveryClock` to consider both disconnected grace deadlines and current reaction expiry deadlines. Keep one shared provider; do not create a new interval per seat or rerender the whole card tree on countdown ticks. Wake at the nearer of the next deadline and one second, stop when no future deadlines remain, and clean up on state changes/unmount. Do not move the clock backward when accepting another response. Preserve all Phase 5A grace/countdown tests.

### 3.3 Render the approved restrained UI

Use emoji/captions exclusively from `REACTIONS`; native emoji require no generated assets. `ReactionBubble` consumes the shared clock and renders beside the corresponding name only before its real expiry. Keep wrapping space and no card overlay. For a fresh confirmed ID, a short opacity/4px entrance is optional; initial snapshots have no entrance. Disable movement under reduced motion. No sound or persistent animation.

`ReactionPicker` has one 44px React button, `aria-expanded`/`aria-controls`, and six ordinary buttons. Do not use an ARIA menu unless implementing its full arrow-key pattern; ordinary tab order is sufficient. Open near viewer controls in the same surface, not an extra permanent roster. Escape closes/restores trigger focus; outside interaction closes without stealing focus. After sending, close and return focus unless the user already moved elsewhere. Announce neither cooldown ticks nor expiry.

Render the picker in lobby, active game, and results; render bubbles in existing player rows/seats. Keep independent sender error/pending/cooldown feedback adjacent, with opaque project colors, minimum targets, no horizontal overflow, and long-name wrapping. Preserve recovery disclosure, ready controls, and compact hands.

`ReactionAnnouncements` is one route-level polite region. Compare bounded current reaction IDs, not full snapshots/revisions, and skip first hydration. Announce sender + caption once for each newly received still-active ID. Expiry/reloads/poll repetition produce no backlog. Keep it separate from persisted chat and existing recovery announcements.

### 3.4 Add a separate social request lane

At the room route, use `reactionPending`, `reactionError`, and a synchronous in-flight ref distinct from `actionPending` and the game action epoch. Capture displayed actor round/control from the confirmed snapshot at invocation. Do not call the normal `act` callback or change game pending state for a reaction.

Apply successful responses through `acceptConfirmedState`; never replace newer gameplay with a delayed social snapshot. Keep polling active during a reaction and respect the existing game-action epoch for game responses. Isolate failures from game/recovery feedback. Route terminal membership/session/room errors through the existing lifecycle stop logic; a 429 cooldown remains local. Pass `onReact` and social state via explicit props/context rather than adding a catch-all gameplay action.

### 3.5 Verify and commit

Run new reaction/clock tests plus route, client, recovery UI, table, lobby, and results regressions. Run full non-Redis tests, lint, and typecheck. Commit with `feat: add captioned quick reaction picker`.

## Task 4 — live verification and completion

### 4.1 Use disposable resources only

Confirm a free name/port before creating `nana-phase5b-redis` on loopback 6398. Do not stop an occupied service to make room. Start a temporary preview with `REDIS_URL` pointed there and matching `APP_ORIGIN`. Use independent browser contexts/cookies. A browser harness belongs in `/tmp/opencode/nana-phase5b-browser.mjs`, not a production fixture route.

### 4.2 Exercise real social/game concurrency

- Two humans send/receive each of the six choices in lobby, active game, and results. Bubbles expire without a poll; same-seat rapid requests hit server cooldown; different seats coexist. Reload during display shows only remaining lifetime, and reconnect after expiry shows nothing.
- Send while another legal reveal is pending, and reveal while a reaction request is delayed. Check snapshot ordering, original card nodes, no accidental settlement/bot turn/host transfer, and unchanged chat/wins/readiness.
- Substitute/return/exclude a sender and start a rematch while an old reaction response is delayed. No old incarnation's bubble may reappear. Bots never send; a returning bot owner waits for confirmed human control.
- Inspect 2–6-player room layouts at 390/768/1024/1440px and narrow reflow, including long names, recovery badges, result scoreboard/outgoing winner, and compact hand end controls. Exercise picker keyboard Tab/Enter/Space/Escape, outside close, focus restoration, offline/error/cooldown states, reduced motion, and text spacing. Observe live-region updates to prove no polling/countdown repetition.
- Save screenshots and structured results. Actual browser-chrome 200% zoom and screen-reader use must be reported as unverified unless performed; narrow reflow is not an equivalent audit.

### 4.3 Final gates, evidence, and cleanup

Stop the temporary dev preview before building. Run:

```sh
npm run test:run
TEST_REDIS_URL=redis://127.0.0.1:6398 npm run test:run
npm run lint
npm run typecheck
npm run build
git diff --check
```

If verifying the generated production runtime, launch `.next/standalone/server.js` with its required static/public assets rather than claiming `next start` verifies the standalone image. Record actual Node/runtime, warnings, counts/skips, checked flows, artifacts, and limitations in `docs/deployment-verification.md`. Verify every approved spec section, tick this plan, stop only owned temporary resources, and commit task files. Update the existing Phase 5 todo to leave room options and PWA pending. Do not push, merge, or rebuild/restart the user's Docker stack.

## Self-review coverage

Closed vocabulary, bounded ephemeral state, projection, and lifecycle clearing map to Task 1. Atomic cooldown, authentication, gameplay isolation, TTL, and real request races map to Task 2. Picker/bubbles, independent pending/error handling, late-response clock safety, accessible focus and announcements map to Task 3. Multi-stage/2–6-player browser flows, all automated gates, evidence, and cleanup map to Task 4. Phase 5C/5D and deferred Phase 3 work remain excluded.
