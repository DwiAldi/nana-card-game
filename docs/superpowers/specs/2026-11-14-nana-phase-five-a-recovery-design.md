# NANA Phase 5A: Reconnect and Seat Recovery

## Approved scope

Phase 5A makes the existing multiplayer room resilient to disconnected players. The owner approved a 60-second reconnect grace period, host-controlled wait/bot substitution after grace, return of human control at a safe turn boundary, host transfer after grace, and removal only between rounds. Bots use human-visible information, automatically ready for rematches, and do not continue playing when everyone disconnects.

Phase 5 remains split into separate slices. Reactions, general room options, and PWA/install support follow later. Phase 3 finishing work remains deferred. Do not rebuild/restart the running Docker stack, push, merge, or alter unrelated untracked files without permission.

## Presence and reconnect

- Extend authenticated presence heartbeats to lobby, active game, and results. Preserve the existing five-second write throttle and fifteen-second disconnected threshold. Polling is not a game move and must not reset challenge timestamps or extend the room's idle expiry merely to report presence.
- Use server time: the grace deadline is sixty seconds after the last authenticated heartbeat, not sixty additional seconds after the disconnected badge appears. A brief outage therefore remains within the same sixty-second window. Client countdowns are hints; server transactions enforce eligibility.
- A failed client connection freezes its actions but leaves the last confirmed table, current public cards, and chat visible. Reconnect uses the same authenticated session and restores the existing room/seat, not a new player. Missing/expired sessions or rooms have an explicit terminal message rather than an endless retry.
- A disconnected human seat remains human-controlled until the host explicitly substitutes a bot. Other humans may finish their legal turns; a disconnected active human cannot be skipped automatically. Existing overdue challenge settlement may complete, but it must not fabricate a move for the absent player.
- When no human is connected, do not generate bot reveals, start a new round, or schedule unattended play. The room retains its ordinary expiry; this feature does not promise indefinite persistence.

## Host transfer

- After the current host's grace expires, the next connected human-controlled seat becomes host: scan ascending seat numbers after the former host, wrapping to the lowest seat number. Excluded seats are ineligible. Bots never become host. A disconnected host remains the same player with the same hand, collection, score, and seat; only room-control authority moves.
- Host transfer is automatic, server-authoritative, and exact-once under racing polls. If there is no eligible human, wait. Returning players do not automatically reclaim host authority. If the old host reconnects before transfer commits, refreshing presence prevents the transfer; after it commits the new host remains host.
- Changing host must not change the current turn or clear cards/readiness. The existing host-opens convention applies only at a fresh initial deal/rematch.
- No background infrastructure is required: authenticated requests reconcile time-based transitions. No connected client means there is no need to elect a host or advance bots until someone returns.

## Wait or substitute a bot

- Connected hosts see each disconnected seat, its remaining grace, and its recovery actions. Before expiry only waiting is available. After expiry, the host can continue waiting or explicitly choose bot substitution. Waiting is the default; there is no automatic takeover.
- Substitution changes the controller of the existing seat, not its identity. Preserve player name, seat, cards, collection, wins, turn position, and original session ownership. Label the seat as bot-controlled rather than renaming or adding a new player.
- The server rechecks host authority, target membership, stage/round, current controller revision, disconnected presence, and expired grace inside the room transaction. A reconnect committed first cancels substitution eligibility. A stale request cannot substitute a later round or an already-returned player.
- Bot substitution is available in an active round or at results, not as a way to fill open lobby seats. Lobby guests can reconnect or be removed after grace; adding new bot players is outside this slice.

## Bot play and privacy

- Use a separate pure multiplayer bot decision function whose input is the same viewer-scoped projection a human in that seat could receive. Do not pass the authoritative room/deck, other players' hidden values, or value-derived opaque IDs into its decision logic.
- Decisions use only the current snapshot: own known cards, currently revealed cards, public collections, legal targets, and min/max choices. No retained reveal sequence, historical card-memory log, Event Rail, recent-play feed, or replay metadata. Existing local bot mode is not automatically suitable for this privacy contract and is not changed for parity.
- A bot may choose a legal current reveal, never invent a card value or bypass normal turn/settlement rules. The same authoritative transition handles its action. Keep ordinary reveal/settlement pacing; process at most one due bot reveal per reconciliation request rather than dealing out an entire turn in one poll.
- Bot due times and controller revisions are current-state coordination metadata, not move history. Repeated polls cannot execute the same due move twice. On transaction retry, re-evaluate against the latest legal snapshot and reject changed turn/round/controller or selected-card preconditions.
- Bot play requires at least one connected human in the room. A bot-controlled seat does not count as connected merely because its original owner has a valid session.

## Returning from bot control

- A returning owner authenticates into their original seat and requests control back; this is never a request to take another player's seat. Show a clear pending-return status while the bot finishes any challenge already in progress.
- Handback occurs at the earliest boundary with no revealed, uncollected challenge cards and no settlement in progress, or immediately at results. Public collected sets and the owner's privately visible hand values do not block handback. It need not wait for another complete round. Keep all cards, collections, scores, and identity unchanged.
- Controller revisions distinguish human/bot authority. A move planned before substitution/handback cannot execute afterward, including an already-delayed human request or bot decision. Atomic serialization determines whether an action happened before the boundary; client request timing is not an authority source.
- Once handback commits, the bot stops acting for that seat. If the returning owner disconnects again, a new grace window and explicit host substitution are required; no silent flip back to bot.

## Rematches and seat removal

- Human-controlled seats retain Phase 4's explicit ready/unready requirement, including the host. Disconnected human-controlled seats block starting. Bot-controlled seats are automatically ready; they do not require an absent human's vote. A pending human handback resolves before the host's Start gates are evaluated and resets that seat's ready state to false.
- Only the current connected human host starts. A new round preserves remaining seat identities, chat, and wins, uses the supported 2–6-player deal, and generates fresh cards exactly once. At least one participating connected human is required; bots never auto-start a rematch.
- Removal is restricted to disconnected seats after grace and only in lobby/results. It is never legal during an active round. The server rejects a stale result-screen removal if a rematch has already started.
- At results, removal marks the seat as excluded from the next deal rather than deleting its completed-round record immediately. Keep the current winner, winning artwork, and scoreboard valid until the next deal; label the outgoing row clearly and exclude it from rematch consent/counts. At the fresh deal, remove that seat and its old round cards atomically. Remaining players retain their original seat numbers and room-local wins. The removal is not a cross-room score archive.
- In the lobby, an eligible disconnected seat can be removed immediately because it has no completed-round result to preserve. Removing the current host requires host transfer first. Never remove a connected player through this recovery action.
- If fewer than two participating seats remain, block Start with a specific message; do not deal an unsupported one-player game or silently add a replacement. Joining mid-game/results and redesigning the room invite/join lifecycle are outside this slice.
- A removed/excluded owner sees an explicit removal state rather than silently rejoining. Their old session must not regain control merely by polling. Re-entry requires the existing permitted join flow; it cannot claim another occupied seat.

## State and API boundaries

- Keep recovery state in the existing room document with legacy-compatible defaults: controller kind/revision, pending handback, removal eligibility/status, and the bounded current bot due time. Existing `lastSeenAt`, round identity, and current result remain authoritative. Do not duplicate countdown timers per browser or store reveal history.
- Legacy active rooms lack trustworthy active-game heartbeats. Initialize their recovery observation window on first authenticated upgraded access so old lobby-era timestamps cannot trigger immediate host loss/substitution. Do not refresh absent seats forever; this initialization occurs once per legacy room.
- Extend the strict storage and public-state whitelists explicitly. Expose only recovery facts needed by the interface; never session ownership material, bot-internal inputs, hidden opponent values, or arbitrary stored properties.
- Recovery mutations are strict authenticated intents carrying the displayed round/controller preconditions and, where needed, a target seat's player ID. The acting identity always comes from the session. Clients cannot assign scores, host flags, identities, deadlines, new controller revisions, or bot decisions directly; an expected revision is only a stale-request precondition.
- Keep presence/controller/roster reconciliation separate from pure bot decisions and normal game rules. The repository commits reconciliation/actions through its existing WATCH/retry transaction. Action guards re-read authority from the current state; API-layer permission checks alone are insufficient.
- Preserve monotonic round/stage acceptance and add recovery ordering sufficient to prevent delayed poll/action responses from restoring stale host/controller/removal state within the same round.

## Interface

- Use the current felt/table, lobby, and winner-led results styling. Add a compact disconnected/bot/returning label and recovery countdown near the existing player identity; no second roster, new full-screen dashboard, or reveal log.
- Put host recovery controls in an accessible room-management disclosure/panel so cards stay the primary table content. Show disabled reasons before grace or while a request is pending. Confirm irreversible removal; substitution is explicitly labeled and reversible through owner handback.
- Announce connection loss/recovery, bot takeover, handback, and host transfer politely once per semantic change, not once per poll/countdown tick. Preserve focus and visible card geometry, including the approved compact hand layout. Explain terminal session/room/removal states with an appropriate route back home.

## Acceptance and verification

1. Reconnect during grace restores the same seat/cards/wins; connected viewers see accurate status in all stages.
2. Grace eligibility and legacy initialization use server time and do not alter game timestamps or refresh idle TTL on heartbeat-only writes.
3. Only the current connected host can substitute/remove eligible seats. Reconnect-versus-substitute and migration-versus-old-host-action races cannot both win.
4. Host election is deterministic and exact-once, bots never host, and returning former hosts do not steal authority.
5. Bot decisions receive only a viewer-scoped snapshot, obey normal reveal permissions and pacing, and stop without connected humans. Tests deliberately vary hidden opponent values while holding the bot projection/random seed fixed: the decision must not change.
6. Human handback completes at a safe boundary; old human/bot requests cannot act under the new controller revision. Test pending partial challenges and settlement.
7. Bots auto-ready, humans explicitly ready, pending returns reset readiness, and racing starts/withdrawals/returns/removals produce one valid fresh deal at most.
8. Active-round removal is rejected. Result-stage exclusion preserves the current result and winner artwork, excludes the outgoing seat from the next deal, and never awards another win.
9. Missing session, expired room, disconnected host with no successor, all-disconnected room, one participating seat, empty hand, and single-card hand fail safely without leaked values or endless requests.
10. Test pure transitions and closed schema/projection; exercise real disposable Redis concurrency/TTL and real isolated-browser reconnect, host transfer, bot control, handback, and removal. Inspect 2–6-player layouts, 390/768/1024/1440px, keyboard/focus, reduced motion, and text spacing. Report actual zoom/screen-reader checks only if performed.
11. Run full tests, Redis-enabled tests, lint, typecheck, and production build. Record evidence and stop temporary resources. Keep running Docker data, unrelated files, push, and merge outside this work.
