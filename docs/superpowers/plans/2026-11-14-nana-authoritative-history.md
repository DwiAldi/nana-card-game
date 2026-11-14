# NANA Authoritative History Implementation Plan

> **Superseded by owner feedback:** Do not implement or restore this feature. The owner rejected recent plays and retained reveal history to preserve NANA's memory challenge. History recording and API exposure are removed; existing stored logs are discarded on room access. This document records the earlier implementation only.

> **For agentic workers:** Use executing-plans to implement this slice inline. Steps use checkbox syntax for tracking.

**Goal:** Persist a bounded, ordered public event history atomically with confirmed multiplayer actions, preserving it across reconnects.

**Architecture:** Add optional `history` to server/public snapshots. New games initialize it on deal; legacy games do not invent earlier reveal order and initialize at their next settlement boundary. Append events inside the existing engine transitions, never in the browser or after a Redis transaction. The existing strict repository normalizer validates all history fields, and the public serializer explicitly whitelists event fields.

**Tech Stack:** TypeScript, existing pure game engine, Redis WATCH/MULTI, Vitest.

## Steps

- [x] Define and test history contract, bounded append, validation, and projection.
- [x] Record and test engine deal/reveal/collection/failure/turn/end events.
- [x] Wire and test strict persistence validation and viewer-independent public projection.
- [x] Verify atomic retry/settlement behavior with disposable Redis; run full checks and record evidence.

## Contract and files

- Create `src/types/game-events.ts`: `GameEventData` discriminated union and `GameEvent` with `sequence`, `turn`, `timestamp`; `GameHistory` with `sequence`, `turn`, and oldest-first `events`.
- Create `src/lib/server/game-history.ts`: `MAX_GAME_EVENTS = 100`, empty history factory, append with monotonic sequence, closed-schema history validation, and explicit public-field mapping. Append caps the retained window without resetting the sequence. Reject overflow rather than reuse an ordering key.
- Modify `src/types/index.ts`: optional history on `ServerState` and `PublicGameState`; absent history means no trustworthy historical order, not an empty reconstructed timeline.
- Modify `src/lib/server/game-engine.ts`: initialize history at start and append deal/initial turn; append reveals only after permission and target checks; append settlement outcome and next turn or game end after confirmed rule evaluation. A legacy active room leaves history absent until settlement, then records the next turn or game end without synthesizing prior reveals.
- Modify `src/lib/server/game-repository.ts`: accept `history` as an optional top-level field and validate it with `normalizeGameHistory`. Preserve absent history for old documents, reject malformed history rather than silently clearing it. Keep the existing single-document transaction, TTL, and no-op rules.
- Modify `src/lib/server/public-state.ts`: include history only when present and copy every allowed event field explicitly. Deal/turn/failure/end records contain no hidden values; reveal/collection records contain only values already public at the time of the event.
- Create `src/lib/server/__tests__/game-history.test.ts`; extend engine/projection/repository integration suites under the same directory.

## TDD and acceptance

For each coarse step, write its focused regression first, run it and observe the expected failure, implement the minimal change, then rerun it. Keep separate commits for the history contract, engine/persistence integration, and verification.

History tests use real 32-hex player IDs and 24-hex card IDs. Assert: cap of 100, strictly increasing sequence at identical timestamps, immutable public copies, unknown/malformed fields rejected at storage, unknown private fields excluded at projection, and safe-integer sequence limits. Retained events must be a contiguous suffix ending at `history.sequence`; turns must be nondecreasing and not exceed the current turn. Every referenced player belongs to the room.

Engine tests assert exact event type order, actor/target/source semantics, all reveal sources (own/opponent/public), matching collection and winning settlement, failed challenges, unchanged/no-op polls, denied actions, and legacy turn-boundary initialization. Rejected actions must leave the input byte-identical. No event records a deck or hidden hand snapshot.

Redis integration extends the existing racing reveal/poll test: the committed history contains each reveal once and only one settlement outcome/turn advancement; both viewers and a newly read snapshot share the same event order. Verify the history cap survives storage, TTL remains positive, and old records without history still normalize. Use only disposable Redis, never the running application's data.

Run `npm run test:run`, Redis-enabled integration tests, `npm run lint`, `npm run typecheck`, and `npm run build`. Record actual results in `docs/deployment-verification.md`. This server-only slice does not claim Event Rail UI, event-driven Challenge Ribbon, confirmed choreography, actual browser 200% zoom, or screen-reader verification. Do not rebuild/restart Docker, push, merge, or touch unrelated untracked files.
