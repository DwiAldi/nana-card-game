# NANA Phase 5A Recovery Implementation Plan

> **For agentic workers:** Use `executing-plans` for inline execution, or `subagent-driven-development` only if the owner explicitly chooses delegation. Follow tasks in order; do not parallelize changes to the shared room contracts. Keep the current feature branch/workspace unless the owner requests isolation.

**Goal:** Restore disconnected players to their existing seats, transfer an absent host's authority, and support explicit bot substitution and safe handback without leaking hidden values or damaging rematches.

**Architecture:** Keep the existing single Redis room document and WATCH transaction. Separate pure recovery transitions and viewer-scoped bot decisions from transaction orchestration. Give every committed snapshot a monotonic room revision and every seat-controller incarnation its own revision; use these to reject stale mutations and stale client snapshots.

**Tech Stack:** Next.js App Router, React, CSS Modules, TypeScript, node-redis, Vitest/Testing Library, and isolated Chromium CDP verification.

**Approved spec:** `docs/superpowers/specs/2026-11-14-nana-phase-five-a-recovery-design.md`, commit `8232f6a`.

## Steps

- [ ] Add closed recovery contracts, legacy-compatible storage, and private/public projections.
- [ ] Implement pure presence, grace, deterministic host transfer, and safe handback.
- [ ] Implement authenticated recovery intents, controller guards, and result-safe roster changes.
- [ ] Integrate viewer-scoped bot decisions, bounded reconciliation, snapshot revisions, and TTL-safe transactions.
- [ ] Wire strict API/client preconditions, stale-response rejection, and terminal seat states.
- [ ] Add restrained recovery UI to the lobby, table, and results without changing compact hands.
- [ ] Prove races, privacy, exact-once moves/deals, and expiry behavior against disposable Redis.
- [ ] Run browser/accessibility checks and automated verification, document evidence, and commit task files.

## Constraints and current-code findings

- Preserve felt, compact hand geometry, direct LOW/HIGH controls, current-round exact-once scoring, and viewer-scoped privacy. Never add reveal history, recent plays, replay data, reactions, PWA assets, general room settings, new lobby bots, or local-bot parity in this slice.
- `pollGame` currently refreshes presence only in lobby/results; `toPublicState` reports active players as connected regardless of their heartbeat. Both must change together.
- `updateGame` currently renews expiry for any changed state. Presence-only writes and initial recovery observation must use `KEEPTTL`; real player actions and bot moves retain ordinary activity expiry behavior.
- `roundResult` currently references a winner still in `players`. At results, mark excluded players until the fresh deal; do not delete a completed winner or copy the whole finished room into another result/history structure.
- Joins currently assign `players.length + 1`. After lobby removal, assign the smallest unused seat in 1–6 rather than creating duplicate seats or renumbering other players.
- A bot-controlled seat still belongs to its original human session. Actual recent authenticated owner heartbeats count as a connected human observer for pausing/resuming bots, even before handback. A valid but inactive session does not count. This avoids deadlocking the last returning owner while the bot finishes a partial challenge.
- Read `node_modules/next/dist/docs/01-app/01-getting-started/05-server-and-client-components.md` and `node_modules/next/dist/docs/01-app/01-getting-started/11-css.md` before component work. Do not assume older Next.js conventions.
- Do not rebuild/restart Docker, push, merge, discard unrelated untracked files, or alter the existing deferred Phase 3 backlog. This plan does not authorize any of those operations.

## File boundaries

Create:

- `src/lib/room-recovery.ts`: client-safe constants and recovery/control contracts; no Node imports.
- `src/lib/server/recovery-state.ts`: immutable legacy initialization, heartbeat, deadlines, host election, safe-boundary handback, and current scheduling facts. Imports types/helpers, not `game-engine`.
- `src/lib/server/recovery-actions.ts`: immutable permissions and substitute/return/remove transitions. Uses central `ApiError` classes without importing the engine, avoiding an engine/recovery circular dependency.
- `src/lib/server/multiplayer-bot.ts`: pure decision function accepting only a public bot-seat snapshot and injected random-index function.
- `src/lib/server/room-reconciliation.ts`: trusted orchestration of presence, settlement, handback, host election, and at most one bot reveal. Imports the engine, recovery helpers, and bot module; the engine never imports this coordinator.
- `src/lib/server/__tests__/recovery-state.test.ts`, `recovery-actions.test.ts`, `multiplayer-bot.test.ts`, and `recovery.integration.test.ts`: focused unit and Redis-backed verification.
- `src/features/room-recovery/recovery-view.ts`, `RecoveryBadge.tsx`, `RoomRecovery.tsx`, `RecoveryAnnouncements.tsx`, `recovery.module.css`, and corresponding `*.test.ts(x)`: shared presentation, one management disclosure, and semantic announcements.

Modify:

- `src/types/index.ts`, server `game-repository.ts`, `public-state.ts`, `game-engine.ts`, `validation.ts`, `game-api.ts`, `lobby-state.ts`, and `round-result.ts` where bot-ready finalization is necessary.
- `src/lib/client-api.ts`, `src/lib/client-game-state.ts`, `src/app/[id]/page.tsx`, and their tests.
- `src/components/GameMain.tsx`, `src/features/game-table/model/game-table-view.ts`, `components/PlayerSeat.tsx`, `src/features/lobby/RoomLobby.tsx`, `lobby-view.ts`, `src/features/results/ResultRoom.tsx`, `result-view.ts`, and affected regressions.
- `docs/deployment-verification.md`; tick only completed steps in this plan.

## Task 1 — contracts, schema, and projection

### 1.1 Write contract regressions first

In `recovery-state.test.ts`, define local fixtures using the existing engine instead of a second game implementation:

```ts
import { createGameState, applyGameAction } from "../game-engine";
const HOST = "a1".repeat(16);
const GUEST = "b2".repeat(16);
const T0 = 1_700_000_000_000;
function lobby() {
  return applyGameAction(createGameState("recover123", HOST, "Host", T0),
    { type: "join", name: "Guest" }, GUEST, T0);
}
```

Add tests proving unknown controller fields/kinds, negative/fractional/overflowing revisions and times, pending return on a human controller, excluded active-game seats, and bot-host combinations are rejected. Legacy records without recovery fields still normalize. Inject secrets/arbitrary properties into fixtures and assert the public serializer never forwards them. Keep the existing no-history suite intact.

Run `npm run test:run -- src/lib/server/__tests__/recovery-state.test.ts`; observe failures for the missing contracts/schema before implementation.

### 1.2 Add exact data contracts

Create `src/lib/room-recovery.ts`:

```ts
export const RECONNECT_GRACE_MS = 60_000;
export const BOT_REVEAL_DELAY_MS = 1_000;
export type SeatController = "human" | "bot";
export interface SeatRecovery {
  controller: SeatController;
  controlRevision: number;
  returnRequested: boolean;
  excluded: boolean;
}
export interface ControlPrecondition {
  roundNumber: number;
  controlRevision: number;
}
```

Add optional legacy-compatible fields: `Player.recovery?: SeatRecovery`, `ServerState.recoveryInitializedAt?: number`, `ServerState.revision?: number`, and `ServerState.botDueAt?: number`. Add `PublicPlayer.recovery?: SeatRecovery`, `PublicPlayer.graceEndsAt?: number`, `PublicGameState.revision?: number`, and `PublicGameState.serverNow?: number`. New rooms have explicit recovery fields; old fixtures default to human/revision 0/not returning/not excluded through shared accessors.

`revision` is the room commit counter, not game `timestamp`. Revisions are nonnegative safe integers; round numbers stay positive. Controller changes use a new token based on the next room revision, with checked arithmetic. A lobby removal and subsequent rejoin must never reuse the old controller token. Expose the expected control token, not an API that lets clients assign a new token.

Extend both closed normalizers explicitly. Omit `botDueAt` and the internal initialization marker from public JSON. `serverNow` is computed at projection time, never stored or used as a client authority source. In active games, derive human-owner connection status from presence as in lobby/results; bot readiness and human connectivity remain separate facts.

### 1.3 Verify and checkpoint

Run focused recovery/schema/public-state/no-history tests and `npm run typecheck`. Commit only the new contracts, closed mappings, and their tests with message `feat: define room recovery contracts`.

## Task 2 — pure recovery state and timing

### 2.1 Write failing transition tests

Using `lobby()` above, pin:

- At last heartbeat +14,999ms the owner is connected; at +15,000ms disconnected; grace ends at +60,000ms, not +75,000ms.
- Before grace, no host transfer. At grace, choose the next connected human by ascending seat number after the old host, wrapping to the smallest seat. Skip excluded/bot/disconnected owners. No successor means no election.
- Legacy initialization occurs once and grants a full observation window. Old timestamps cannot immediately remove a host; the baseline is not reset on later polls.
- Owner heartbeat can cancel substitution/election only if committed before it; game `timestamp`, cards, collections, readiness, and turn do not change on heartbeat/election.
- Pending handback waits during one/two revealed challenge cards and during settling; it completes at zero uncollected revealed cards or at results. Public collections and privately known own numbers do not block it. Handback clears bot scheduling and resets that seat's rematch readiness.
- All helpers leave input snapshots unchanged; failed arithmetic at the safe-integer limit does not partially mutate them.

Run `npm run test:run -- src/lib/server/__tests__/recovery-state.test.ts`; observe the new failures.

### 2.2 Implement one-purpose immutable helpers

Export these interfaces from `recovery-state.ts`:

```ts
export function initializeRecovery(state: ServerState, now: number): ServerState;
export function recordOwnerHeartbeat(state: ServerState, ownerId: string, now: number): ServerState;
export function graceEndsAt(state: ServerState, player: Player): number;
export function reconcileRecovery(state: ServerState, now: number): ServerState;
export function hasConnectedOwner(state: ServerState, now: number): boolean;
export function isSafeHandback(state: ServerState): boolean;
```

Use `max(player.lastSeenAt ?? 0, state.recoveryInitializedAt ?? 0) + RECONNECT_GRACE_MS` for deadline initialization compatibility, with safe-integer checks. Connectivity during legacy observation uses the same effective last-seen baseline. New rooms set the initialization marker at creation. Missing membership/excluded seats cannot heartbeat.

Heartbeat writes use the existing five-second throttle but reconnect after a genuine disconnected interval always updates. Clock reversal does not produce negative countdowns or falsely connected future heartbeats. Reconciliation performs eligible handbacks before host election so a sole returned bot owner can become human/host at a safe boundary. If a requested returner's heartbeat is stale, retain the bot controller and clear the expired return request rather than granting control to an absent owner.

Host transfer changes flags, not `isPlaying`. Implement successor order explicitly:

```ts
const ordered = [...players].sort((a, b) => a.seat - b.seat);
const afterHost = ordered.filter(p => p.seat > oldHost.seat);
const beforeHost = ordered.filter(p => p.seat < oldHost.seat);
const successor = [...afterHost, ...beforeHost].find(isEligibleConnectedHuman);
```

Define `isEligibleConnectedHuman` locally from the shared controller accessor, exclusion, and presence predicates. Do not persist an event when ownership changes.

### 2.3 Verify and checkpoint

Run focused recovery tests and the existing engine suite. Commit with `feat: reconcile presence and host ownership`.

## Task 3 — recovery actions, stale authority, and roster safety

### 3.1 Write failing permission and deal tests

Create `recovery-actions.test.ts`. Prove host/guest/foreign identities; exact grace boundary; connected target; target already bot; unsupported phase; stale round/actor/target control tokens; duplicate takeover; safe/unsafe handback; and removal attempted during a live round. Every denied action leaves the source unchanged.

Extend `phase-four.test.ts` for bot auto-ready, pending-return reset, excluded winner preservation, 1/2/6 participating seats, retained seat numbers/wins/chat, one fresh deal, and no score increment on exclusion/rematch. Test lobby remove/rejoin fills a vacant seat without reusing the old control token.

Run these two suites red before implementing new intents.

### 3.2 Define strict internal/public intents

Add `substitute-bot`, `request-control`, and `remove-seat` to `MultiplayerAction` and the engine union. Public requests carry actor `roundNumber`/`controlRevision`; host target actions also carry `targetPlayerId` and `targetControlRevision`.

```ts
type RecoveryIntent =
  | { type: "substitute-bot"; targetPlayerId: string; targetControlRevision: number }
  | { type: "request-control" }
  | { type: "remove-seat"; targetPlayerId: string; targetControlRevision: number };
```

Implement `applyRecoveryAction(state, intent, actorId, expected, now)` in `recovery-actions.ts`. Validate membership and expected actor token, current human host/target token/grace/phase as appropriate; `request-control` is the explicit exception that the bot seat's original owner may submit. Allow normal chat from that owner, but no human reveal/ready/start while the seat remains bot-controlled. The result is a new state, never a mutation of the input.

Split engine authority from human session authentication: add a trusted internal execution context `{ kind: "human" | "bot"; roundNumber: number; controlRevision: number }`. Only server bot orchestration may pass `kind: "bot"`; no public parser accepts it. Legacy pure-engine tests may default to human/current tokens, but network routes must supply the actual displayed preconditions and must not silently fill missing ones from fresh server state.

Protect all human game-control mutations, not only the new recovery actions. A delayed reveal must fail after bot takeover and later handback even if it is once again that player's turn. Keep the existing captured concrete card-ID retry precondition for min/max reveals.

### 3.3 Make removal compatible with results and future deals

- Lobby removal physically deletes only an eligible non-host disconnected seat; a future join uses the smallest unused 1–6 seat and a fresh control token.
- Results removal sets `recovery.excluded`, invalidates its control token, and clears its return/readiness. Keep the finished player's collection, score, winner flag, and current result untouched. Excluded owners cannot use poll/actions to return or vote.
- Define participating players as `players.filter(p => !recoveryOf(p).excluded)`. Rematch blockers/counts use that list, not the displayed finished roster. Bots satisfy rematch readiness but not human-host eligibility. Resolve pending handbacks before checking Start.
- Filter excluded rows only at the successful fresh deal. Preserve remaining original seats/wins/chat; base rules/deck sizing on participating count and retain exact-once round advancement.
- Finalization and rematch UI must not disagree: bot-ready rendering/gates derive from controller, and scoring still uses only the one current result marker.

### 3.4 Verify and checkpoint

Run recovery actions, engine, Phase 4, projection, lobby, and strict-validation tests; update old fixtures intentionally where protocol assumptions changed. Commit with `feat: add guarded seat recovery actions`.

## Task 4 — bot decisions and transactional request reconciliation

### 4.1 Write bot and scheduler tests red

Create `multiplayer-bot.test.ts` with a public snapshot fixture containing bot-owned known hand values, numberless opponent hands, public cards, and current revealed challenge. Assert null out of turn/in lobby/results/settling, only legal unrevealed targets, a single min control for one hidden card, no target for empty hands, deterministic choices for injected randomness, and preference for a known legal endpoint matching the current challenge. No learning/memory state is returned.

Privacy test: create two authoritative fixtures that differ only in foreign hidden numbers, obtain the same bot-seat projection with fixed `now`, pass the same random function, and assert identical intents. Separately assert projection JSON contains none of those hidden values. This checks the trust boundary instead of merely mocking a bot result.

Scheduler tests must pin one-second bot reveal spacing, the existing two-second settlement delay, no bot progress without a connected owner, last returning owner as a live observer, pending handback before the next bot move, and no bot auto-rematch.

### 4.2 Implement a stateless legal-choice function

Define the bot intent independently of `GameAction` so the decision module cannot request host/join/chat/recovery actions:

```ts
export type BotRevealIntent =
  | { type: "reveal-public"; cardId: string }
  | { type: "reveal-player"; targetPlayerId: string; minMax: "min" | "max" };
export function chooseBotReveal(
  view: PublicGameState,
  randomIndex: (exclusiveMaximum: number) => number,
): BotRevealIntent | null;
```

Enumerate current legal public cards and each player's hidden min/max endpoints, deduplicating a sole hidden card. Only own publicly projected values may inform known-match preference. Choose among legal matching known endpoints first; otherwise use injected randomness among all legal candidates. The server supplies `node:crypto.randomInt`; tests supply `() => 0`. No Redis, session, clock, authoritative `ServerState`, local `bot-logic.ts`, or historical memory dependency is allowed in this function.

### 4.3 Build one bounded orchestration pipeline

Export `reconcileRoom(state, ownerId, now, options)` from `room-reconciliation.ts`; options explicitly distinguish poll-only bot progress from an authenticated human action path. For each transaction attempt:

1. Verify owner membership/non-exclusion, initialize legacy recovery once, and record the authenticated owner's heartbeat.
2. Settle an already-overdue challenge through the existing engine (including legacy result finalization).
3. Complete safe pending handbacks and reconcile host transfer using current presence.
4. For a human action request, execute only its guarded action; do not sneak in a new bot reveal before a user's target selection. Reconcile safe handbacks/host flags after that action but do not execute a bot move.
5. For a poll, if an active bot has no deadline, schedule it at `now + BOT_REVEAL_DELAY_MS`. If due and a human owner is actually connected, compute one public-view intent, apply one trusted guarded engine reveal, and set the next deadline only if another bot reveal remains legal. Never loop through a whole bot turn.
6. Clear irrelevant bot deadlines at results or when the active controller changes. Preserve a stable deadline on presence-only polls; do not continually push it back.

Capture bot turn/round/controller/deadline and concrete min/max selected-card preconditions across WATCH retries. If another request consumed the due action or changed authority/turn/target, skip stale bot work and return the fresh legal state rather than revealing the next card accidentally. A harmless chat/heartbeat conflict may retry the same still-valid intent.

### 4.4 Wire repository revision and expiry atomically

Keep one write path in `updateGame`. Normalize the transitioned state before comparing, then assign the next checked `revision` only if something actually changed (including deprecated history cleanup). A no-op must not write or increment revision.

Distinguish presence/scheduling bookkeeping from game activity with an explicit comparison helper. Compare cloned states after removing only `revision`, `recoveryInitializedAt`, `botDueAt`, and player `lastSeenAt`; these fields alone cannot refresh expiry. Keep controller changes, return/remove requests, host flags, votes/chat, cards, score, and round changes in the activity comparison. A bot reveal is real activity; merely scheduling it is not.

```ts
const keepTtl = activityFingerprint(current) === activityFingerprint(next);
const expiry = keepTtl ? "KEEPTTL" : { type: "EX" as const, value: this.ttlSeconds };
```

Define `activityFingerprint` in the repository using its existing canonical JSON mechanism, without mutating either snapshot or dropping other fields. Use the result inside the same WATCH/MULTI write, preserving history cleanup semantics.

Replace the stage-specific `pollGame` branches with the coordinator. Keep a read fast path only when it proves no heartbeat, legacy initialization, settlement, handback, election, or bot deadline can be due. It is safer to begin with the correct transaction path and retain no-op write avoidance than to use the old stage-only shortcut.

### 4.5 Verify and checkpoint

Run pure bot/recovery/engine tests, the existing cross-bundle conflict regression, and all non-Redis tests. Commit with `feat: reconcile bot play through atomic room updates`.

## Task 5 — strict protocol, client ordering, and removal errors

### 5.1 Write API/client regressions red

Extend `src/app/api/__tests__/game-api.test.ts`: no cookie/foreign actor/origin fail safely; unknown bot authority, client-assigned host/controller/deadline, malformed target token, and missing context are 400; lost host/controller/round are 403 or 409 as appropriate. Excluded or missing seats return a stable terminal seat-unavailable code/message without a room snapshot.

Add `src/lib/client-api.test.ts` if no matching suite exists. Assert every control action sends the displayed context; chat does not impersonate a bot or bypass exclusion. Update route mock API signatures. Client-state tests must prove a delayed same-round snapshot cannot restore an old host/controller/excluded state, including a poll spanning a local action and an older projection with no revision.

### 5.2 Define the new network contract and error mapping

Require `roundNumber` and actor `controlRevision` on start/ready/rematch/reveal/recovery mutations. Keep host/join/chat payloads otherwise as currently defined. Target recovery actions additionally require `targetPlayerId`/`targetControlRevision`. Use the existing strict key whitelist and safe-integer validators; no permissive `data` envelope or actor identity field.

Old open tabs missing these control preconditions must receive a safe 400 explaining that the room controls need refreshing. Do not accept missing context by reading the latest server token: that would authorize an old request under a new controller. Update all maintained test clients, browser harnesses, and HTTP smoke payloads with the new contract.

Add an optional finite `code` to `ApiError` and public `GameApiError`, preserving generic redaction for unknown errors. Use `ROOM_SEAT_UNAVAILABLE` for excluded/missing membership, with safe copy such as “You are no longer seated in this room.” Do not persist unbounded removed-player tombstones. Polling is never an implicit join; existing explicit lobby joining remains the only permitted re-entry flow.

At `game-api.ts`, send both poll and non-bootstrap actions through the same reconciliation rules inside `repository.updateGame`. Preserve selected-card capture across attempts. Never authorize a host action against the old pre-reconciliation `member` object.

Extend `acceptConfirmedState` in this order: room identity, monotonic round/stage, monotonic stored `revision`, then `serverNow` for equal-revision projections whose connection status changed with time. A revision-less older payload cannot replace an already-versioned same-room snapshot. Retain the existing action epoch guard.

### 5.3 Verify and checkpoint

Run `npm run test:run -- src/app/api/__tests__/game-api.test.ts src/app/'[id]'/page.test.tsx src/lib/client-game-state.test.ts src/lib/client-api.test.ts` plus lint/typecheck. Commit with `feat: wire recovery protocol and client ordering`.

## Task 6 — shared recovery presentation

### 6.1 Write UI/view regressions red

Build public fixtures for connected human, disconnected in grace, disconnected eligible, bot, pending return, excluded completed winner, and transferred host. Test derived status/action eligibility before component rendering. For UI tests use the existing happy-dom/Chakra conventions and fixed server time.

Assert: one management disclosure; guests never get host buttons; pending/offline actions disabled; removal needs explicit confirmation and Cancel restores focus; takeover failure stays adjacent; owner return request changes to a waiting state; handback re-enables controls only after confirmed state; countdown ticks do not repeatedly announce; no focus stealing on polls; public winner art and compact card nodes remain mounted.

### 6.2 Implement minimal components, then integrate

`recovery-view.ts` takes only `PublicGameState` and estimated server time. Derive eligibility from server-projected controller/presence/deadline/stage; all hints remain non-authoritative. Use the participating roster for consent/counts and the completed roster for the scoreboard.

`RecoveryBadge` displays one compact semantic label near identity: Connected, Reconnecting · Ns, Disconnected, Bot, Returning, or Leaving next round. Estimate server time from `serverNow` plus elapsed `performance.now()`, not an assumed synchronized client wall clock. Countdown spans are not live regions.

`RoomRecovery` uses native `<details><summary>Room recovery</summary>` with a short status per affected seat, host-only Substitute bot/Remove controls, an owner-only Return to my seat button, and inline Remove/Cancel confirmation. Waiting is an explanation/default, not a mutation that extends grace. Keep 44px targets, opaque readable surfaces, constrained widths, wrapping labels, and no new modal/focus trap. Closing/unmounting the disclosure cleans up its timers. Errors use an adjacent alert.

`RecoveryAnnouncements` renders one polite live region from semantic transitions only (connection/host/controller/return/exclusion), comparing IDs/kinds rather than countdown values or full snapshot references. Do not append these messages to chat or a retained feed. Do not announce all seats repeatedly on initial hydration.

Mount management/announcements once at the room-route level with sensible in-flow placement; render badges within existing lobby/seat/result rows, not a second permanent scoreboard. Pass the existing `onAction`/pending/error contract through `RoomLobby` and `GameMain` as needed. Replace nested ternary action dispatch with an exhaustive switch so recovery actions cannot accidentally fall through to chat.

Gate table reveals on confirmed human controller and non-exclusion in `game-table-view.ts`, not merely viewer turn. Keep the original bot owner's private hand projection legitimate but read-only until handback. Keep chat's current safety/pending behavior. At results, outgoing rows remain visible, bot rows display automatic readiness, pending returns reset to human waiting, and ready totals exclude outgoing seats.

On transient polling loss retain the entire last confirmed room. On `ROOM_SEAT_UNAVAILABLE`, session expiry, or missing room, render explicit terminal copy and Back home. An action-side terminal error must stop polling/interaction just as a poll-side one does.

### 6.3 Verify and checkpoint

Run recovery components/views, table model/component, lobby, result, route, and client tests. Run lint/typecheck. Commit with `feat: show room recovery controls and connection states`.

## Task 7 — Redis concurrency, TTL, and exact-once coverage

### 7.1 Create a separately prefixed integration suite

Follow the existing `redis.integration.test.ts` setup: require `TEST_REDIS_URL`, generate a per-run prefix, inject a controlled clock, delete only suite-owned keys, and close owned clients. Keep absent-Redis skips explicit. Do not use `.env` Redis as a fallback or create production fixture routes.

Write each test with barriers or explicit timestamps rather than hoping parallel requests conflict:

1. Heartbeat across lobby/game/results commits presence but preserves PTTL and game timestamp. Scheduling-only bot metadata and legacy initialization also preserve PTTL. A real reveal/chat renews ordinary idle expiry.
2. Concurrent first accesses initialize one observation marker and do not penalize legacy absent players immediately.
3. Pause substitution after reading an eligible target; commit target reconnect; release substitution and assert retry rejects with target still human. Reverse commit order and assert reconnect can request safe handback, not silently undo substitution.
4. Pause an old host's management action; commit successor election on another owner's poll; release and assert old authority fails. Concurrent elections produce one host in deterministic order.
5. Race several polls at one due bot action: exactly one new revealed card, one next deadline, and no duplicated collection/win. Force an unrelated WATCH retry and preserve the chosen concrete card.
6. Pause a human reveal; commit bot substitution and later safe handback; release the original human action and reject the obsolete controller token even though the same owner controls the seat again.
7. Request handback during partial reveal/settling, advance clock through settlement, and assert one control transition before another bot move. A single returning owner can drive this completion. Without any owner heartbeats, repeated reconciliation does not advance bots.
8. Race rematch Start with pending return and with exclusion: exactly one valid roster/control outcome; any changed precondition retries against current eligibility. Excluded winner art/result remains available until the single next deal, and wins never increment again.
9. Remove and explicitly rejoin in lobby; existing seats remain unique and unchanged, new control token differs, and a request captured before removal cannot edit the new membership.
10. Every returned snapshot is viewer-scoped, contains no history/session/deck data, and has a monotonic revision. Spoofed bot authority and malformed persisted metadata fail closed.

### 7.2 Run red/green with disposable Redis

Check that `nana-phase5a-redis` and port 6398 are free before creating the disposable instance:

```sh
docker run -d --rm --name nana-phase5a-redis -p 127.0.0.1:6398:6379 redis:8.10.3-alpine redis-server --save '' --appendonly no
TEST_REDIS_URL=redis://127.0.0.1:6398 npm run test:run -- src/lib/server/__tests__/recovery.integration.test.ts
```

If the name/port is occupied, choose a different isolated name/port; do not stop someone else's service. Observe failures before fixing any newly exposed race. Run the complete Redis-enabled suite afterward. Commit with `test: prove recovery races and heartbeat expiry`.

## Task 8 — browser evidence and completion

### 8.1 Start an isolated preview

Use the disposable instance above and a free preview port. If using 2333:

```sh
REDIS_URL=redis://127.0.0.1:6398 APP_ORIGIN=http://localhost:2333 npm run dev
```

Use `localhost` for the existing Next dev setup. Adapt `/tmp/opencode/nana-compact-hands.mjs` and `/tmp/opencode/nana-phase4-browser.mjs` into a new `/tmp/opencode/nana-phase5a-browser.mjs`; update action payloads for the new explicit control context. These are local verification utilities, never production hooks.

### 8.2 Exercise real recovery flows

- Two isolated cookies: create/join/ready/start, interrupt one client, inspect last-confirmed board and disabled controls, reconnect inside grace, and verify same seat/hand/wins/chat.
- Three human contexts: let the host expire, verify successor order and loss of old-host buttons, return the original host without stealing authority, and reject a delayed old-host action.
- Host substitution after grace: verify Bot label, paced legal moves, hidden-value privacy, and paused play when no human observer remains. Resume via a real owner reconnect. Force only server timestamps in disposable Redis to avoid waiting a full minute; still execute actual HTTP transitions.
- Owner return during a partial challenge: verify pending state, completion at the safe boundary, unchanged seat/cards/score, and stopped bot moves. Test owner return at results and the explicit fresh readiness gate.
- At results, exclude a disconnected winner: preserve winner art, outgoing row, score and current result; start one valid supported fresh deal without that seat. With fewer than two remaining, verify the explicit blocker. Poll the removed owner's session and inspect the terminal screen.
- Check 2–6-player layouts at 390/768/1024/1440px and narrow reflow. Keep compact hands scrollbar-free and all end targets accessible. Test long names, keyboard-only management/confirmation/return, focus restoration, reduced motion, and text spacing. Record actual browser-chrome zoom/screen-reader results only if performed; reflow simulation is not an equivalent audit.

### 8.3 Run all gates and record exact evidence

Stop only the temporary preview before building. Run:

```sh
npm run test:run
TEST_REDIS_URL=redis://127.0.0.1:6398 npm run test:run
npm run lint
npm run typecheck
npm run build
git diff --check
```

Report runtime/version, actual counts, skips, warnings, and unperformed checks in `docs/deployment-verification.md`. If doing a built-app smoke, launch `.next/standalone/server.js` with the required assets rather than treating `next start` as a standalone-container verification. Do not claim deployment-pinned Node/container validation from the shell's Node 22 run.

Review the diff against every acceptance item in the approved spec, including no retained history and no changes to local bot mode. Stop the named disposable Redis and temporary browser/server resources. Tick this plan's completed steps, update the existing Phase 5 backlog item to distinguish completed recovery from remaining reactions/options/PWA, and commit only task-owned files. Keep the feature branch; no push/merge/Docker app restart is authorized.

## Self-review coverage

All approved spec areas map to tasks: presence/grace/legacy initialization and host transfer → 1–2/4/7; explicit bot/return/remove permissions → 3/5; privacy and bounded bot play → 4/7; rematch consent and completed-winner preservation → 3/6/7; public protocol, monotonic ordering, terminal states → 1/5/6; accessible restrained UI → 6/8; full validation, evidence, and cleanup → 7–8. Reactions, general settings, PWA, local-bot parity, and deployment remain excluded.
