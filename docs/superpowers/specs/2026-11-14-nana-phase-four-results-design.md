# NANA Phase 4: Results and Rematches

## Approved design

Use the approved winner-led prototype and its three-set variant: existing felt background, a prominent winner name and winning-condition explanation, real NANA face art for the winning public collection, and a quiet single scoreboard. Three sets show three distinct triplets (nine cards), a set of 7s shows its triplet, and a sum-7 win shows its two triplets. All conditions award one round win, never points per card or set. Player rows combine room-win totals and rematch readiness; do not repeat the roster in a second panel. On mobile, use one column, legible rows, and full-width action buttons.

## Authoritative state

- Store room-local wins per seated player, the current round number, and one current-round result marker (winner, reason, round number). Award exactly once in the same atomic settlement as game over. Repeated polls, reloads, retries, or concurrent settlements must not increment again.
- Old rooms default to round 1 and zero prior wins. A valid pre-upgrade game-over room finalizes its current winner once on authenticated access; do not invent earlier scores. Missing/invalid winner information produces a safe unavailable-result state, not a fabricated winner or unlocked rematch.
- The current result is not reveal history. Never retain earlier results, reveal sequences, hidden-hand snapshots, or an Event Rail. A rematch clears the result marker and all old round cards. Public collections remain visible at results; uncollected hidden values stay private in every API projection.

## Rematch behavior

- Every seated player, including the host, explicitly readies/unreadies for the current result. Only the authenticated host may start after all players are ready and connected. No automatic deal, forced majority, or removal of an unready/disconnected player.
- Votes and start requests carry the round number so late requests cannot ready a later result or restart a newer game. Validate membership, phase, round, host rights, presence, and readiness inside the existing Redis transaction. Readiness persists on reload and cannot be edited for another player.
- The next round stays in the same room with the same sessions, names, seats, host, chat, and accumulated wins. Generate a fresh opaque shuffled deck, clear collections/winner/playing/readiness flags and the current result, increment the round counter once, and let the host open as in the existing initial deal.
- Reuse the room's five-second heartbeat/fifteen-second presence window on result screens. Surface disconnected seats and freeze local actions during connection loss or a pending request. Reconnect reconciles current votes/scores without awarding or dealing again.

## Boundaries

No room-setup changes, roster management/leave protocol, host migration, grace-period bots, persistent cross-room leaderboard, local bot-table parity, or public deployment in this phase. Existing gameplay rules and one-second polling remain. Phase 3 animation/200% zoom follow-ups remain separate; no modal is needed for results.

## Verification

Test all winning conditions, winning art counts, one-win accounting, host/guest voting, stale/invalid actions, hidden-value safety, schema compatibility, and reconnect. Use real disposable Redis for racing settlement/vote/start and exact-once wins/deals. Test the UI with keyboard focus, disabled and connection/error states, long names, 2–6 players, responsive widths, and reduced motion. Run full tests, lint, typecheck, and production build; record only checks actually performed. Do not rebuild Docker, push, merge, or touch unrelated untracked files.
