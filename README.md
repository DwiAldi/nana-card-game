# NANA Online Board Game

An English-only online multiplayer card game with a local single-player mode against bots.

Repository: [DwiAldi/nana-card-game](https://github.com/DwiAldi/nana-card-game).

![NANA game screenshot](public/img/example.png)

The upstream demo is available at [https://nana.cyron.site](https://nana.cyron.site).

It supports creating rooms and joining others' rooms. The maintained deployment
target is a Docker-based VPS with a private Redis service.

## Current progress / resume here

**Paused: 2026-12-04. Development branch: `feature/tabletop-clarity`.**
The completed redesign is pushed to that branch in this fork; it has **not been
merged into the default branch**. Clone/check out that branch when resuming.
This README is the handoff; early brainstorming mockups and roadmap proposals
are historical and may have been superseded.

### Implemented and verified

- English-only interface, framework/dependency modernization, and hardened
  server-authoritative multiplayer with authenticated sessions and private hands.
- Home mode chooser, dedicated lobby, readiness and host controls.
- Responsive 2–6-player table, compact overlapping/wrapping hands, direct
  LOW/HIGH end-card controls, and current challenge/turn indicators.
- Phase 4: winner artwork, exact-once room wins, scoreboard, and consent-based
  rematches without losing the room or seats.
- Phase 5A: reconnect grace, host transfer, explicit bot substitution, safe
  owner handback, and between-round removal.
- Phase 5B: six silent captioned reactions, server cooldown, ephemeral expiry,
  and an independent social request lane.
- Phase 5C: host-configurable **Off / 30 / 60 / 90 seconds per reveal**; consent
  revisions, authoritative timeout, and stale-choice/race/TTL protections.
- Existing local single-player bot mode remains available; it has not been
  brought into visual parity with the redesigned multiplayer table.

The last application fix is `2aca886`; final timer verification was recorded in
`86bccab`. Recorded checks on 2026-11-19: **1071 Redis-enabled tests**, **958 tests
plus 117 skips without Redis**, **112 standalone-browser checks**, lint,
typecheck, and production build passed. These are historical results, not a
fresh verification of a future environment. Local checks used Node 22.16.0;
the repository pins Node 26.13.1, whose runtime still needs fresh verification.
See [deployment verification](docs/deployment-verification.md) for exact flows,
review findings, commands, limitations, and evidence descriptions. Temporary
`/tmp/opencode` evidence paths may no longer exist after cleanup.

### Next work: approved, not implemented

**Subtle gameplay polish** was approved, but **no polish code was written**
before pausing. Earlier attempts were blocked by stale Plan-mode permissions.
Do not mistake that approval for an implemented feature.

The approved scope is:

1. Brief, lightly staggered deal effects only for a witnessed new deal/rematch.
2. Confirmed reveal flips; the viewer's already-known hand stays face-up.
3. A small collection highlight/slide, not cards flying across the table.
4. Quiet, once-only gold emphasis for an actual turn change.
5. Clear pending status, adjacent retryable errors, and reconnect feedback that
   retains the last confirmed board.
6. Immediate updates without travel, tilt, or stagger under reduced motion.

Guardrails: preserve layout, compact hands, timer, reactions, recovery, card
artwork nodes, privacy, and server confirmation. No optimistic reveal, poll or
reload/reconnect effect replay, new sounds, extra control-blocking animation
delays, or retained reveal history. Begin with regression tests for those
boundaries. Useful entry points are `src/app/[id]/page.tsx`,
`src/components/{GameMain,NanaCard}.tsx`, and
`src/features/game-table/{model,components}/`. The original
[Phase 3 design](docs/superpowers/specs/2026-11-14-nana-phase-three-gameplay-design.md)
provides context, but its original nonoverlapping-hand proposal was superseded
by the approved compact hands; do not undo them.

Separate remaining work: actual browser-chrome 200% zoom, screen-reader and
measured contrast auditing; optional local-bot table parity; and release/merge/
deployment preparation. The last runtime verification was isolated standalone
execution, not a deployment of this branch to the production Docker stack.

### Intentionally skipped or excluded

- **Phase 5D PWA/install support: skipped by the owner.**
- **Phase 6 Learn NANA tutorial: skipped by the owner.**
- General bot-seat/join-lock/sound room options were removed from Phase 5C;
  only the reveal timer was implemented.
- Event Rail, recent plays, and retained reveal history were explicitly rejected,
  including value-free history. Reconnect restores only the current snapshot.
- WebRTC mouse sharing and a WebSocket migration are not committed next steps.

## Restore the project / local development

```bash
git clone --branch feature/tabletop-clarity git@github.com:DwiAldi/nana-card-game.git
cd nana-card-game

# Activate the Node version in .nvmrc using your preferred version manager.
npm ci
```

Multiplayer requires Redis. For disposable local development, first check that
the following container name and loopback port are free, then run:

```bash
docker run -d --rm --name nana-dev-redis \
  -p 127.0.0.1:6398:6379 redis:8.10.3-alpine \
  redis-server --save '' --appendonly no

REDIS_URL=redis://127.0.0.1:6398 \
APP_ORIGIN=http://localhost:2333 npm run dev
```

Visit http://localhost:2333. `APP_ORIGIN` must match the origin used in the
browser. Stop the owned disposable service with `docker stop nana-dev-redis`
when finished. Do not remove or repurpose another project's Redis/data volume.

Local `.env` files, room/session data, installed dependencies, build output, and
temporary browser evidence are **not restored by Git**. Recreate environment
configuration from `.env.example` when needed, generate fresh deployment
credentials, and never commit the real `.env`.

### Verification and resource limits

```bash
# Without Redis: integration suites intentionally skip.
npm run test:run -- --maxWorkers=1

# With your disposable Redis running:
TEST_REDIS_URL=redis://127.0.0.1:6398 npm run test:run -- --maxWorkers=1

npm run lint
npm run typecheck
npm run build
```

Run heavy checks sequentially and stop the dev server before building. Previous
runs exhausted RAM when browser contexts accumulated: use one test worker,
bounded Node heaps/process-tree memory limits when needed, and dispose browser
contexts between rooms. Check disk/RAM before installing/building. Never run a
global Docker/volume prune to make space for this project. Disposable caches and
`.next/` can be regenerated; source, configuration, and data are different.

## VPS Deployment

The production Compose stack binds the application only to
`127.0.0.1:3000`; expose it through an HTTPS reverse proxy. Redis is available
only on the private Compose network and requires a deployment-provided
password.

See [docs/deployment.md](docs/deployment.md) for environment setup, launch,
health checks, updates, rollback, and recovery guidance.

## Disclaimer

Based on [Cyronlee/nana-card-game](https://github.com/Cyronlee/nana-card-game). Thanks to the upstream author and contributors for the original game implementation.

This project is solely for the purpose of learning and communication of `NextJS` and `Framer motion`.

The card images used in the project are sourced from the internet and should not be used for profit-making activities.

You are also welcome to join in and create unique card UI.
