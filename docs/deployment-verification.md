# Deployment verification

## Phase 5C time per reveal — 2026-11-19

- Completed the owner-approved **timer-only** slice: Off / 30 / 60 / 90 seconds per reveal, default Off. No pre-game bot seats, join lock, sound defaults, or generic room settings were added. The connected human host edits in lobby/results; changed configuration clears human consent, including results-host consent. Displayed configuration revisions bind Ready/Start/rematch requests so old requests cannot consent to a new rule. Current opaque choice IDs bind timed reveals to their actual deadline/controller/round, including LOW/HIGH endpoints across retries.
- Deadlines are authoritative, refreshed only by accepted continuing reveals, and enforced at the exact exclusive boundary. Timeout conceals the partial challenge and advances one seat without collecting cards or changing wins; accepted settlement takes precedence. A late reveal commits due timeout progress before returning 409 instead of rolling it back. Reactions remain on their isolated API; chat is retained when its request also reconciles timeout. Automatic timeout/bookkeeping writes preserve idle TTL, but real recovery activity, accepted chat/reveals, and configuration changes retain ordinary renewal semantics. There is no timer worker, retained timeout feed, client-side turn advancement, or unattended catch-up loop.
- Tasks 1–4 passed separate independent spec and quality reviews. Reviews led to fixes for missing active choices, projection validation, chat loss during expiry, real Redis LOW/HIGH target-race coverage, and light timer text on ivory. Independent whole-feature review found mixed recovery-plus-timeout could suppress normal TTL renewal; `2aca886` corrected that policy, with meaningful red tests and real-Redis near-idle regressions. The reviewer rechecked and approved the fix. Final application revision verified below is `2aca886`; browser verification required no additional application changes.
- Fresh final checks passed: **958 tests, 117 skipped** without Redis (54 files passed, seven skipped), and **1071/1071 tests in 61 files** with disposable Redis. Commands were `npm run test:run -- --maxWorkers=1`, with `TEST_REDIS_URL` explicitly absent/present and `NODE_OPTIONS=--max-old-space-size=512`. Absent-Redis placeholder suites explain differing totals. Lint passed with zero warnings, `npm run typecheck` passed route generation and TypeScript, and `npm run build` passed Webpack compilation, TypeScript, static generation, and tracing. `git diff --check` passed. Existing nonfatal Vite tsconfig-paths, ignored parent lockfile/tracing-root, and Webpack large-string cache warnings remain. Runtime was **Node v22.16.0**, not pinned Node 26.13.1.
- Earlier attempts stopped for low memory and the verification subagent later hit its usage limit. Final verification ran inline under hard process-tree limits using `systemd-run --user --scope -p MemoryMax=… -p MemorySwapMax=0`: build 1536 MiB (768 MiB Node heap), tests/static checks 1024 MiB (512/768 MiB heaps), standalone runtime 512 MiB (384 MiB heap), and browser/harness 1024 MiB (256 MiB harness heap). Tests/static/build ran sequentially; only the bounded standalone runtime and one browser harness overlapped. The hard limits replaced the earlier unrestricted-build four-GiB availability guard; no unrelated applications were stopped and no additional swap was allowed in these scopes. Available RAM was approximately 2.6–3.1 GiB at sampled checkpoints despite full host swap.
- Fresh `.next/standalone/server.js`, with generated public/static asset links and disposable Redis, passed **112 recorded Chromium checks across four runs**: eight core, 92 matrix/keyboard, nine extended, and three error/crowded-layout checks. Core interactions used two independent browser-cookie contexts. The matrix used one browser context plus independent authenticated HTTP-cookie seats with heartbeats, rather than six resident browsers; contexts were disposed before the next room. All fixture edits were limited to harness-owned rooms in disposable Redis; no production fixture route was introduced.
- Observed an actual **29,934 ms** wait from the initial timed snapshot to the first automatic 30-second expiry, with no reveal and original hand artwork still mounted. Live flows passed all durations, host-only controls, stale-consent rejection, same-value no-op, accepted-reveal reset, chat/reaction non-reset, partial-challenge concealment at expiry, completed-set settlement, and Off rematches. A held request dispatched after expiry returned 409 while the next turn remained committed. Held reveal/configuration responses could not restore an old choice/results screen over newer state. Results configuration changes reset consent without remounting nine-card winning artwork.
- Additional runtime checks passed actual network-offline zero state with the confirmed board retained, reconnect to confirmed progress, reload preserving the original deadline without entrance announcements, once-only timeout announcements without tick/poll repetition, due-reaction isolation while polls were blocked, and a 90-second-overdue fixture producing one fresh interval rather than catch-up turns. Substitution and confirmed handback rotated authority without extending the deadline; a paced bot performed one legal timed reveal using a viewer-private projection. Failed offline Save preserved the old configuration/readiness, showed an adjacent error, and a real retry saved/reset consent correctly.
- Responsive measurements covered every count **2–6** in lobby/game/results at **390/768/1024/1440/195px** effective width, after complete roster/hand measurement. Settings/countdowns stayed within the viewport, native controls were at least 44px high, compact cards/endpoints remained bounded without hand/page horizontal overflow, and injected text spacing/reduced-motion emulation passed. Keyboard ArrowDown/Tab/Enter saved the native select and returned focus with a solid outline. A separate six-seat long-name/reaction/countdown case passed at 390/195px. Inspected mobile/desktop lobby, active timer, results, offline-save-error, and crowded narrow screenshots. The existing separate mobile opponent carousel remains intentional. No browser runtime exceptions were reported.
- Evidence (temporary, not durable across session cleanup): `/tmp/opencode/nana-phase5c-browser.mjs`, `nana-phase5c-{core,matrix,extended,edges}-results.json`, corresponding `*-run.txt`, `nana-phase5c-{lobby,table,results}-{390,1440}.png`, `nana-phase5c-{crowded-195,crowded-390,offline-save-error,core-off-rematch}.png`, and `nana-phase5c-{tests,redis-tests,lint,typecheck,build}.txt`. Tests used `nana-phase5c-inline-redis` with a 64 MiB container limit on loopback 6398 because an older exited `nana-phase5c-redis` name was already occupied; the occupied container was not removed or restarted.
- Limits: effective-width reflow is **not** actual browser-chrome 200% zoom. No screen-reader, measured contrast audit, pinned Node 26, or fresh Docker deployment verification is claimed. The standalone server, Chromium, and owned inline Redis were stopped afterward. Production container IDs `6f9b2a0f99df` / `c96dd16cc9da` and published ports remained unchanged; unrelated untracked files were untouched. Nothing was pushed or merged. Phase 5D PWA, deferred Phase 3 finishing/accessibility, and any future non-timer room options remain separate.

## Phase 5B captioned quick reactions — 2026-11-16

- Completed the approved reaction slice, not all of Phase 5. The six fixed emoji/caption choices work in lobby, gameplay, and results. Only authenticated, connected, seated, human-controlled, nonexcluded owners may send. Reactions are silent, separate from chat, bounded to one current slot per seat, and expire after three seconds with an atomic three-second server cooldown. Bots never send automatically. Displayed round/controller tokens prevent old authority crossing a new deal or controller incarnation.
- The dedicated social API does not run gameplay reconciliation. Sending/expiry preserves gameplay timestamp, cards, turns, readiness, wins, and idle TTL; authenticated cleanup removes expired metadata without a retained log. Closed-schema projection and checked timestamp arithmetic preserve hidden-hand/session privacy. Deterministic Redis barriers cover same-seat/different-seat conflicts, cleanup versus new sends, lifecycle races, and TTL preservation. The client uses independent social/game pending lanes, ordered snapshots, and a conservative monotonic server clock; delayed responses cannot restart a full bubble lifetime.
- Final layout verification found two narrow-container issues: start-aligned lobby text could escape its seat, and three minimum-44px choices could overlap. Bounded wrapping text and container-query column reduction fix them. Each original rule was restored independently through a temporary browser-only override: the name check failed with `name escapes seat`, and the picker check failed with `choice overlap`; current rules passed both. Added two CSS-structure regression tests, backed by actual browser geometry. Independent review approved these four layout/test files with no critical/important issues. The earlier whole-feature review approved implementation through `fcb96ab`; no new whole-feature independent review is claimed.
- Fresh sequential checks with `NODE_OPTIONS=--max-old-space-size=1536`: `npm run test:run -- --maxWorkers=1` passed **764 tests, 93 skipped**; `TEST_REDIS_URL=redis://127.0.0.1:6398 npm run test:run -- --maxWorkers=1` passed **853/853 tests in 53 files**. Absent-Redis placeholder suites explain the differing totals. Lint passed with zero warnings, typecheck passed, and the Webpack standalone production build passed compilation, TypeScript, static generation, and tracing. Existing nonfatal tracing-root/cache-serialization and Vitest tsconfig-paths warnings remain. Local runtime was Node 22.16.0, not deployment-pinned Node 26.13.1.
- The fresh `.next/standalone/server.js`, with generated static/public asset links and disposable Redis only, passed **106 recorded Chromium checks across three runs**: 99 core/layout, four additional lifecycle/reload/announcement, and three independent narrow/keyboard checks. Separate cookie contexts exercised all six choices, receive/expiry/server cooldown in every stage, coexisting seats, offline expiry with the confirmed table retained, both delayed social/game response orders, retained hand/winning-art nodes, and a rematch while an old social response was held. Delaying every initial poll by 3.5 seconds produced no expired bubble replay. Development Strict Mode can issue two initial requests, so delaying only the first was an invalid earlier harness check, not evidence of an application defect.
- Additional live checks proved reloads retain the original expiry and do not announce an initial reaction; polling/countdown/expiry do not repeat a fresh sender/caption announcement. Held reactions could not restore human authority/bubbles after bot substitution or excluded membership. Bot-controlled owners were denied sends, confirmed handback restored eligibility, and excluding the current winner retained the result/artwork while the removed owner reached terminal Back home. Controlled heartbeat/grace/result fixtures were edited only in harness-owned disposable rooms; no fixture route was introduced.
- Responsive geometry covered **every count 2–6**, all three stages, 390/768/1024/1440px and 195px effective-width reflow. The harness waited for the complete lobby roster before measuring. All six picker choices stayed separate, within the viewport, and at least 44px; long names stayed bounded, and compact hands retained bounded 44px cards without hand/page horizontal overflow. Reduced-motion emulation and injected text spacing passed. Keyboard Tab/Space/Enter/Escape, visible focus outline, send focus restoration, and outside-close focus preservation passed. Inspected mobile/desktop picker screenshots and the outgoing winner's nine-card result. No browser runtime exceptions were reported.
- Local evidence (temporary and not durable across session cleanup): `/tmp/opencode/nana-phase5b-browser.mjs`, `nana-phase5b-browser-results.json`, `nana-phase5b-browser-extra-results.json`, `nana-phase5b-browser-narrow-results.json`, corresponding `*-run.txt` logs, `nana-phase5b-{lobby,table,results}-{390,1440}.png`, `nana-phase5b-narrow-195.png`, `nana-phase5b-outgoing-winner.png`, and `nana-phase5b-{tests,redis-tests,lint,typecheck,build}.txt`.
- Resource/verification limits: earlier runs were interrupted after RAM pressure. Final tests used one worker, no concurrent build/preview, capped Node heaps, and browser contexts disposed after each room rather than accumulated across the matrix; available RAM remained approximately 6.4–6.7 GiB at sampled checkpoints. Actual browser-chrome 200% zoom, screen-reader use, measured contrast, pinned Node 26, and a new Docker/container deployment were **not** verified. Narrow reflow is not a zoom audit. Temporary standalone server, Chromium, and `nana-phase5b-redis` were stopped. Production Docker/data and unrelated untracked files were untouched; nothing was pushed or merged. Phase 5C general room options, Phase 5D PWA/install support, and deferred Phase 3 finishing remain separate.

## Phase 5A reconnect and seat recovery — 2026-11-15

- Implemented the approved recovery slice, not all of Phase 5. Authenticated owner heartbeats work in lobby, active game, and results, with the existing five-second write throttle/fifteen-second disconnected threshold. Grace ends sixty seconds after the last effective heartbeat. Legacy rooms receive a one-time observation baseline. Heartbeat/initialization/bot-scheduling-only writes preserve idle expiry; gameplay/chat retain ordinary activity renewal.
- After grace, a disconnected host transfers authority to the next connected human seat in cyclic ascending seat order. The new host may keep waiting or explicitly substitute a disconnected seat with a bot. Original identities, seats, cards, chat, collections, and wins remain. Returning owners request control and regain it at a safe challenge boundary or immediately at results; stale human/bot/controller requests cannot cross that boundary. Bot decision input is exclusively the bot seat's viewer-scoped projection, with no foreign hidden values or retained reveal memory. Bot reveals are bounded and paced; no human observer means no unattended progress or automatic rematch.
- Added compact connection/bot/returning/outgoing badges and one in-flow native Room recovery disclosure. Removal requires confirmation and is forbidden mid-round. At results an outgoing seat remains in the finished roster so the current winner/artwork/exact-once result stays valid; it is excluded from consent and deleted only at a supported fresh deal. Bots auto-ready; every participating human still explicitly readies. Returning a bot seat to a human resets that readiness. Fewer than two participating seats blocks Start.
- Network control mutations now require the displayed round/controller preconditions, with target tokens for recovery management. Old tabs using the earlier control protocol must refresh; the server does not substitute fresh authority for missing client preconditions. Same-room snapshot revisions and projection times prevent delayed polls from restoring stale host/controller/exclusion facts. Removed/excluded owners receive a terminal `ROOM_SEAT_UNAVAILABLE` response and Back home rather than silently rejoining. No reactions, general settings, PWA/install work, local-bot parity, reveal history, or recent-play feed was added.
- Tasks 1–7 received independent spec-compliance and code-quality reviews, including follow-up review of fixes for grace overflow, poll authorization before cleanup, chat-factory construction, confirmation focus, and deterministic race coverage. The browser-verification subagent hit its usage limit; browser execution and final cross-task review were completed inline. No independent final whole-feature review is claimed.
- The new 23-test real-Redis recovery suite forces watched-read conflicts with barriers rather than relying on request timing. It proves reconnect/substitution and old-host races, deterministic host election, one bot reveal under competing polls, concrete min/max target pinning, obsolete human authority after handback, partial-challenge handback, result exclusion/return versus rematch, fresh lobby membership tokens, viewer privacy, revision ordering, and positive/non-increasing TTL for coordination writes. Existing history cleanup tests now account for one revision increment without weakening TTL/privacy assertions.
- Fresh checks after all application changes: `npm run test:run` passed **617 tests, 75 skipped**; the full `TEST_REDIS_URL=redis://127.0.0.1:6398 npm run test:run` passed **688/688 tests in 47 files**. The absent-Redis run includes explicit skip placeholders, so totals differ. Lint passed with zero warnings, typecheck passed, and the Webpack standalone production build passed compilation/typechecking/static generation/tracing. Existing non-fatal tracing-root/cache-serialization warnings remain. Local runtime was Node 22.16.0, not the deployment-pinned Node 26.13.1; no new pinned-runtime/container-build check is claimed.
- Real isolated Chromium contexts passed the same **33 recorded checks** against both the dev preview and the fresh `.next/standalone/server.js`, with static/public assets linked into the generated standalone directory. Checks included actual network-offline recovery with the confirmed board retained and controls disabled, same-seat/card/win continuity, host transfer and rejected former-host action, explicit bot substitution, keyboard owner return during a partial challenge, safe handback driven by the sole returning owner, an unattended room remaining unchanged, bot rematch readiness versus human consent reset, outgoing-winner preservation, a valid two-player rematch retaining original seats 1 and 3, a one-participant Start blocker, and removed-owner terminal UI. No runtime exceptions/hydration failures were reported; the dev log contained no 5xx errors. Intentional 403s covered rejected authority and removed-seat access.
- The browser matrix covered **every player count 2–6** at 390/768/1024/1440px and 195px effective-width reflow, with no hand/page horizontal overflow and 44px cards/end controls. Emulated reduced motion and injected text spacing retained geometry. Keyboard Enter toggled the disclosure, Tab reached management controls with a solid outline, Enter requested handback, and Cancel restored Remove focus. A live-region observer confirmed countdown ticks did not repeat announcements. The separate mobile opponent-seat carousel remains intentional. Inspected mobile/desktop management, pending-return, and outgoing-winner screenshots for readability.
- Evidence: `/tmp/opencode/nana-phase5a-browser.mjs`, `nana-phase5a-browser-results.json`, `nana-phase5a-browser-run.txt`, `nana-phase5a-production-browser-run.txt`, `nana-phase5a-mobile-management.png`, `nana-phase5a-desktop-management.png`, `nana-phase5a-pending-return.png`, and `nana-phase5a-3-outgoing-winner.png`. Controlled grace/deadline/winning fixtures were edited only in rooms created in disposable Redis and then exercised through actual HTTP/UI transitions. No production fixture hooks were introduced.
- Limits: narrow reflow is not actual browser-chrome 200% zoom; no screen-reader or measured contrast audit was performed. Standalone local runtime verification is not a production Docker deployment. Temporary preview/standalone server, Chromium profiles, and `nana-phase5a-redis` were stopped afterward. The running Docker stack/data and unrelated untracked files were untouched; nothing was pushed or merged. Remaining Phase 5 work is reactions, general room options, and PWA support.

## Compact scrollbar-free hands — 2026-11-14

- Replaced scrolling inside every multiplayer hand with the approved compact overlap. A presentation-only geometry helper uses measured hand width, 44px cards, at least 22px exposed interior strips, and fully exposed physical/hidden endpoints. Narrow seats wrap into additional rows. A wrapping non-JavaScript/pre-measurement fallback remains; ResizeObserver disconnects on unmount. Existing keyed card artwork nodes stay mounted on resize. Public cards, results, hidden-value projection, and the separate mobile opponent-seat carousel are unchanged.
- Observed regressions fail before implementation for missing compact geometry and resize integration. Focused tests now pass for empty/single/5/10-card hands, protected interior hidden endpoints after earlier reveals, bounded row positions at 100/150/195/264/310/500px, preserved artwork nodes, observer cleanup, and existing action/pending/privacy behavior.
- Real isolated Chromium rooms for **every count from two through six players** passed at 390/768/1024/1440px and 195px effective-width reflow: every card stayed within its hand with no hand/page horizontal overflow, 44px art, exposed number strips, complete 44px end controls, and row wrapping where necessary. Emulated reduced motion and injected text spacing passed the same geometry checks. Keyboard Tab reached the second opponent endpoint with a solid outline; real pointer LOW and keyboard Enter HIGH reveals succeeded, and partially revealed hands still fit. Opponent concealed values remained absent from the real API projection. No runtime exceptions were reported.
- Inspected `/tmp/opencode/nana-compact-2-390.png` and `nana-compact-6-768.png`: the ten-card mobile hand is scannable in one row, repeated numbers remain distinct, and narrower side seats wrap without clipping end controls. Measurements are saved in `/tmp/opencode/nana-compact-results.json`; harness: `/tmp/opencode/nana-compact-hands.mjs`.
- Fresh checks: **404 passed, 51 skipped** without Redis; **452/452 passed in 39 files** with disposable Redis. Lint and typecheck passed; production Webpack build passed with existing non-fatal cache/tracing-root warnings. Local checks used Node 22.16.0, not the deployment-pinned Node 26.13.1. Browser checks used the dev preview; actual browser-chrome 200% zoom, screen-reader auditing, and a fresh standalone/container runtime check are not claimed.
- Temporary preview and disposable Redis stopped. Existing Docker stack and unrelated untracked files untouched; no push or merge.

## Phase 4 results and rematches — 2026-11-14

- Implemented the approved winner-led results screen with actual winning collected-card art (nine cards for three sets, three for 7s, six for sum-seven), a single room-win/readiness roster, and responsive controls. Each completed round awards one win exactly once. Every seated player including the host explicitly readies; only the host can deal when everyone is ready and connected. Rematches preserve room, sessions, roster/seats, chat, and wins while replacing round cards and clearing round state. No reveal history or recent-play feed was restored.
- Closed-schema result/score metadata, viewer-scoped projection, legacy current-winner finalization, round-scoped stale-request rejection, result heartbeats, and atomic rematch gates are covered by engine/API tests. Disposable Redis tests cover racing settlements/starts and a withdrawal committed during a paused start, proving the retry cannot deal without unanimous consent. Client regressions prevent older rounds/stages and polls spanning actions from replacing confirmed new state.
- Live concurrent polling exposed a Next-bundle class-identity mismatch: a genuine Redis `WatchError` inherited `name: "Error"` and failed `instanceof` against the other bundle's constructor. A failing cross-constructor regression now passes after recognizing the error's constructor name; an unrelated connection error still does not retry. The subsequent diagnostic-preview browser run had no new failed polls or diagnostic errors. Temporary diagnostic logging was removed.
- Fresh commands: **394 passed, 51 skipped** without Redis; **442/442 passed in 38 files** with `TEST_REDIS_URL=redis://127.0.0.1:6398` (the integration recovery suites replace skipped placeholders, so totals differ). Lint passed with zero warnings, typecheck passed, and the Webpack production build passed compilation, typechecking, static generation, and tracing. Existing non-fatal tracing-root/cache warnings remain. These local checks used the shell's Node 22.16.0, not the deployment-pinned Node 26.13.1; no new pinned-runtime/container verification is claimed.
- The same isolated Chromium harness passed against both the dev preview and `next start -p 2333` serving the fresh production build, using only disposable Redis. Two- and six-player checks covered winning results, ready/unready/reload, guest restrictions, disconnect blocking and recovery, host start, retained wins, fresh concealed cards, private opponent values, and absence of history. Controlled winning fixtures were seeded only in disposable Redis and settled through actual polling; there are no production fixture hooks. Keyboard Tab/Enter activated readiness with a visible outline, focus returned after the disabled pending request, and successful rematch focused the table. No runtime exceptions were reported.
- Responsive checks at 390/768/1024/1440px and 195px effective-width reflow showed no horizontal page overflow, all nine three-set faces loaded, card widths at least 46px, and buttons at least 50px high. Emulated reduced motion and injected text spacing preserved layout. Inspected all three result-art variants plus desktop/mobile six-player screenshots. Evidence: `/tmp/opencode/nana-phase4-browser-results.json`, `nana-phase4-production-browser-run.txt`, `nana-phase4-6-1440.png`, `nana-phase4-6-390.png`, `nana-phase4-sevens.png`, and `nana-phase4-sum-seven.png`.
- Limitations: 195px reflow is not actual browser-chrome 200% zoom; no screen-reader or measured contrast audit was performed. No independent review completion is claimed. Phase 3 finishing work remains deferred. `next start` is a built-app check, not verification of the standalone deployment image. The temporary preview and disposable Redis were stopped afterward; the existing Docker stack was not rebuilt/restarted. Nothing was pushed, merged, or publicly deployed.

## Initial triage — 2026-11-12

The original checkout was not ready for public deployment:

- Dependency audit: 31 affected packages (3 critical, 22 high, 6 moderate), including production Next.js and development Vitest dependency chains. Package advisories need applicability assessment; counts do not establish exploitability.
- All 52 bot tests passed, but TypeScript checking failed. The build configuration suppressed TypeScript and lint errors.
- Multiplayer trusted client-supplied player identity and returned hidden card values and value-bearing card IDs.
- Hosting could overwrite rooms; game updates were non-atomic and removed expiry; chat history had no bound.

## Verified upgrade inputs

The npm registry was queried for each direct dependency's stable version, runtime requirements, and peers. Key available releases at triage were Next 16.4.6, React 19.3.1, Chakra UI 3.38.0, Redis client 6.3.1, Zustand 5.1.0, TypeScript 7.0.2, ESLint 10.14.0, and Vitest 5.1.0. The final lockfile and post-install checks determine the installed versions.

Node's official release index identifies **26.13.1 (Lithium)** as an LTS security release dated 2026-11-10. Its Linux x64 archive was downloaded from nodejs.org and verified against the published SHA-256 checksum for local verification. The original shell runtime was Node 22.16.0; release checks must use the selected LTS runtime explicitly.

Sources:

- <https://nodejs.org/dist/index.json>
- <https://nodejs.org/dist/v26.13.1/SHASUMS256.txt>
- <https://nextjs.org/docs/app/guides/upgrading/version-16>
- <https://chakra-ui.com/docs/get-started/migration>

## Release status

The verified revision is ready for a controlled Docker/VPS deployment using
`docs/deployment.md`. No production deployment has been performed. This is a
readiness assessment based on the checks below, not a guarantee of absolute
security.

### English-only conversion

Commits `2f79a29` and `16594c2` removed the Chinese locale, language selector, Chinese README, and i18next runtime dependencies. Maintained source, specifications, and primary documentation were translated to English. Verification at that checkpoint:

- Unicode Han scan: no matches in maintained `src`, `specs`, `README.md`, or `docs`.
- Bot suite: 52 of 52 tests passed.
- Scope review and code-quality review: passed after correcting the homepage repository link and restoring a literal rules translation.

The TypeScript failures from initial triage remained and are assigned to the framework modernization stage.

### Framework tooling compatibility

The application uses Next.js 16.4.6 with `output: "standalone"` for the Docker runtime image. ESLint is pinned to 9.39.5 rather than the newer 10.x release because the plugins bundled by `eslint-config-next` 16.4.6 cap their peer ranges at ESLint 9. Version 9.39.5 is therefore the latest compatible stable release; the lockfile is installed without peer overrides, `--force`, or `--legacy-peer-deps`.

TypeScript runs in the documented side-by-side transition configuration. The active `tsc` executable is TypeScript 7.0.2, provided by the `@typescript/native` npm alias. `require("typescript")` resolves through `@typescript/typescript6` 6.0.2 (whose compatibility API reports version 6.0.3) so ESLint and other tools that still require the TypeScript compiler API remain compatible. This arrangement is temporary until the lint toolchain supports the TypeScript 7 API, and the active compiler version is verified during release checks.

### Framework and dependency modernization

Commits `6cc5174`, `80b00a5`, and `82da0b9` upgraded every retained direct dependency to current stable and restored strict checks:

- Next.js 16.4.6, React/React-DOM 19.3.1, Chakra UI 3.38.0, Redis client 6.3.1, Zustand 5.1.0, TypeScript 7.0.2 (active `tsc`), Vitest 5.1.0, ESLint 9.39.5 (documented peer-compatible exception above).
- Node pinned to 26.13.1 LTS via `.nvmrc` and `engines`.
- Suppressed TypeScript and lint checking removed; `npm run lint` runs with `--max-warnings=0` and `npm run typecheck` runs `next typegen && tsc --noEmit` — both pass with zero warnings/errors.
- `npm outdated --json` returns no entries except the documented ESLint 9→10 compatibility exception.
- `npm ci` and `npm ls --all` complete cleanly with no invalid peers, force flags, or peer overrides.
- Migration regressions found by review (Chakra 3 gradient syntax, stale room-ID state on client-side query navigation, reset-timer cleanup, missing hook lifecycle tests) were fixed in `82da0b9`, adding a `useJoinRoomId` hook and expanding tests with `@testing-library/react` + `happy-dom`.
- Tests: 60 of 60 passed; lint, typecheck, and production build all pass under Node 26.13.1.

Audit at this checkpoint: 1 high and 8 moderate findings, all transitive/tooling (`typescript-eslint` chain, `lodash`, `minimatch`, `@babel/runtime`). Resolving or formally documenting the high finding remains a final-release blocker.

### Server sessions and request validation

Commits `4ca467f` and `7456ad3` added the first security layer under `src/lib/server/`, built test-first:

- Explicit discriminated action union (`host`, `join`, `start`, `reveal-public`, `reveal-player`, `chat`) with strict unknown-property rejection; legacy `playerId`/`data`/`gameId` client envelopes are rejected.
- Bounded identifier formats: rooms `[a-z0-9]{4,32}`, cards `1-12`/`[a-z]`, player IDs 32-char hex; names capped at 40 characters, chat messages at 500; C0 control characters rejected.
- Request bodies are read through a byte-counting stream reader capped at 8192 bytes regardless of `Content-Length`; client-abort read errors map to 400, malformed input to 400, and internal failures to a generic 503 with no internals leaked. All JSON responses carry `Cache-Control: no-store`.
- Sessions: server-generated 32-byte random token (base64url) plus a separate server-generated player ID; the store keys on the SHA-256 token digest; tokens never appear in JSON responses or stored records. Cookie is `HttpOnly; SameSite=Strict; Path=/`, `Secure` in production, TTL bounded to 7 days, sliding refresh, and valid sessions are reused for joins/hosting.
- Origin enforcement: production mutations require an `Origin` matching `APP_ORIGIN` exactly; cross-site fetch metadata is rejected; forwarded headers are ignored; a missing `APP_ORIGIN` in production fails closed.

Verification at that checkpoint: lint (zero warnings), typecheck, 121 of 121 tests, and production build all pass. Spec-compliance and code-quality reviews passed; the quality review's minor items (shared error constructor, TTL cap, control-character rejection, stream-abort mapping, chunk and cookie-parser test coverage) were fixed in `7456ad3`.

Not yet wired: the existing API routes still use the insecure legacy flow; route integration happens in stage 7, and Redis persistence hardening in stage 6. No production deployment has occurred.

### Game engine, permissions, and viewer-scoped projection

Commits `bc06195`, `dcf7531`, and `1552892` added the server-authoritative game engine and the public-state serializer:

- `src/lib/server/game-engine.ts` — pure transitions taking the authenticated player ID and an explicit timestamp. Membership, host-only start, lobby-only joins, 2–6 player limit, current-player turn gating, and legal unrevealed-target validation are enforced before any state change; rejected actions leave the state byte-identical (verified by mutation testing of the immutability assertions).
- Opaque card identity: deck cards receive 24-hex-character identifiers from `randomBytes(12)`, shuffled with cryptographic randomness. Min/max selection sorts by numeric value, never by identifier. Card-identifier validation in `src/lib/server/validation.ts` was updated to the opaque format (`/^[0-9a-f]{24}$/`); legacy value-bearing identifiers are rejected.
- Settlement: a mismatch or three matching reveals enters the settling substage; after the two-second window settlement runs once, collecting matching cards, detecting all four victory conditions, concealing the remainder, and advancing the turn. Any authenticated member's poll may drive an overdue settlement so a disconnected current player cannot stall the room.
- `src/lib/server/public-state.ts` — deny-by-default whitelist serializer producing `PublicCard` values (`{id, isRevealed:false}` or `{id, isRevealed:true, number}`). The viewer's own hand carries its own card numbers; every other hand stays concealed. Collected cards remain visible through conceal passes, removed cards leave stable empty slots, and session, token, digest, and deck fields are dropped even when injected into a fixture.
- Deliberate hardening divergences from the legacy routes are documented in code: start is accepted only from the lobby (so a finished room is not replayable), re-revealing a revealed public card is a conflict rather than a silent no-op, a member re-joining a full room succeeds as a no-op, and any member may drive settlement. The approved specification contains no rematch requirement, so the stricter lobby-only gate stands.

Verification at that checkpoint: lint (zero warnings), typecheck, 186 of 186 tests, and production build all pass. Spec-compliance and code-quality reviews passed; the review's findings (tautological immutability assertions, legacy card-identifier validation, viewer-invisible own hand, imprecise `min`/`max` typing, clone ordering, and two missing edge tests) were fixed in `dcf7531`, and the settlement stage guard is now pinned by a test in `1552892`.

Stage 7 (route and client integration) remains; the API routes still serve the legacy protocol until stage 7 replaces them.

### Atomic Redis persistence (stage 6, part A)

Commit `21f0c4b` replaced `src/lib/redis.ts` and added the atomic game store:

- The Redis client connects lazily through a single shared connection promise cached for hot reload, attaches an error listener, applies a finite reconnect policy (five attempts with backoff), and enforces a five-second connect timeout and command timeout. No connection is attempted at import or build time; the production build succeeds with `REDIS_URL` unset or pointing at an unreachable host. A missing URL raises a configuration error naming only the variable, and connection failures raise a generic unavailability error with the cause logged redacted.
- `createGame` uses `SET` with a not-exists condition and a one-hour expiry, mints room identifiers server-side with cryptographic randomness in the accepted format, retries collisions a bounded number of times, and never overwrites an existing room.
- `updateGame` watches the room key on an isolated connection, reads the state, applies the transition to a clone, and writes atomically with the expiry preserved; conflicts retry up to five times before a 409 is returned, and the connection is released with its watch cleared in a `finally` block. A transition that changes nothing skips the write, so polling neither rewrites state nor extends idle expiry. Settlement runs through the same path.
- Chat is trimmed to the newest 100 messages on every persist.
- Integration tests run against a disposable Redis instance keyed by a per-run prefix: concurrent joins lose no player, racing reveals and polls collect exactly once and advance the turn exactly once, room creation never overwrites, the expiry stays positive and is preserved across mutations, polling does not extend it, and chat is capped. Without `TEST_REDIS_URL` the suite is skipped with an explicit message; with it, 201 tests pass. A separate leak probe over 50 transactions showed the connected-client count rising only from one shared client to two including the administrative client.

### Redis limits, sessions, and final hardening (stage 6, part B)

Commits `2e1da0c`, `d49b05e`, `7a4e20c`, `e13bd54`, `9438ac0`, and `754c2a4` completed and hardened the Redis layer:

- Fixed-window rate limits use an atomic Lua counter with script caching and a tested `NOSCRIPT` recovery path. Budgets are 120 polls/minute, 120 actions/minute, 20 joins/minute, 10 hosts/hour, and a separate global unauthenticated creation cap of 60/minute. Keys are bounded, validated, and identity-hashed; forwarded client IPs are ignored unless an explicit trusted-proxy hop count is configured. Results expose the remaining budget and retry delay for stage 7 to emit 429 plus `Retry-After`.
- `RedisSessionStore` persists only SHA-256 token digests, enforces bounded logical and Redis TTLs, rejects and deletes stale or malformed records, checks player identifiers and timestamp chronology, and refreshes a valid session only through the explicit reuse/write path. Parity tests compare it with the in-memory session store.
- Atomic updates now allow one initial attempt plus five conflict retries, await synchronous or asynchronous transitions, and reject malformed transition results before writing. Persisted and returned states pass a closed runtime schema: room identity, stages, timestamps, players, cards, messages, allowed keys, and JSON-safe acyclic data are validated. Empty card identifiers are accepted only as concealed stable slots in `publicCards`, never in hands, collections, or the deck.
- Reads validate syntactically valid stored JSON through the same schema and map corrupt room documents to the generic storage failure. Repository prefixes, TTLs, and retry counts are bounded and validated.
- The shared Redis connection can recover after terminal reconnect exhaustion. Isolated WATCH connections have independent finite reconnect state so they cannot mark a healthy shared client terminal. Tests stop/restart a disposable Redis, kill one exact client connection, and verify recovery without leaking sockets.
- TTL tests use bounded condition polling rather than fixed sleeps; no-op updates and reads are proven not to refresh expiry.

Final stage-6 verification: lint with zero warnings, typecheck, production build, 233 unit/non-Redis tests passing with 46 integration tests explicitly skipped when `TEST_REDIS_URL` is absent, and 276 of 276 tests passing against disposable Redis 8.10.3. Spec and code-quality reviews passed with no remaining findings. No API or client route was changed in this stage.

#### Stage 7 wiring constraints identified during review

- A retried transition re-runs against the fresh state. For a player reveal that resolves to the player's minimum or maximum card, a retry can therefore reveal the next card instead of failing. The approved specification requires only `roomId`, `targetPlayerId`, and the min/max choice in the payload, so no concrete card identifier is mandated; the precondition must nevertheless be enforced in the engine, which is the only layer that observes the state committed inside the transaction, so the route layer cannot evaluate it atomically.
- The new repository and the legacy writer use the same `game:<roomId>` key space. The legacy writer drops the expiry and is not atomic, so stage 7 must retire the legacy routes in the same change that switches clients over.
- Room identifiers are now minted by the server. The client must navigate with the identifier returned by the host response instead of the client-generated one.
- Redis configuration and unavailability errors are not API errors and map to the generic 503 through the central error mapper without exposing the connection string.

### Secured API and multiplayer client integration (stage 7)

Commits `782d0fc`, `b3d7dd2`, `ebf4fe0`, and `19824a7` completed the route/client migration and its runtime hardening:

- Both API routes now delegate to the shared secure orchestration layer. Browser requests use only the strict action payloads and the server-issued session cookie; client-supplied identity is rejected. Host navigation uses the server-generated room ID, polling restores the authenticated viewer, and sanitized server errors plus retry delays reach the UI.
- Unauthenticated host and join requests consume the global bootstrap budget before session creation. A session created for a failed host/join attempt is deleted, while valid returning sessions bypass the bootstrap budget and retain their per-session limits.
- Multiplayer rendering consumes the viewer-scoped discriminated card projection. A viewer's own cards are represented as visible values, opponents remain concealed and numberless, and shared local-mode components use a separate display-only card interface. Opaque card IDs are never used to derive faces.
- Retried min/max reveals capture the concrete card precondition inside the repository transition closure without mutating the action object. A changed target fails rather than revealing a different card on retry.
- Chakra UI 3.38 documents an Emotion hydration defect under Next.js Turbopack with the exact observed `data-emotion="css-global"` mismatch. Commit `19824a7` applies Chakra's prescribed workaround by using `next dev --webpack` and `next build --webpack`; no hydration suppression was added. Next's generated `AGENTS.md` is tracked as requested by Next 16.4.6.

Fresh stage-7 verification after the final change:

- `npm run lint`: passed with zero warnings.
- `npm run typecheck`: passed after route type generation.
- `npm run test:run`: 249 passed, with 46 Redis integration tests explicitly skipped because `TEST_REDIS_URL` was absent.
- `TEST_REDIS_URL=redis://127.0.0.1:16379 npm run test:run`: 292 of 292 passed against disposable Redis 8.10.3.
- `npm run build`: the standalone Webpack production build completed successfully. Webpack emitted cache-serialization performance warnings only; TypeScript, compilation, static generation, and build tracing completed.
- A real HTTP smoke test with two isolated cookie jars passed host, join, start, poll, reveal, chat, and reload continuity; wrong-turn mutation returned 403, missing session 401, legacy identity spoofing 400, and foreign origin 403. Each viewer saw only their own hand values, hidden IDs were opaque, and response JSON contained no session material.
- A headless Chromium smoke test used two isolated browser contexts and asserted host-only Start controls, independent sessions, client navigation, and visible/hidden card rendering. It also started local bot mode and rendered `/deal-multi-player`, `/deal-poker`, `/flip-card`, `/switch-container`, and `/sounds`. The harness failed on any `Runtime.exceptionThrown` hydration message and completed with zero hydration errors. Screenshot: `/tmp/opencode/nana-browser-smoke.png`.

No public deployment was performed. Docker/VPS delivery remains stage 8.

### Runtime image preflight

Both official images were pulled successfully and their binaries executed:

- `node:26.13.1-bookworm-slim`: `node --version` returned `v26.13.1`; image digest `sha256:5df79989ed685e09f0a98019db4cebfb22fb9df1a53c0161664a011f7ff6b0f1`.
- `redis:8.10.3-alpine`: `redis-server --version` returned `8.10.3`; image digest `sha256:7958cfbb9d152f87dadfbc89f1b0b15938f0b81ff8982feb327476f4911935c3`.

These are runtime preflight checks, not application-container verification.

### Docker/VPS delivery (stage 8)

Commit `9b3c211` added the production delivery artifacts and operational guide:

- The multi-stage `Dockerfile` installs with `npm ci`, builds the required standalone output on `node:26.13.1-bookworm-slim`, copies only the standalone server, static assets, and public files into the runtime stage, and runs as UID/GID 1001 rather than root.
- `compose.yaml` binds only the application to `127.0.0.1:3000`. Redis 8.10.3 has no published host port, requires a deployment-provided password, persists to a named volume, and must become healthy before the app starts. Both services have restart policies and `no-new-privileges` enabled.
- `/api/health` performs a Redis PING bounded to three seconds and returns only `{"status":"ok"}` or a generic 503 `{"status":"unavailable"}` with `Cache-Control: no-store`. Three unit tests cover success, failure redaction, and a never-settling Redis operation.
- Global response headers add nosniff, strict-origin referrer policy, frame denial, and disabled camera/geolocation/microphone permissions; `X-Powered-By` is disabled. CSP remains intentionally deferred until it can be validated against the rendered Chakra/Next application.
- `.env.example`, `.dockerignore`, `.gitignore`, README deployment links, and `docs/deployment.md` document exact-origin configuration, HTTPS proxying, secret generation, trusted-proxy boundaries, startup, readiness, updates, backups, rollback, volume recovery, and the artwork attribution/licensing caveat.

Fresh stage-8 verification:

- `docker compose config --quiet` passed with disposable environment values.
- An isolated `nana-stage8-smoke` Compose project built successfully with Node 26.13.1 and started both services healthy. The runtime build included the dynamic `/api/health` route and retained standalone output.
- The app container reported `uid=1001(nextjs) gid=1001(nodejs)`. Redis inspection returned `{"6379/tcp":null}`, confirming no host binding; the app alone reported `127.0.0.1:3000->3000/tcp`.
- `/api/health` returned 200 and exactly `{"status":"ok"}`. With Redis stopped it returned generic 503 in 1.395 seconds; after Redis restarted it recovered to 200.
- Response inspection found `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, and the restrictive permissions policy, with no `X-Powered-By` header.
- A two-client container smoke test passed host/join/start, viewer-scoped hidden state, wrong-turn 403, reveal/chat, missing-session 401, identity-spoof 400, and foreign-origin 403. Production cookie flags included `Secure`, `HttpOnly`, and `SameSite=Strict`. Restarting the app container preserved both Redis-backed sessions and game state.
- Fresh repository checks passed: lint and typecheck; 252 unit/non-Redis tests with 46 explicit integration skips; 295 of 295 tests against disposable Redis 8.10.3; and the Webpack standalone production build. The known high transitive audit finding remains a release blocker for stage 10.

No public deployment was performed.

### CI and dependency maintenance (stage 9)

Commit `ccfad7b` added GitHub Actions CI and weekly Dependabot maintenance:

- CI grants only `contents: read`, cancels superseded runs, installs through `npm ci` on Node 26.13.1, starts an authenticated disposable Redis 8.10.3 container, and runs lint, typecheck, all Redis-backed tests, the standalone production build, and a production-container build.
- Production and full-tree audits both use `--audit-level=high` and are not marked optional. The full-tree audit uses `always()` only so its report is still produced when the production audit fails; either high finding still fails the job.
- `actions/checkout` 7.0.1 and `actions/setup-node` 7.1.0 are pinned to immutable 40-character commit SHAs with version comments. The workflow contains no deployment credentials; its Redis password is an explicit disposable test-only value.
- Dependabot checks npm, GitHub Actions, and Docker weekly. Compatible minor/patch updates are grouped, while major upgrades remain separately visible.

Pre-commit validation: both files passed Prettier parsing and PyYAML loading; a script confirmed every `uses:` reference is a 40-character SHA and the least-privilege permission is present. The underlying lint, typecheck, tests, application build, and container build passed locally. Both audit commands were run and failed as intended on the unresolved lodash high advisory; production reported one high and one moderate, while the full tree reported one high and nine moderate. Resolving that blocker belongs to stage 10. No remote workflow run is claimed.

### Final release verification (stage 10)

Commit `a0fdcba` updated compatible transitive dependencies to
`lodash@4.18.1` and `@babel/runtime@7.29.14`, eliminating the production high
and moderate advisories without force flags or peer overrides. It also updated
the newly published direct releases `framer-motion@14.13.0` and
`prettier@3.10.1`.

Release checks were run from a clean builder image created by the production
Dockerfile:

- Runtime: Node `v26.13.1`, npm `11.20.0`, active `tsc` `7.0.2`.
- Fresh `npm ci`: 540 packages installed from the lockfile without peer
  overrides. `npm ls --depth=0` reported the complete direct tree with no
  missing or invalid dependency.
- `npm outdated --json`: only ESLint 9.39.5 remained behind ESLint 10.14.0;
  this is the documented peer-compatibility exception for
  `eslint-config-next` 16.4.6.
- `npm audit --omit=dev --audit-level=high`: zero vulnerabilities.
- `npm audit --audit-level=high`: exited successfully with seven moderate,
  development-only findings in
  `eslint-config-next → typescript-eslint → minimatch`. The current
  `typescript-eslint` 8.72.2 still requires minimatch 10.x, and a dry-run audit
  fix leaves the same findings. These packages are build/lint tooling and are
  absent from the standalone runtime image. Dependabot will track the upstream
  fix; no incompatible override or framework downgrade was applied.
- Lint completed with zero warnings; route type generation and TypeScript
  checking passed; the Webpack standalone production build passed.
- The complete Redis-enabled suite passed: 18 files and 295 tests, including
  concurrency, TTL, rate-limit, session, and stop/restart recovery coverage.
  The clean builder initially lacked the Docker CLI required by the recovery
  test; rerunning with only the host Docker CLI/socket mounted allowed that
  test's disposable Redis stop/restart cycle and all 295 tests passed.
- The rebuilt production Compose stack passed its two-client HTTP gameplay
  smoke after an app restart, retained Redis-backed sessions/state, ran as
  UID/GID 1001, exposed only loopback port 3000, and left Redis unpublished.
  Stopping Redis produced the generic health 503 in 1.398 seconds; restarting
  it restored 200.
- Headless Chromium verified the English home page, rules dialog, invitation
  clipboard URL, isolated host/guest sessions, host-only start control,
  visible/hidden card rendering, local bot game start, and all retained demo
  routes. The runtime exception monitor recorded zero hydration errors.
  Screenshot: `/tmp/opencode/nana-browser-smoke.png`.
- Unicode Han scanning found no matches in maintained source, specifications,
  docs, README, or CI configuration. Removed locale/runtime identifiers had no
  source, package, or CI references; the verification history intentionally
  mentions their removal. A filename/content scan of 184 tracked files found
  no runtime `.env`, private-key block, GitHub token, or AWS access-key pattern.
- `git diff --check` passed. No live deployment or remote GitHub Actions run is
  claimed.

Known operational limitations are the seven moderate development-tool
advisories above, the temporary ESLint 9 peer-compatible pin, and the required
Webpack build workaround for Chakra UI's documented Next.js Turbopack Emotion
hydration defect. The upstream artwork attribution and non-commercial caveat
remain in the README and deployment guide.

### Tabletop clarity foundation

The multiplayer table was rebuilt around a viewer-relative seat layout, a Turn
HUD, a three-slot Challenge Ribbon, and a contextual Action Dock. Verification
was performed on `feature/tabletop-clarity` against the production runtime
image, a disposable Redis instance, and real Chromium sessions.

#### Automated gate

All commands ran on the repository-pinned Node `v26.13.1` runtime:

- `npm run test:run`: 22 test files passed, 4 Redis integration files skipped;
  320 tests passed, 46 skipped of 366. The skips require `TEST_REDIS_URL` and
  are the existing Redis integration suite.
- `npm run typecheck`: route type generation and TypeScript passed.
- `npm run lint`: passed with zero warnings.
- `npm run build`: Webpack standalone production build passed; only the known
  cache-serialization performance warnings were emitted.

The production path uses the `runtime` target from the `Dockerfile`
(`node:26.13.1-bookworm-slim`, UID/GID 1001) rather than `next start`, which
warns that it is unsupported with `output: "standalone"`. The image ran on
container port 3000 with a disposable Redis 8.10.3 instance on a private
network; `/api/health` returned HTTP 200 and exactly `{"status":"ok"}`.

#### Two-player gameplay

Two isolated Chromium contexts hosted and joined the same room (`Aldi` and
`Maya`):

- Both clients exposed exactly one Turn HUD status region. Host showed
  `Your turn · Reveal 1 of 3`; guest showed `Aldi's turn · Reveal 1 of 3`; both
  rendered two seats.
- Revealing Maya's lowest card filled the first Challenge Ribbon slot on both
  clients (`1`), advanced both HUDs to `Reveal 2 of 3`, and cleared the host's
  selected target.
- Revealing Maya's highest card filled the second slot on both clients (`10`).
  Because the values differed, both clients entered `Checking the challenge…`.
- Settlement completed in 3.2 seconds (the two-second server window plus poll
  cadence), advanced the turn to Maya (`Maya's turn` on host, `Your turn` on
  guest), cleared all three ribbon slots, and cleared any remaining target.
  Both seats still reported `0 sets · 10 cards`.
- Chat delivered from host to guest; the invite action copied
  `http://localhost:3001?join=<room>`; the rules dialog opened and closed with
  Escape; the Sound control persisted `false → true`; Fullscreen entered with
  `document.fullscreenElement === BODY`.
- A controlled winning state (two completed sets plus three sevens, injected
  only into the disposable Redis record) produced `Game over` on both clients,
  the game-over toast, one attempted audio start, an animating confetti canvas,
  and a cleared Action Dock. No production code was changed for this scenario.
- With `prefers-reduced-motion: reduce` applied before a fresh load of the
  finished room, the confetti canvas stayed transparent and static across two
  hashes 600 ms apart, the ribbon transform resolved to `none`, and
  `matchMedia` reported reduced motion.

#### Responsive, keyboard, and zoom matrix

The matrix covered 2, 4, and 6 players at `390 × 844`, `768 × 1024`,
`1024 × 768`, and `1440 × 900` (12 viewport rows):

- Every player seat was present and non-zero-sized; names and collection counts
  remained visible.
- No row had horizontal page overflow (`scrollWidth <= clientWidth`); the
  opponent row scrolls internally on compact widths.
- Turn HUD, Challenge Ribbon, Action Dock, public area, chat, and viewer seat
  reported no pairwise overlap.
- The Action Dock remained visible in every row, and the HUD text stayed
  identical across a 1.3-second poll.
- The viewport contract is `width=device-width, initial-scale=1`; browser zoom
  is not disabled.
- Computed fonts were Bricolage Grotesque for headings and DM Sans for body
  text, confirming both self-hosted fonts loaded.
- At 200% browser zoom on `390 × 844`, the Action Dock was fully inside the
  visual viewport for 2, 4, and 6 players, with no page-level horizontal scroll.
- Reduced motion reported `matches: true`, ribbon transform `none`, and
  opponent scroll behavior `auto` for all three player counts.

At `390 × 844`, keyboard-only play reached the opponent seat and both Action
Dock buttons with a visible 3px focus outline. `elementFromPoint` at each
control's centre returned that control, so chat and the sticky dock did not
cover focus. Enter selected Maya, opened the dock, and revealed her lowest card:
slot `5`, HUD `Your turn · Reveal 2 of 3`, target cleared, and no horizontal
page scroll.

Screenshots were captured at
`/tmp/opencode/nana-matrix-{2,4,6}p-{390,1440}.png`,
`/tmp/opencode/nana-final-{first-reveal,second-reveal,settling,game-over}.png`,
and `/tmp/opencode/nana-final-keyboard.png`.

#### Verification defects fixed

- A confirmed reveal did not advance `state.timestamp` until the turn settled,
  so the table ignored the first one or two revealed cards. Presentation
  reconciliation now also keys off the revealed-card identity signature, with a
  regression test for an unchanged timestamp.
- The fixed chat panel overlapped the viewer dock at 390px and the south seat at
  768px. Chat now participates in normal flow below `lg` and floats only on
  desktop.
- The fixed utility navigation covered the Turn HUD at 390px. It now starts
  below the HUD on compact widths and keeps its desktop corner position.

#### Deferred

- Reconnect still reconstructs challenge order from the stable player-seat and
  public-area projection; the Event Rail phase will make reveal order
  reconnect-safe.
- The result room, scoreboard, rematch voting, social rail, and tutorial mode
  remain later plans. This phase intentionally ends with the existing
  `Game over` toast.
- Fullscreen succeeded in headless Chromium through a trusted click. A real
  mobile browser may still gate fullscreen on its own gesture policy.
- The controlled game-over state is verification scaffolding, not a product
  surface.

### Post-Phase 1 tabletop usability adjustment — 2026-11-13

Playtest feedback identified three problems: captured sets appeared hidden in
the new player seats, the hand looked flat, and selecting a seat before using a
remote Action Dock made revealing a card feel disconnected from the cards.

- The server already projected collected cards face-up to every player. The
  table now displays each player's sets as a labeled, face-up triplet with its
  number and count (`4 × 3`); opponent hands remain concealed.
- Hands retain the source artwork's aspect ratio and overlap at a minimum
  44px card width instead of compressing the middle cards. Shadow and a small
  edge-card tilt give the row depth; reduced motion removes the tilt.
- During the viewer's turn, the lowest and highest **hidden** cards of every
  hand are the native reveal buttons. One hidden card exposes a single action;
  public cards also reveal in one click. Pending actions are disabled. The
  existing server action payloads (`targetPlayerId`, `minMax`, `cardId`) and
  self-targeting rule are unchanged. The old two-step Action Dock was removed.
- Desktop chat now sits below the table like mobile chat so it cannot cover
  edge-card buttons at the southwest seat.

Verification: 22 test files passed, 4 Redis integration files skipped; 319
tests passed, 46 skipped of 365. Typecheck and lint passed, and the Node 26
production runtime image built. In a disposable Redis/Chromium session, the
2- and 6-player tables were checked at 390, 768, 1024, and 1440px. Both
players' injected test sets appeared face-up in all viewports; no page-level
  horizontal overflow or covered edge-card centers remained after scrolling
  them into view. Edge buttons measured at least 44px wide. At 390px, keyboard
  focus showed a 3px outline and Enter on Player2's lowest edge card filled the
  first challenge slot. At 200% zoom the viewer's reveal
control was inside the visual viewport; reduced motion resolved the hand's
edge transform to `none`. The three-card sets in this visual check were
injected only into disposable test Redis, not into production code.

### Phase 2 — home and server-backed lobby (2026-11-14)

- The home route presents friend-hosting, code joining, and the existing bot route. Sample-card flips are optional; the join form keeps its room code and focuses the relevant field after an API error. The room route renders a six-seat lobby from confirmed server state, with guest Ready/Not ready and host-only Start. Readiness, connection status, and the Start gate are enforced by the authenticated engine/repository, not by browser state.
- Fresh verification after the final sample-card accessible-label change: `TEST_REDIS_URL=redis://127.0.0.1:6381 npm run test:run` passed **387/387 tests in 31 files** against disposable Redis 8.10.3. `npm run lint` passed with zero warnings; `npm run typecheck` passed; `npm run build` compiled and generated the standalone production build successfully. The build printed non-fatal Webpack cache-serialization and tracing-root warnings.
- A local production HTTP smoke test with separate host/guest cookies confirmed host → join → blocked Start (409 when unready) → guest Ready → successful Start → guest poll showing `stage:in-game`. A second room's guest was marked stale in disposable Redis: Start returned 409 with “Guest is disconnected.” A subsequent authenticated guest poll restored presence and Start succeeded. These checks used a local production server and disposable Redis; no public deployment was performed.
- Chromium screenshots of the home screen at desktop and 390px mobile were inspected (`/tmp/opencode/phase2-home.png`, `phase2-home-mobile.png`). A real three-player room was inspected at desktop and 390px mobile (`/tmp/opencode/phase2-lobby-3p-desktop.png`, `phase2-lobby-3p-mobile.png`). The screenshots show stable occupied/open seats, deal facts, and the host's disabled Start reason. A one-player lobby was also captured at both sizes.
- **Not yet manually verified for Phase 2:** a complete two-browser create → invite link → join → Ready → Not ready → Ready → Start journey; the six-player lobby and dealt 2–6-player hand/public-card counts; active reveals after Start; the local bot route in this phase; widths 768/1024/1440px; browser 200% zoom; keyboard-only navigation; and browser reduced-motion behavior/assistive-technology announcements. Unit and API tests cover several of these rules, but are not substitutes for those manual checks. The previous Phase 1 table matrix does not establish Phase 2 lobby/home results.
- Deployment prerequisites remain those in `docs/deployment.md` (configured Redis, exact HTTPS `APP_ORIGIN`, production image/proxy, and operational checks). Nothing was pushed, merged, or publicly deployed as part of Phase 2.

### Phase 3 readable-cards slice — 2026-11-14

- The approved felt texture (`public/img/table/nana-felt.webp`) is used with a solid green fallback. The Challenge Ribbon displays the existing NANA card-face artwork instead of an extra number tile. Opponent hands use individually visible 44px backs with their own horizontal scrollbar; hidden numbers remain absent from the opponent projection. The two edge-card actions retain their direct reveal behavior.
- Before the CSS change, a real two-player ten-card opponent hand measured 44px/card with **−16.32px** minimum gap (overlap) at 390, 768, 1024, and 1440 CSS pixels. Afterward, isolated headless Google Chrome contexts started fresh two- and six-player rooms through the local Next dev server and disposable Redis. At each of 390, 768, 1024, and 1440 CSS pixels, and an additional 195px effective-width **200% reflow simulation**, all 10 backs (2-player) or all five backs per opponent (6-player) were present; minimum width was **44px**, minimum gap **4px**, every last card was reachable using the hand's own scroll, and `document.documentElement.scrollWidth <= innerWidth`. No production Docker container was rebuilt or restarted.
- A real confirmed opponent reveal rendered a face image in the Ribbon with an accessible card-number label. Chrome keyboard Tab moved from the first to the last opponent end-card button, scrolling the hand to reveal it; both buttons showed a solid focus outline. At 390px, injected text/word/line spacing and emulated reduced motion kept a 44px minimum and 4px gaps without page overflow. The two-player 390px and six-player 768px screenshots (`/tmp/opencode/nana-layout-2-390.png` and `/tmp/opencode/nana-layout-6-768.png`) were inspected: felt, card art, and Ribbon labels remained legible, with no foreground text painted directly over busy texture. This is a visual readability review, not a measured WCAG contrast audit.
- Fresh commands: `npm run test:run` **348 passed, 46 skipped** (four Redis integration files skipped without `TEST_REDIS_URL`); `npm run lint` passed with zero warnings; `npm run typecheck` passed; `npm run build` compiled, typechecked, generated static pages, and traced the standalone build successfully. Webpack emitted non-fatal cache-serialization and tracing-root warnings.
- Not checked: an actual browser-chrome 200% zoom setting (the 195px effective-width reflow simulation is not a substitute for it), screen-reader output, or the later Phase 3 event history/Event Rail and confirmed-only motion. The temporary preview and disposable Redis were stopped after the browser checks; the existing Docker app was left untouched.

### Table feedback fixes — 2026-11-14

- Replaced the gray translated chat box and ineffective collapse control with an always-open, centered, palette-matched panel: named region, empty state, labeled composer, and wrapped messages in a maximum-8rem vertical-only scroll area. `overflow-y: auto` avoids empty-history scrollbars. Changed global horizontal overflow from `hidden` to `clip` so the body no longer computes to an independent vertical scroll container alongside the root. Removed the central public area's oval border and inset shadow; retained the approved felt image.
- Two failing regressions confirmed the incidental-flip cause: switching `NanaCard` between interactive and display-only replaced its artwork subtree, and mounting an already-known face started at `rotateY(180deg)`. Cards now retain a stable artwork wrapper with a native button overlay only when actionable. Snapshot faces render immediately, while a newly confirmed hidden-to-face transition can still flip. Removed shared `layoutId={cardId}` from card wrappers because source cards and simultaneous Ribbon copies must not be linked as a shared-layout travel pair. Reduced-motion transitions are immediate.
- Disposable Redis and headless Chrome verification: two- and six-player games at 390/768/1024/1440px plus 195px effective-width reflow retained 44px cards, 4px gaps, reachable hand ends, and no horizontal page overflow. Computed body/root vertical overflow was `visible` (one document scroller), the center had `0px` border and no shadow, and empty chat had no message-list overflow. Five long unbroken chat messages wrapped without horizontal overflow and enabled vertical message-list scrolling. Inspected `/tmp/opencode/nana-feedback-chat.png`: the chat/composer remain legible, with one document scrollbar and the intended bounded message-history scrollbar. A real opponent end-card click followed by a public-card click filled two Ribbon slots; all original viewer-hand image nodes remained connected, and mutation instrumentation recorded no viewer-hand flip-transform changes (only action-button removals). Keyboard Tab reached both six-player opponent edge buttons with visible outlines; text-spacing/reduced-motion checks preserved card geometry. These checks are not an actual browser-chrome 200% zoom or screen-reader audit.
- Fresh verification: **353 tests passed, 46 Redis integration tests skipped**; lint and typecheck passed; the production Webpack build passed with the existing non-fatal tracing-root/cache warnings. Temporary preview and disposable Redis stopped afterward. No running Docker app was rebuilt/restarted and nothing was pushed or merged.

### Authoritative event history — 2026-11-14

- Added an optional public `history` snapshot containing a server-ordered, oldest-first window of at most 100 events, a monotonic sequence cursor, and a recorded-turn counter. New games record deal/first turn; confirmed reveals include their already-public card identity/value and player target (absent target means public area); settlement records set collection or failure followed by the next turn or game end. Hidden hands/decks are never recorded. History is generated within the same engine transition and Redis transaction as the corresponding game state.
- Closed-schema persistence rejects malformed/unknown history fields, invalid players/card IDs/numbers, oversized windows, sequence gaps/reordering, and invalid turn/timestamp data. Projection explicitly whitelists all fields and clones event arrays. Legacy rooms remain readable without history and do not fabricate earlier reveal order; recording starts at their next completed turn boundary. Recorded turn numbers for those rooms count from that boundary, not from the original deal.
- Focused regressions cover source ordering independent of hand/public array order at identical timestamps, all reveal sources, both settlement outcomes, a winning set/game end, denied/no-op actions, strict storage validation, bounded retention, immutable projection copies, and legacy boundaries. Redis tests confirm a race commits each of three reveals once, concurrent polls append only one collection/turn, re-read/reconnect snapshots match both viewers, capped histories survive persistence, invalid transition history leaves the stored document unchanged, and an intentionally forced WATCH retry with a changed selected-card precondition leaves no phantom event.
- Fresh verification: without Redis, **368 tests passed, 48 skipped**; with `TEST_REDIS_URL=redis://127.0.0.1:6398`, **413/413 tests passed in 35 files**, including disposable recovery/concurrency suites. Lint and typecheck passed. The Webpack production build passed with existing non-fatal tracing-root/cache warnings. A local built-app HTTP smoke using two independent session cookies passed host/join/Ready/start, ordered opponent/public reveals, equal public histories, reconnect by re-reading with the same session, hidden-value safety, and rejected duplicate reveal without event changes. This used `next start` for API verification; Next warned that standalone deployments should launch `.next/standalone/server.js`, so this is not a standalone-container runtime check.
- No Event Rail UI, event-driven Challenge Ribbon, new choreography, browser 200% zoom, or screen-reader audit is claimed by this server-only slice. The temporary server and disposable Redis were stopped; the existing Docker app and its data were untouched. No push, merge, or public deployment occurred.
- Final inline review checked the event append points, storage whitelist, projection copies, legacy boundaries, and retry test; no blocking issue was found. An independent review was attempted but could not run because its agent usage limit was reached. After the inline review, the full Redis-enabled suite again passed **413/413**, and lint, typecheck, and production build passed.

### Remove retained reveal history — 2026-11-14

- **Owner decision supersedes the preceding history slice:** no Event Rail, recent plays, or retained reveal log, including value-free historical messages. The API must not provide a persistent memory aid for NANA. Removed the history types, append/validation/projection module, and all engine event recording; the public serializer now excludes `history` even when given a legacy snapshot. Updated the Phase 3 spec and marked the earlier history plan superseded.
- Existing stored rooms accept the deprecated field only to discard it, regardless of its old shape. On the first read, the repository re-reads under WATCH and removes the field through its existing atomic write path; history-only cleanup uses `KEEPTTL`. Successful game updates also discard it. Other fields, concurrent moves/chat, and idle expiry are preserved. No broad live-data flush or direct edit of the running app's Redis was performed. Unaccessed old records expire normally or are scrubbed when next accessed by the updated server.
- Regressions were observed failing before removal for newly recorded events, leaked legacy API history, legacy storage sanitation, and Redis read/cleanup. Final checks cover current player/public reveals, failed-challenge concealment and reconnect, game-end/public collections, malformed legacy history compatibility, concurrency, selected-card retry rejection, and cleanup without expiry refresh. Public collected sets and the owner's own known cards intentionally stay visible under existing rules. Already-received network responses cannot be recalled, and players can still log cards while they are legitimately public; this removes the app's extra retrospective aid, not all possible client-side recording.
- Fresh verification: **363 passed, 49 skipped** without Redis; **409/409 passed in 34 files** with disposable Redis. The lower count reflects removal/replacement of obsolete history-feature tests. Lint, typecheck, and production Webpack build passed; existing non-fatal tracing-root/cache warnings remain. A two-session HTTP smoke launched the actual `.next/standalone/server.js`: host/join/Ready/start/reveal/poll responses had no `history`; an injected legacy log in disposable Redis was scrubbed on poll without extending TTL; after a failed challenge settled, public values were concealed and remained unavailable on reconnect. The temporary server and Redis were stopped afterward.
- The running Docker app was not rebuilt or restarted. The removal and automatic stored-room cleanup take effect only when the updated server is deployed; prior browser-captured logs remain outside the server's control. No push, merge, or public deployment occurred.
