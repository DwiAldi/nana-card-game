# NANA Phase 5B: Quick Reactions

## Approved visual direction and scope

The owner selected the interactive mockup's **emoji with short captions** and availability **throughout the room**: lobby, active game, and results. Reactions appear beside the sending player's identity, never over cards or LOW/HIGH controls. A compact React button opens a six-choice picker near the viewer's controls. Keep the current felt, green/ivory/gold palette, compact hands, result hierarchy, and recovery interface.

Approved proposed timing: one reaction visible per seat for three seconds, with a three-second send cooldown. Reactions are silent by default. Bots never react automatically. No chat entry, recent-reaction feed, or retained reaction/reveal history.

## Reaction vocabulary

Use a closed, shared vocabulary with stable machine IDs and fixed captions:

- `nice` — 👏 Nice one!
- `laugh` — 😂 Haha
- `wow` — 😮 Wow!
- `think` — 🤔 Thinking…
- `oops` — 😅 Oops
- `love` — ❤️ Love it

No free text, arbitrary emoji, card numbers, turn nudges, targets, uploads, custom stickers, or generated assets in this slice. Text labels remain visible in the picker and accessible to assistive technology. Use native emoji; appearance can vary by platform, but captions convey meaning independently.

## Sending and eligibility

- Only authenticated, connected, seated, human-controlled, nonexcluded players may send. A returning owner whose seat is still bot-controlled must first complete Phase 5A handback. Bot substitution/removal must not create a second human identity or permit bot impersonation.
- Any eligible human may react out of turn. Reactions are independent of reveal selection and must not advance a challenge, reveal a card, change readiness, settle a round, transfer host, or drive a bot move merely because the reaction was sent.
- The request carries only the room, fixed reaction ID, and displayed round/controller preconditions. Acting identity comes from the session. Unknown keys, invalid IDs, stale round/controller, excluded membership, and forged bot authority fail closed.
- Enforce the three-second cooldown on the server inside the existing atomic room update, not only by disabling a button. Concurrent tabs/requests for the same seat cannot each bypass it. Different seats can react independently. The sender sees the same confirmed reaction as everyone else; no optimistic delivery claim.
- If another request changes controller/round/membership first, recheck against that committed state. A delayed reaction must not appear in a newly dealt round or under a new controller incarnation.

## Ephemeral state and expiry

- Store at most one current reaction per seat with an opaque event ID, allowed kind, and server-defined expiry. The expiry also defines the cooldown because duration and cooldown are both three seconds. There is no array, event stream, sequence of past reactions, card snapshot, or chat record.
- Server time determines eligibility and expiry; use checked timestamp arithmetic. Public projection includes only unexpired reactions of currently eligible seats and explicitly maps the allowed fields. Never copy arbitrary stored properties.
- Expired reaction metadata is removed during subsequent authenticated room access. It is never returned as a historical event, and untouched rooms retain only the bounded latest slot until normal room expiry. Do not add a background worker or promise instantaneous physical deletion from inactive room documents.
- A client removes the bubble at its server-derived deadline even if polling stalls. Late responses/reloads may show an already-active reaction only for its remaining lifetime, not restart a fresh three-second duration. Initial snapshots do not replay an entrance animation or announce old reactions as newly sent. Existing revision/time ordering prevents stale snapshots from restoring cleared reactions.
- Clear current reactions at a fresh initial/rematch deal and when a seat is substituted, handed back, or excluded/removed. Host migration alone does not move a reaction to another player.
- Sending/expiring reactions does not change gameplay `timestamp`, cards, wins, turn, or room idle expiry. These writes preserve TTL and participate in the room's monotonic snapshot revision. Presence bookkeeping may still occur as for other authenticated requests; no reaction log or keep-alive mechanism is introduced.

## Interaction and accessibility

- Use a named native React button with at least a 44px target. The picker has six ordinary labeled buttons; keyboard Tab/Shift+Tab reaches them in reading order. Enter/Space sends; Escape closes and returns focus to the React button. Clicking outside closes without stealing focus. Do not introduce a modal or a focus trap.
- Sending closes the picker and restores the trigger's focus when appropriate. Show a quiet cooldown/pending hint near the trigger, not a blocking toast or a live announcement every second. Disable sends during a reaction request, local connection loss, cooldown, bot control, or exclusion. Report action errors adjacent to the picker and preserve the last confirmed table.
- Scope pending reaction UI separately from game action pending: a failed/slow social request must not unnecessarily disable unrelated card controls. Preserve the existing game request guards and prevent response ordering from rolling back newer gameplay/recovery state.
- Display the received emoji and caption next to the sender's name with enough reserved/wrapping space to avoid covering cards, host labels, connection badges, or readiness. Do not widen seats, create horizontal overflow, duplicate a roster, or obscure outgoing winner rows.
- A brief low-amplitude entrance/fade is optional for newly confirmed reactions. Reduced motion removes movement; there is no bouncing loop, confetti, autoplay sound, or full-screen effect. Stable card artwork nodes and incidental-flip fixes must remain intact.
- Announce a newly received reaction politely once with sender and caption. Countdown/expiry/poll repetition do not reannounce it. Reconnect restores only the current snapshot, never a backlog. Keep reaction announcements separate from persisted chat and do not weaken Phase 5A's semantic recovery announcements.

## Boundaries

This slice does not implement general room options, PWA/install support, turn nudges, spectators, local-bot parity, public deployment, or deferred Phase 3 animation/accessibility finishing work. Keep project documents local. Do not rebuild/restart the running Docker stack, push, merge, or modify unrelated untracked files without permission.

## Verification

Test the closed vocabulary/schema/projection; authenticated actor and controller/round gates; out-of-turn sends; exact cooldown boundaries and safe timestamp arithmetic; simultaneous same-seat/different-seat sends; live expiry and cleanup without TTL renewal; no reveal/settlement/bot/ready/score changes caused by sending; and stale responses across controller changes and rematches. Verify old room compatibility without inventing reactions and no history/session/hidden-value leakage.

Exercise actual two- through six-player rooms with separate cookies in lobby, active game, and results. Inspect desktop/mobile placement, long names, compact hands, recovery labels, outgoing winners, overlapping requests, reconnect during reaction display, and reduced motion. Keyboard-test picker opening, selection, Escape/outside close, focus restoration, cooldown, and accessible announcements. Report browser-chrome zoom and screen-reader checks only if actually performed.

Run focused regressions red before implementation, then full non-Redis and Redis-enabled tests, lint, typecheck, and production build. Record exact evidence and limitations, stop temporary resources, and commit task-owned files. Phase 5C room options and Phase 5D PWA remain separate.
