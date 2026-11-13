# NANA Home and Lobby Experience — Phase 2

## Goal and boundaries

Give a new player a clear path from choosing a mode to a fair multiplayer start. Replace the old gray create/join screen and in-table waiting state with a responsive NANA home screen and a distinct waiting room. Keep the existing multiplayer engine, authenticated sessions, and bot setup route. Phase 1's direct edge-card reveal interaction supersedes the older redesign spec's Action Dock description; Phase 2 does not alter gameplay. Rematch, mid-game reconnect handling, seat removal, custom avatar uploads, and game-night scores remain later phases.

## Visual and interaction direction

Use the Phase 1 tokens (`--nana-night-felt`, `--nana-table-felt`, `--nana-card-ivory`, `--nana-turn-gold`, coral, and the measured contrast variants) and Bricolage Grotesque/DM Sans. Treat the homepage as a game-night invitation rather than a settings form: one strong primary choice, two equally discoverable secondary choices, concise explanations, generous card-like tap targets, and the NANA art as an accent rather than a text substitute. At narrow widths, stack choices and maintain natural vertical scroll and 200% zoom. No essential instruction relies on hover, motion, or color alone.

Use the approved animated-tabletop prototype as the interaction direction: a short, one-time deal of decorative sample cards as the home screen enters; those cards can be tapped or activated by keyboard to flip as a local visual preview, never as a real game action. Mode choices lift gently on hover and retain a visible keyboard focus state. Newly occupied lobby seats enter once, and a guest's confirmed Ready change gets a brief, non-blocking stamp or emphasis; the persistent text state remains readable after the animation. Do not continuously loop effects, animate on every poll, or simulate readiness before server confirmation. Prefer opacity/transform transitions, keep motion brief, and disable nonessential animation under `prefers-reduced-motion: reduce`. The Home/Preview lobby tabs and demo-only player controls exist only in the prototype: the shipped app uses real navigation, authenticated readiness, and a host-only Start button.

### Home

- **Play with friends** opens a short create form: saved player name editable, Create room. Successful creation routes to the waiting room.
- **Join with code** opens a focused room-code and name form. `?join=<roomId>` opens the same form prefilled; the name remains editable and may be reused from local preferences. A malformed/expired/full room reports its specific server-safe error next to the code field, retains entered text, and returns focus to the field.
- **Play against bots** keeps the existing local setup route. Rules and sound remain discoverable without competing with the three modes.
- Submitting is disabled while pending; errors remain visible until correction or another submit. Names use existing server validation, not a new client-only limit.

### Lobby

- The lobby has its own screen, separate from the game table. Show six stable seat slots (occupied or “Waiting for player”); the occupied slots show a name, deterministic initials avatar, Host if applicable, a text-connected/disconnected label, and each guest's Ready/Not ready state. A long name truncates visually but retains its full accessible name. No uploaded image or new personal data is required.
- Show room code and a copy-invite action with visible success/failure feedback. Show the current deal based on the existing `GAME_RULES` for the live player count (2–6), with an explanation for one player. The UI must not claim a deal for an invalid count.
- Guests toggle **Ready**/**Not ready** using their own authenticated session. The host does not have a Ready toggle: their **Start game** click is their confirmation. The host sees one Start button with a persistent specific reason when disabled: waiting for at least one guest; a named guest is not ready; or a named guest is disconnected. Guests see why the game has not started, not a fake Start button. If a guest toggles ready, the button/status updates on all clients from confirmed server state.
- At 2–6 players, the server permits Start only while the room remains a lobby, all guests are ready and connected, and the caller is its host. Mutually racing joins, readiness changes, and starts must not produce a game that violates these conditions. Existing reveal payloads and the deck logic remain unchanged.
- When the confirmed stage changes to `stage:in-game`, replace the lobby with the existing Phase 1 table. Do not remount it on routine polls. At `stage:game-over`, keep the current end-of-game UI until the later result-room phase.

## State and trust boundaries

Extend the server's lobby player record with a boolean `isReady` and a server-generated `lastSeenAt` timestamp. New guests begin not ready; the host is implicitly ready for Start purposes. Older persisted lobby records missing these fields normalize to not-ready and not-connected until their authenticated owner polls or acts. Never accept a player ID, presence timestamp, or host/ready status supplied by a browser. A new `ready` action accepts only the room ID and desired boolean, validates the caller's session, and changes only that caller's guest seat through the repository's atomic update path. Deny ready changes after the lobby or from the host; do not reset another guest's readiness.

Authenticated lobby polls update the requesting member's `lastSeenAt` no more than once every five seconds through the same atomic repository path, keeping idle reads between heartbeats read-only. Hosting, joining, and ready actions mark the actor seen immediately. Treat the player as disconnected after 15 seconds without authenticated activity; derive the public `isConnected` flag from server time on projection, not the client's wall clock. Polls return only this boolean and `isReady`, never the timestamp or session material. The host's authenticated Start counts as host activity; guests must already have a fresh presence mark. Ready persists across a brief disconnect, but a disconnected guest blocks Start until a fresh authenticated poll or action marks them connected. Presence in an active game and bot replacement remain out of scope.

The Start transition checks readiness and presence against the same state snapshot used for the deck transition. A heartbeat whose write races with Start follows the repository's existing conflict-retry behavior. Maintain the repository's room TTL bounds; heartbeats may extend expiry only while an authenticated lobby member is actively polling. An unknown or expired room cannot be revived by a heartbeat.

## Failures, access, and testing

- Creation/join/ready/start errors appear beside the affected form or control while preserving the last confirmed room view. A temporary lobby poll failure shows a retrying/connection notice and disables actions; it does not instantly send players home. A permanent unauthorized or missing-room response provides a route home while preserving the locally saved name. Rate-limit retry timing is respected.
- Buttons are native controls with named actions and visible focus. Room and ready changes use a narrowly scoped live announcement, not an announcement of all six seats on each poll. Copy-invite has a fallback message when clipboard access fails. Avatars have redundant text names and are decorative to assistive technology. Reduced motion eliminates nonessential transitions.
- Unit tests cover ready state, host/start gates, missing-field migration, 5-second heartbeat throttling, 15-second disconnect boundary, and role restrictions. API tests cover authenticated ready/heartbeat, validation, and two-client projections. Browser tests cover invite and code join, two/six-player lobbies, readiness/disconnect/reconnect/start, invalid/full/expired room errors, bot route, keyboard flow, 390/768/1024/1440 widths, and 200% zoom.

## Acceptance

A new player can choose a mode without assistance; a guest can join via code or invite, read the seating and deal, mark ready and undo it; the host sees exactly what prevents Start; all clients observe the same readiness and lobby-to-table transition; disconnected guests cannot be silently started; and none of this changes normal multiplayer or bot gameplay.
