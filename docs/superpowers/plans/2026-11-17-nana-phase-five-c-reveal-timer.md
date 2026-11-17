# NANA Phase 5C Time per Reveal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Tick each completed step; do not remove constraints.

**Goal:** Add one host-configurable Off/30/60/90-second budget per reveal, with authoritative end-turn expiry, unchanged collected sets, and a small accessible settings/countdown interface.

**Architecture:** Closed shared timer contracts and pure server helpers own configuration, consent revisions, and choice deadlines. Existing authenticated reconciliation and Redis WATCH transactions enforce expiry, separating committed timeout progress from rejection of a late requested reveal. Client controls consume ordered snapshots and the existing shared monotonic clock; reactions remain isolated from gameplay.

**Tech Stack:** Next.js 16.4.6 App Router/React 19, TypeScript, Redis optimistic transactions, Vitest/happy-dom, existing CSS modules and project tokens.

**Approved spec:** `docs/superpowers/specs/2026-11-17-nana-phase-five-c-reveal-timer-design.md` (`dd70b2b`).

---

## Steps

- [ ] Establish timer contracts, closed storage/projection, and pure configuration/choice transitions.
- [ ] Integrate authoritative expiry, commit-before-reject semantics, and TTL-safe reconciliation.
- [ ] Wire the validated API/client protocol and prove consent/deadline races with disposable Redis.
- [ ] Add the compact host selector, shared-clock countdown, and scoped announcements.
- [ ] Verify real timed rooms, run final gates sequentially, document evidence, clean up, and commit.

## Nonnegotiable boundaries and execution setup

- **Timer only.** No pre-game bot seats, join locking, sound defaults, generic settings framework, PWA work, turn nudges, local-bot parity, or reveal/timeout history.
- Default Off preserves untimed gameplay. Host edits only in lobby/results; meaningful changes clear participating human readiness, including results-host consent. Existing bot readiness and initial-lobby host rules remain.
- Reactions cannot trigger timer reconciliation. Chat/presence/polls cannot refresh an existing deadline. No timeout worker, client-trusted expiry, or unattended missed-turn catch-up.
- Preserve compact hands, privacy, recovery, collected art, exact-once room wins, current game-rule settlement, and monotonic snapshot ordering.
- Continue in the current `feature/tabletop-clarity` checkout unless the owner asks for isolation. Do not switch branches or move user changes. Leave `.superpowers/` and the unrelated untracked 2026-11-13 documents alone. No push, merge, production Docker rebuild/restart, or external document publishing.
- Before code, read `AGENTS.md` and `node_modules/next/dist/docs/01-app/01-getting-started/05-server-and-client-components.md`. No browser or build is needed for planning.
- RAM pressure previously interrupted verification. Run `free -h` before heavy work; run tests with `--maxWorkers=1` and bounded Node heaps. Do not overlap tests/build/browser/preview. Close each browser room's contexts before opening the next. If available RAM becomes scarce, stop owned heavy resources and report the limitation rather than repeating an unbounded run.
- Every implementation task follows red → minimal implementation → focused green → regression gate → scoped commit. A missing export/behavior assertion is an acceptable initial red; unrelated test setup failures are not. Update this plan's completed step without rewriting requirements.

## File map and contracts

| File | Responsibility |
| --- | --- |
| `src/lib/reveal-timer.ts` (new) | Closed duration/choice types, defaults, revision and timestamp validation; no server/browser imports. |
| `src/lib/server/reveal-timer.ts` (new) | Pure configuration, deadline lifecycle, and expiry transitions. |
| `src/lib/server/room-command.ts` (new) | Request-scoped committed-reconciliation/rejected-intent outcome, not Redis storage or HTTP rendering. |
| `src/lib/server/room-reconciliation.ts` | Order settlement/recovery/timer/intent/bot work once per watched attempt. |
| `src/lib/server/game-engine.ts` | Existing deal/reveal/settle lifecycle hooks and direct consent guards; do not duplicate game rules in JSX. |
| `src/lib/server/game-repository.ts` | Closed normalization, per-attempt clock injection, and explicit preserve-TTL transition envelope. |
| `src/lib/server/{validation,game-api,public-state}.ts` | Strict network contract, authenticated configuration action, safe projection and HTTP outcome. |
| `src/lib/client-api.ts`, `src/app/[id]/page.tsx` | Displayed token capture, confirmed response ordering, timer errors/pending integrated with the game lane. |
| `src/features/reveal-timer/` (new) | `RevealTimerSettings.tsx`, `RevealCountdown.tsx`, `TimerAnnouncements.tsx`, `reveal-timer.module.css`, and tests. |
| `src/features/room-recovery/RoomRecovery.tsx` | Extend existing shared clock's deadline list, not another clock provider. |
| `src/features/lobby/RoomLobby.tsx`, `src/features/results/ResultRoom.tsx` | Explicit timer-controls slots near setup/readiness. |
| `src/components/GameMain.tsx`, `src/features/game-table/components/PlayerSeat.tsx` | Route props/read-only value and active-seat countdown placement; do not alter local mode behavior. |

Use these names consistently:

```ts
export const REVEAL_TIMER_SECONDS = [0, 30, 60, 90] as const;
export type RevealTimerSeconds = typeof REVEAL_TIMER_SECONDS[number];
export interface TimerConfigPrecondition { timerRevision: number }
export interface RevealChoice {
  id: string;
  playerId: string;
  roundNumber: number;
  controlRevision: number;
  expiresAt: number;
  startedByTimeout: boolean;
}
```

Add optional `revealTimerSeconds`, `timerRevision`, and `revealChoice` fields to stored/public state for fixture/legacy compatibility. Shared readers resolve absent configuration to zero without mutating state. New rooms explicitly store zero/zero. The current choice's `startedByTimeout` describes the current interval, not a past-event collection; it permits an accurate once-only timeout announcement without inventing a history feed. Controller-only token replacement retains this flag and deadline. Initial snapshots never announce it. Make this bounded current-record detail explicit in the spec when implementing, without expanding user-facing scope.

Network controls use:

```ts
type TimerUpdate = {
  action: "set-reveal-timer";
  roomId: string;
  seconds: RevealTimerSeconds;
  roundNumber: number;
  controlRevision: number;
  timerRevision: number;
};
// start/ready/rematch-ready/rematch-start require displayed timerRevision.
// reveals require displayed timerRevision and optional choiceId at parsing;
// timed gameplay additionally requires the exact active choiceId.
// Off permits no choiceId; reactions/recovery/chat keep their existing contract.
```

## Task 1 — closed contract, pure transitions, storage, and projection

**Create:** `src/lib/reveal-timer.ts`, `src/lib/reveal-timer.test.ts`, `src/lib/server/reveal-timer.ts`, `src/lib/server/__tests__/reveal-timer.test.ts`.
**Modify:** `src/types/index.ts`, `src/lib/server/game-repository.ts`, `src/lib/server/public-state.ts`, `src/lib/server/game-engine.ts`.
**Extend tests:** `src/lib/server/__tests__/{game-repository,public-state,game-engine}.test.ts`.

- [ ] **1.1 Write contract/default/normalization/projection failures.** Assert precisely zero/30/60/90; reject fractional/string/negative/unknown values and unknown record fields. Absent fields read as Off without adding an active choice or altering readiness. Reject unsafe revisions/times, nonopaque IDs, wrong player/round/control binding, and active choices in Off/lobby/settling/results. Test overflow before addition, not after unchecked arithmetic. Public projection maps each allowed field explicitly and never exposes another hand's numbers or session material.

  Starting shared contract regression:

  ```ts
  import { expect, test } from "vitest";
  import { REVEAL_TIMER_SECONDS, isRevealTimerSeconds } from "@/lib/reveal-timer";
  test("allows only the four approved durations", () => {
    expect(REVEAL_TIMER_SECONDS).toEqual([0, 30, 60, 90]);
    for (const value of [0, 30, 60, 90]) expect(isRevealTimerSeconds(value)).toBe(true);
    for (const value of [1, 29, 120, -1, 30.5, "30", null]) expect(isRevealTimerSeconds(value)).toBe(false);
  });
  ```

- [ ] **1.2 Run red.** `NODE_OPTIONS=--max-old-space-size=1536 npm run test:run -- --maxWorkers=1 src/lib/reveal-timer.test.ts src/lib/server/__tests__/reveal-timer.test.ts`. Confirm the missing timer exports or behavior fail.

- [ ] **1.3 Implement shared validation and immutable helpers.** Implement `isRevealTimerSeconds`, `timerSecondsOf`, `timerRevisionOf`, and checked `timerDeadline(now, seconds)` (Off returns no deadline). Server helper exports: `configureRevealTimer(state, actorId, seconds, expected, now)`, `syncRevealChoice(before, after, now, makeId)`, and `expireRevealChoice(state, now, makeId)` returning `{ state, expired }`. `expected` combines existing `ControlPrecondition` with `TimerConfigPrecondition`; `makeId: () => string` is injected for deterministic tests, cryptographically random in production. No helper may use a client clock, Redis, browser state, or retained reveal knowledge.

  Core duration check:

  ```ts
  export function isRevealTimerSeconds(value: unknown): value is RevealTimerSeconds {
    return typeof value === "number" && REVEAL_TIMER_SECONDS.some(seconds => seconds === value);
  }
  ```

  `configureRevealTimer` checks authenticated membership, connected human host, nonexclusion, lobby/results, displayed round/control/configuration tokens, then returns unchanged state for a same-value update. A genuine change increments configuration revision with overflow checking and clears human readiness, preserving bot/excluded semantics and all cards/results/reactions/chat. Default new rooms to Off/zero. Normalize/map the closed fields in repository/public state.

- [ ] **1.4 Implement/test lifecycle decisions without scheduling effects.** Before-deadline expiry returns the same state; exact-deadline expiry conceals uncollected revealed cards, advances to the same ordinary next-seat rule used by settlement, retains collections/wins, clears obsolete bot deadline, and starts one next-choice interval at `now`. Reuse the existing turn-selection/conceal helpers rather than copy rules. Continuing accepted reveals rotate the choice ID/deadline; settling/results remove it; fresh deal or settled next seat gets a fresh choice; controller-only replacement changes ID/control token, preserving expiry. Reject unsupported missing active timed choices rather than granting a reset through ordinary observation. No-op access must not mint another ID.

- [ ] **1.5 Run green and regressions, then commit.** Run focused new tests plus repository/public/engine suites with one worker. Confirm Off produces unchanged untimed transitions and state is not mutated. Commit task-owned files: `feat: define time-per-reveal state and transitions`.

## Task 2 — authoritative reconciliation, commit-before-reject, and TTL

**Create:** `src/lib/server/room-command.ts`, `src/lib/server/__tests__/room-command.test.ts`.
**Modify:** `src/lib/server/{room-reconciliation,game-repository,game-engine}.ts`.
**Extend tests:** `src/lib/server/__tests__/{room-reconciliation,game-repository-conflict,game-repository}.test.ts` and new timer tests.

- [ ] **2.1 Write failing reconciliation cases.** Use injected numeric times and fixed IDs. Cover settlement precedence, one timeout per request, no bot reveal after a timeout in that request, exact deadline, rejected reveal preserving progress, no-op polls preserving ID, controller handback preserving deadline, reaction bypass, chat/heartbeat non-reset, and first return after a long absence expiring only one old choice. Test that an accepted reveal resets while an invalid target does not. A frozen request-arrival time followed by an advanced retry clock must reject a now-expired reveal.

- [ ] **2.2 Run focused red.** `NODE_OPTIONS=--max-old-space-size=1536 npm run test:run -- --maxWorkers=1 src/lib/server/__tests__/room-command.test.ts src/lib/server/__tests__/room-reconciliation.test.ts`.

- [ ] **2.3 Add a nonserialized write envelope.** Keep repository callers receiving `ServerState`, but let a transition return a controlled `RoomWrite` when TTL must be preserved:

  ```ts
  export interface RoomWrite {
    state: ServerState;
    preserveIdleExpiry: true;
  }
  export type GameTransitionResult = ServerState | RoomWrite;
  export type GameTransition = (state: ServerState) => GameTransitionResult | Promise<GameTransitionResult>;
  ```

  Unwrap inside `updateGame` before normalization/revision assignment and never serialize the envelope. Preserve existing activity-fingerprint behavior otherwise; omit choice bookkeeping from the activity fingerprint. Only automatically expired/bookkeeping-only writes request preservation. An accepted reveal/chat/configuration edit still renews ordinary idle TTL. Update fake repositories/transition runners to unwrap just as production does; an internal envelope is not an allowed public/stored field. Do not globally ignore hands/turn/timestamp/configuration in the fingerprint to disguise automatic progress.

- [ ] **2.4 Implement attempt-local time and a command outcome.** Extend reconciliation to accept `number | (() => number)` for deterministic legacy tests and fresh production attempt time. Obtain the decision time once at the beginning of each watched attempt; supply the actual clock function from API/repository, not an already-frozen production request time. Authenticate membership before any timer write. Order: clear expired reactions/heartbeat → settle an already-settling challenge → recovery → derive valid choice binding → expire an active due choice → validate/apply the requested intent only if it still targets the displayed incarnation → sync post-action choice. After a timeout, skip bot dispatch and any additional timeout.

  `createRoomCommand(ownerId, readNow, options)` returns `{ transition, rejection }`; `transition` is a `GameTransition`, and `rejection(): ApiError | undefined` reflects only the latest attempted result. Reset attempted outcome on every invocation. If a valid owner submitted a late/stale reveal while a due timeout is reconciled, return the timeout state/envelope, record a 409 conflict for after commit, and do not apply that reveal. For unrelated invalid input/authority without due progress, retain existing rejection semantics. Clear a stale attempt's rejection when a successful retry yields another legitimate outcome. Repository/storage failure must win over any provisional command rejection.

  API integration in Task 3 follows this ordering:

  ```ts
  const state = await repository.updateGame(roomId, command.transition);
  const rejected = command.rejection();
  if (rejected) throw rejected;
  return jsonNoStore(toPublicState(state, session.playerId, now()));
  ```

  Pin the original reveal's choice/active/controller identity and concrete LOW/HIGH target across retries. Never reinterpret it after another reveal, timeout, rematch, or handback. Apply equivalent guards to paced bot reveals; use the bot's current public projection, not a stale first-attempt target. Returning owners must not gain another duration through controller changes. Off must bypass all timed-choice enforcement.

- [ ] **2.5 Verify and commit.** Run timer/reconciliation/repository/bot/recovery tests with one worker. Check explicit no-op/TTL-envelope assertions and commit: `feat: reconcile reveal deadlines atomically`.

## Task 3 — consent-safe API, client transport, and real Redis races

**Modify:** `src/lib/server/{validation,game-api,game-repository}.ts`, `src/lib/client-api.ts`, `src/types/index.ts`.
**Create:** `src/lib/server/__tests__/reveal-timer.integration.test.ts`.
**Extend tests:** `src/lib/server/__tests__/{validation,game-api}.test.ts`, `src/lib/__tests__/client-api.test.ts`, existing affected readiness/recovery/reaction fixtures.

- [ ] **3.1 Pin the protocol with failing tests.** Strictly validate `set-reveal-timer`, required `timerRevision` on configuration/ready/start/rematch requests, and displayed revision/choice ID on reveals. For timed play a missing/wrong choice ID is a conflict, not server-minted authority. Recovery/chat/reaction payloads must not unexpectedly require timer tokens. Reject unknown settings/actor/expiry fields before storage. Test guest/former-host/bot/excluded/disconnected/mid-round edits and unchanged-value behavior. Test failed updates preserve prior readiness. Clients serialize explicit allowed fields, never spread arbitrary metadata into JSON.

- [ ] **3.2 Run red.** `NODE_OPTIONS=--max-old-space-size=1536 npm run test:run -- --maxWorkers=1 src/lib/server/__tests__/validation.test.ts src/lib/server/__tests__/game-api.test.ts src/lib/__tests__/client-api.test.ts`.

- [ ] **3.3 Implement and update direct engine guards.** Add `set-reveal-timer` to the validated action and room action types. Use dedicated pure configuration transition after authenticated authority checks; do not accidentally drive a bot/timeout just to change an option. Bind initial/rematch readiness and Start to displayed configuration revision inside the same watched update. Direct engine call sites used by tests must carry consent explicitly too; missing network tokens cannot be filled with the latest server revision. `gameApi.setRevealTimer` serializes selected seconds plus displayed tokens. Reveal transport carries the exact displayed choice ID when present. Existing response timing metadata and `acceptConfirmedState` remain the source of transport/ordering behavior. Return post-commit 409 for a late reveal while the due timeout remains stored; the next poll supplies the confirmed board.

- [ ] **3.4 Add deterministic Redis barriers and TTL evidence.** Use the explicit `TEST_REDIS_URL` opt-in, random per-run prefix, watched-read pause gates, attempt counters, and finally-release/client cleanup pattern in `src/lib/server/__tests__/reactions.integration.test.ts`. Do not rely on unbarriered `Promise.all` as proof. Force: settings versus Ready; settings versus initial/rematch Start; change-away-and-back versus old consent; competing timeout polls; before-deadline reveal versus timeout; retry clock crossing expiry; two reveals from one displayed choice; partial handback/substitution; and expired late reveal committing one timeout despite 409. Assert exact stored revision/choice/turn/card effects and that only one new interval begins. Verify positive non-increasing PTTL on automatic expiry/bookkeeping, normal renewal on accepted reveal/chat/genuine configuration change, and reaction API isolation even with a due timer. Same-seat later-turn stale choice IDs must fail.

- [ ] **3.5 Run full server gates sequentially and commit.** Run non-Redis tests, then full Redis tests, each with `NODE_OPTIONS=--max-old-space-size=1536 ... -- --maxWorkers=1`; then lint and typecheck separately. No preview/build/browser concurrently. Commit: `feat: expose consent-safe reveal timer controls`.

## Task 4 — compact configuration, countdown, and announcements

**Create:** `src/features/reveal-timer/RevealTimerSettings.tsx`, `RevealCountdown.tsx`, `TimerAnnouncements.tsx`, `reveal-timer.module.css`, and matching `.test.tsx` files.
**Modify:** `src/app/[id]/page.tsx`, `src/lib/client-game-state.test.ts`, `src/features/room-recovery/{RoomRecovery.tsx,RoomRecovery.test.tsx}`, `src/features/lobby/{RoomLobby.tsx,RoomLobby.test.tsx}`, `src/features/results/{ResultRoom.tsx,ResultRoom.test.tsx}`, `src/components/GameMain.tsx`, `src/features/game-table/components/PlayerSeat.tsx`, affected table/route tests.

- [ ] **4.1 Write UI/route regressions first.** Four labeled options and host-only edits; guest/read-only display; Save disabled for unchanged/offline/pending values; a failed save keeps confirmed configuration and consent; delayed success cannot override a rematch; draft survives repeated same-revision polls but resets on a newer revision/host loss. Hold social/game requests to prove lanes remain independent. Test only one select, no unrelated settings. Countdowns use server time/choice deadline, not local wall clock; a delayed/reloaded snapshot cannot restart a duration. Zero displays updating without hiding cards/advancing locally. Poll failure retains the board. Preserve original hand images and all winning-art nodes through ticks/configuration responses.

  The settings component accepts `{ state, pending, error, connectionError, onSave }`, where `onSave(seconds: RevealTimerSeconds): void`. `RevealCountdown` accepts `{ state, playerId }` and consumes `RecoveryTime`; it renders only for the matching active timed choice. `TimerAnnouncements` accepts `{ state, connectionError }` and uses one polite region with no countdown live output.

- [ ] **4.2 Run new UI tests red.** `NODE_OPTIONS=--max-old-space-size=1536 npm run test:run -- --maxWorkers=1 src/features/reveal-timer`.

- [ ] **4.3 Implement a small settings surface.** Use a native labeled select, Off/30/60/90 options, Save, visible helper copy, inline error, and existing project tokens. Pass an explicit `timerControls?: ReactNode` slot through lobby/results rather than duplicating route logic. Add timer handling to the existing game action lane with a dedicated timer error, distinct from reaction pending/errors. Capture displayed tokens at invocation; update only through confirmed-state acceptance. Preserve unsaved selection across same-revision polls; discard it on a new configuration incarnation. Use accessible native keyboard/select behavior and 44px controls; no modal or generic settings framework.

- [ ] **4.4 Extend the existing clock and seat rendering.** Append `state.revealChoice?.expiresAt ?? 0` to `RecoveryClock`'s current deadline list. Keep its monotonic floor, transport metadata, one timeout schedule, expiry wakeup, and cleanup unchanged in principle. `RevealCountdown` shows ceiling seconds remaining, or “Time up · updating…” at zero; no mutation/fetch in the component. Include a compact read-only setting value in game UI, but do not change local mode or replace keyed hands. Timer ticks update consumers only. No extra per-seat interval or rerendering/remounting the table tree.

- [ ] **4.5 Scope announcements without a log.** Ignore initial hydration, offline catch-up, ticks, and same snapshots. For a new confirmed `timerRevision`, announce the saved value once. For transition into a current choice marked `startedByTimeout`, announce once only when the client previously observed the preceding active choice; key deduplication on round/player/deadline rather than controller-only replacement ID so handback cannot repeat it. Do not announce an old initial/reloaded timeout or infer a timeout from an unrelated normal turn change. Keep bounded current refs only; no state/chat/recent-play history. Include tests for a delayed snapshot, controller token replacement, and expiry ticks.

- [ ] **4.6 Verify and commit.** Run new UI tests plus route/client/lobby/results/table/recovery/reaction tests, then full non-Redis suite, lint, and typecheck sequentially. Commit: `feat: add time-per-reveal selector and countdown`.

## Task 5 — live room verification, final gates, evidence, cleanup

**Modify:** `docs/deployment-verification.md`, this plan's checkboxes, and the existing Phase 5 backlog entry.
**Temporary harness:** `/tmp/opencode/nana-phase5c-browser.mjs` with results/logs/screenshots beside it, not a production fixture route.

- [ ] **5.1 Create owned resources only after checking availability.** Check `free -h`, `docker ps`, listening port 2333, and repository status. Use free name `nana-phase5c-redis` with loopback port 6398; never stop an occupied service to claim the name/port. Start with `REDIS_URL=redis://127.0.0.1:6398` and matching `APP_ORIGIN=http://localhost:2333`. Use independent cookies, no more than the current room's 2–6 contexts; dispose all before the next count. Use fewer rooms/stages per run when memory warrants and save partial evidence immediately.

- [ ] **5.2 Exercise real timer flows.** In a two-human room, host selects each allowed duration, guest cannot edit, everyone sees the confirmed value, readiness resets only on changes, stale consent is rejected, and the full consent gate still controls initial/rematch deals. Observe one real 30-second timeout (not only shortened fixtures), an accepted reveal refresh, expiry with zero reveals and partial reveals, no collection/win loss, a legal completed set settling before timeout, and Off staying untimed. Test exact-deadline races deterministically at the server layer; do not claim millisecond precision from manual clicks.

- [ ] **5.3 Cover recovery/concurrency/client boundaries.** Hold a reveal across expiry, verify 409 plus committed next turn, and hold old responses across another choice/rematch. Reactions/chat must not restart deadlines; a due reaction alone must not advance the turn. Check actual network-offline zero state/board retention, reconnect to the remaining lifetime or one reconciled expiry, controller replacement without time extension, bot pacing/privacy, no human observers causing no background progress, and returning after multiple missed intervals causing no catch-up loop. Observe once-only announcements and stable hand/winner nodes.

- [ ] **5.4 Layout and keyboard matrix.** Wait for the complete 2–6-player roster before measuring. Cover lobby/table/results at 390/768/1024/1440px and 195px effective reflow, long names, reaction/recovery labels, timer/settings controls, compact hand endpoints, and winning art. Check no page/hand overflow, 44px targets, reduced motion, injected text spacing, native select keyboard/Save/focus restoration, and readable timeout/error states. Save and inspect screenshots, not just geometry assertions. Actual browser-chrome 200% zoom/screen-reader/contrast auditing remain unverified unless performed.

- [ ] **5.5 Stop preview/browser, then run final gates sequentially.** Do not build while the dev preview is running. Run:

  ```sh
  NODE_OPTIONS=--max-old-space-size=1536 npm run test:run -- --maxWorkers=1
  TEST_REDIS_URL=redis://127.0.0.1:6398 NODE_OPTIONS=--max-old-space-size=1536 npm run test:run -- --maxWorkers=1
  NODE_OPTIONS=--max-old-space-size=1536 npm run lint
  NODE_OPTIONS=--max-old-space-size=1536 npm run typecheck
  NODE_OPTIONS=--max-old-space-size=1536 npm run build
  git diff --check
  ```

  Expected: no test failures (document absent-Redis skips), no lint/type errors, successful production build, and clean diff checks. Capture actual counts/runtime/warnings; do not copy Phase 5B totals. If testing fresh standalone runtime, link/copy its required public/static assets into generated `.next/standalone`, cap runtime heap, and use disposable Redis. It is not a Docker deployment check.

- [ ] **5.6 Review, document, clean up, and commit.** Review implementation against every approved spec section; resolve important issues before declaring completion. Record exact commands, counts, browser artifacts, inspected images, race/TTL evidence, runtime, resource strategy, and honest unverified limits. Stop only owned preview/standalone/Chromium/disposable Redis and confirm production containers stayed unchanged. Update backlog to mark timer-only 5C complete, leave 5D PWA/deferred Phase 3 pending, and explicitly exclude the removed non-timer options rather than claiming them implemented. Commit task-owned files: `docs: record Phase 5C reveal timer verification`. Do not push or merge.

## Self-review / spec coverage

- Scope, defaults, closed state, privacy, and pure lifecycle: Task 1.
- Exact expiry, settlement precedence, retry time, controller changes, one-step idle behavior, and TTL: Task 2.
- Host authority, consent revision, strict transport, committed rejected-intent semantics, real deterministic races: Task 3.
- Compact approved UI, shared monotonic clock, initial/reconnect suppression, independent reactions, accessibility/art stability: Task 4.
- Real timing, recovery/concurrency, complete responsive matrix, sequential resource limits, final gates/evidence/cleanup/backlog: Task 5.
- The current choice's `startedByTimeout` is bounded metadata for that choice, not a separate retained event/history. No deferred feature is required for this plan.
