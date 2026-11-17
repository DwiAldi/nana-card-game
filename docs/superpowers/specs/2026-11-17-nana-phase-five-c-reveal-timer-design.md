# NANA Phase 5C: Time per Reveal

## Approved scope

The owner narrowed Phase 5C from general room options to **one configurable time-per-reveal setting**. Keep it simple: no new bot seats, join locking, sound defaults, or other settings. The approved in-flow room-options direction becomes a small timer section rather than a multi-option panel.

Approved behavior:

- Choices: **Off / 30 / 60 / 90 seconds**, default **Off**.
- The connected human host edits in the lobby or results; everyone can view the setting. No mid-round edits.
- A changed setting clears participating human readiness so players confirm the new setup before dealing. Existing bot auto-readiness rules remain.
- The budget covers **each reveal**, not the whole turn. Each accepted reveal that leaves another card choice available starts a fresh countdown.
- Expiry ends the current turn, turns unmatched revealed cards face down, and passes play to the next seat. Collected sets remain safe. Never choose/reveal a hidden card automatically because time expired.
- A reveal already accepted into normal settlement finishes settling first. The timer cannot cancel a confirmed set or winner.
- The server enforces deadlines, including late clicks. The client displays the countdown; no new worker, scheduler service, or timeout action trusted from a client.

## Presentation and interaction

In the lobby and results, add a compact **Time per reveal** section near the existing setup/start/readiness controls. Use the established felt/green/ivory/gold tokens and native accessible controls. The host sees a labeled select, a Save button, pending feedback, and an adjacent error. Other members see the confirmed value and that only the host can change it. Do not duplicate the player roster or hide the Start/Ready controls behind a settings modal.

Explain the rule beside the select: “A fresh countdown for each card choice. Time out ends your turn; collected sets stay safe.” Explain that changing it clears human readiness. Keep Save disabled for an unchanged value and during an update or connection error. An unsuccessful update retains the confirmed setup and readiness; a server-confirmed update resets them. Never optimistically claim that a rule change saved.

During play, the setting is read-only. Show a compact countdown beside the active player's identity/turn status, not over cards, LOW/HIGH controls, reactions, or recovery badges. Every viewer sees the same authoritative deadline. When Off, omit the countdown. When settling, display the existing settling state rather than a running timer. A countdown reaching zero does not locally conceal cards, advance a seat, or declare a winner: wait for a confirmed server snapshot, showing a quiet “Time up · updating…” state if needed. Offline clients retain the last confirmed board and existing connection warning.

Use native keyboard interaction, visible focus, at least 44px controls, long-name wrapping, narrow reflow, and existing reduced-motion behavior. Announce a confirmed setting change and confirmed timeout once, not every countdown tick. Do not add sound, bouncing animation, a timer-history feed, or persisted timeout messages in chat. A reload does not announce old timeout activity.

## Authoritative state and compatibility

Use a small closed contract, not an open-ended settings object:

- `revealTimerSeconds`: exactly `0 | 30 | 60 | 90`, where zero means Off.
- `timerRevision`: a nonnegative checked integer for the confirmed configuration incarnation.
- An optional current reveal-choice record containing an opaque `id`, active `playerId`, and checked server `expiresAt`. It exists only while a timed round is actively accepting a reveal. Bind its validity to the current round and active controller incarnation; do not store previous choices or deadlines.

The bounded record is `RevealChoice { id, playerId, roundNumber, controlRevision, expiresAt, startedByTimeout }`. IDs are opaque 24-character lowercase hexadecimal tokens. `startedByTimeout` describes the sole current interval, not past activity: a timeout starts it as true; a subsequent accepted continuing reveal, deal, or settlement starts a new interval as false. Controller-only replacement rotates the ID/controller token while preserving both deadline and flag. This is a refinement of current-choice metadata, not a timeout history or an expansion of user scope.

Legacy rooms missing timer configuration behave as Off with configuration revision zero. Do not start a timer in an existing untimed round, reset old-room readiness on observation, or add a migration write on every poll. New room creation explicitly defaults to Off. Validate exact enums, record shape, timestamp overflow, IDs, and cross-field consistency in stored-state validation and public projection. Projection exposes only the approved configuration/current-choice fields, never sessions or hidden card values.

A genuine host configuration change increments `timerRevision` once and clears participating human `isReady`/`rematchReady` as appropriate. It preserves roster, cards, collections, results, room wins, chat, and reactions. A same-value update is a no-op and must not reset readiness or advance the configuration revision. Preserve the current host's special initial-lobby readiness semantics; results still require explicit consent from every participating human, including the host.

## Setting authority and consent races

Use a dedicated validated host configuration action carrying only room, selected duration, displayed round/controller preconditions, and the displayed configuration revision. Identity comes from the authenticated session. Reject guests, disconnected owners, bot-controlled/excluded hosts, stale former hosts, active-round edits, invalid values, and unknown fields.

Readiness and initial/rematch Start requests must be bound to the displayed configuration revision. Resetting readiness alone is insufficient: a Ready or Start request sent before a change must not consent to a different timer after a WATCH retry. Changing the value back still represents a new revision and requires fresh consent. Update network clients explicitly; do not silently substitute current configuration tokens for missing or stale displayed tokens.

Pin the intended configuration incarnation across transaction retries. A configuration update racing a deal either commits first and invalidates prior consent, or the deal commits first and the edit fails as a mid-round change. It cannot partially change a running round. Use the existing monotonic room revisions and confirmed snapshot acceptance so delayed update/ready responses cannot roll back the timer, readiness, or new round.

## Deadline lifecycle

1. **Fresh deal:** if enabled, create a fresh choice ID and full duration for the starting seat at the authoritative deal time. Clear any previous round's choice record.
2. **Accepted continuing reveal:** replace the current choice with a new opaque ID and full duration. Invalid/rejected reveals do not refresh it.
3. **Reveal enters settlement:** remove the active choice record. Normal two-second settlement, collection, winner detection, and exact-once scoring complete unchanged. A still-open partial challenge remains timed; an accepted completed/mismatched challenge belongs to settlement instead.
4. **Settlement returns to play:** create a full-duration choice for the resulting active seat. Game over, lobby, and results have no running choice.
5. **Timeout:** only while actively accepting a reveal and `now >= expiresAt`, conceal the current partial challenge without collecting it, preserve existing collections/wins, select the ordinary next eligible seat, clear obsolete bot scheduling, and create one fresh choice for that seat at the actual transition time. Do not invoke the successful-set collection path for a timeout.
6. **Recovery:** existing 60-second reconnect grace, host transfer, bot substitution, safe handback, and exclusion rules remain. Disconnect/reconnect/heartbeat/host transfer does not extend a choice. A controller change invalidates the old choice ID but preserves a still-active deadline for the same current seat; it does not grant extra time. If reconciliation ends the challenge or changes the active seat, derive the new choice from that confirmed transition instead.
7. **Rematch/Off:** rematches retain the selected configuration but use fresh choice records. Off has no active choice and preserves existing untimed behavior.

Reactions, chat, readiness, polls, rejected requests, and cooldown/clock ticks are not accepted reveals and cannot reset a still-active deadline. No client-supplied timestamp or browser wall clock determines expiry.

## Request ordering, atomic expiry, and idle rooms

Integrate a small pure timer transition helper with the existing authenticated room reconciliation, not the reaction API. Polls and ordinary game/recovery requests reconcile due gameplay. The dedicated social reaction path remains isolated: sending a reaction must not settle a challenge, drive a bot, or advance an expired turn. An ordinary subsequent poll/reveal handles expiry.

Evaluate trusted decision time against the latest watched state on each transaction attempt. Do not use a request's old arrival time to accept a reveal that is expired when its authoritative attempt is evaluated. A timed reveal carries the displayed choice ID in addition to existing round/controller/configuration guards. This prevents a late reveal from landing in the next choice or a later turn of the same seat. The exact boundary is exclusive for revealing: before the deadline a valid reveal may commit; at or after it, timeout wins.

If timeout wins while processing a late reveal, commit the timeout transition, **do not apply the reveal**, and report the stale/expired choice. Throwing before the repository commits would roll back the timeout and allow repeated late requests to stall it; separate the committed reconciliation result from rejection of the requested intent. Do not silently reinterpret an old reveal after a retry. Pin concrete target identity for LOW/HIGH as in existing recovery reconciliation. No-op polls must not churn choice IDs or revisions.

Multiple poll/reveal transactions can produce only one transition from a given expired choice. A timed-out request must not also perform a bot reveal or a second timeout in the same reconciliation. A fresh next-seat deadline is anchored to the actual transition time, not a chain of missed historical deadlines. Settlement precedes timer enforcement whenever the latest committed state is already settling; old expiry metadata cannot cancel it. Normal bot pacing remains independent and uses only viewer-scoped information; a bot reveal is subject to the current timed choice as well.

No timer worker runs without authenticated room access. An unattended room does not cycle through imaginary missed turns. On return after an expired choice, reconcile that choice once and begin the next interval at the return-time transition. The timer is not a keep-alive: deadline bookkeeping and automatic timeout-only writes preserve positive, non-increasing room idle TTL. Accepted human gameplay/chat and a genuine user-saved configuration change retain ordinary activity semantics. Preserve the existing result/recovery/reaction TTL guarantees.

## Client clock and boundaries

Extend the existing route-level server-derived clock and transport timing metadata rather than introducing a timer per seat. Use monotonic elapsed time, checked arithmetic, and the established nondecreasing room-clock floor; never restart the displayed duration on snapshot receipt or reload. Include the current choice expiry in scheduling, stop unnecessary ticks, and clean up on unmount or terminal membership failure.

Keep timer settings pending/errors distinct from the reaction request lane. Existing gameplay guards, revision ordering, terminal-session handling, and recovery semantics remain. Timer configuration and deadline helpers should have focused interfaces, separate from JSX and Redis transport; avoid unrelated engine/UI refactors. Keep local single-player/bot mode unchanged.

## Verification and completion criteria

- Test Off/default/legacy behavior, exact enum/shape validation and public privacy, host/stage/membership authority, no-op updates, and unchanged cards/results/chat/reactions when configuring.
- Test consent tokens and forced configuration-versus-Ready/Start/rematch WATCH conflicts, including change-away-and-back. An edit or deal must win cleanly with no mixed configuration round.
- Test before/exactly-at/after deadline, empty/partial challenge timeout, next seat, confirmed-set/winner settlement precedence, accepted-reveal resets, rejected-request non-resets, timestamp overflow, and controller/round/choice incarnation clearing.
- Force watched-read races: competing polls expire once; reveal versus timeout commits one legal outcome; a retried LOW/HIGH cannot select a newly exposed endpoint; a late same-seat reveal cannot cross to another choice/turn. Verify a rejected late reveal still commits expiry and does not perform another bot/timeout transition.
- Verify reaction isolation, chat/heartbeat non-reset, recovery continuity, no unattended catch-up loop, positive non-increasing timeout/bookkeeping TTL, normal gameplay renewal, and stable hidden-hand/artwork/result scoring behavior.
- Test real client late snapshots, monotonic countdown/reload/offline expiry, server-only advancement, setting/readiness response ordering, keyboard/select/Save/error behavior, once-only announcements, shared-clock cleanup, and 2–6-player responsive countdown placement with recovery/reaction labels.
- Use only disposable Redis and temporary preview/standalone resources. Because earlier verification caused RAM pressure, run one heavy process at a time, tests with one worker, bounded Node heaps, and dispose each room's browser contexts before opening another. Check available memory before heavy work. Do not accumulate browser rooms across the matrix.
- Run focused regressions red before implementation, full tests with/without disposable Redis, lint, typecheck, production build, and `git diff --check`. Record exact evidence and limitations in `docs/deployment-verification.md`. Do not claim actual browser-chrome zoom, screen-reader, pinned-runtime, or container verification without performing it.
- Stop owned temporary resources, update the Phase 5 backlog accurately, and commit only task-owned files. Keep documents local; do not rebuild/restart production Docker, push, merge, or alter unrelated untracked files. Phase 5D PWA, deferred Phase 3 finishing, and any later non-timer room options remain outside this implementation.
