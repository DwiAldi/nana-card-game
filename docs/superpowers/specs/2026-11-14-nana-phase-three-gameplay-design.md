# NANA Phase 3: Readable Gameplay and Event History

## Goal and boundaries

Make the existing multiplayer table readable during a complete match, including full 2–6-player hands, changing turns, reconnects, and narrow screens. Keep the server-authoritative rules, room/lobby flow, and existing direct reveal from the end cards. This phase does not add rematches, scores, reactions, room options, bots in multiplayer, or a new tutorial. Local bot-table parity remains a separate follow-up, not a hidden dependency of this phase.

The reviewable Phase 3 prototype established the basic arrangement: compact opponents around a central public-card area and Challenge Ribbon, viewer hand below, turn status above, and a short event history alongside the table. The user's approval is conditional on opponent cards being **clearly visible**; the prototype's tiny, strongly overlapping opponent backs are not the implementation target.

## Layout and card readability

- Retain the NANA felt, ivory, gold and coral visual system. At desktop widths, place 2–3, 4, and 5–6 players in stable viewer-relative compositions without covering the public cards or challenge. The viewer remains at the bottom.
- Use the approved generated deep-green woven-felt image as a quiet table surface behind gameplay, not as a card, status, or rule graphic. Crop it responsively, keep the centre low contrast, and fall back to `--nana-night-felt` if the image fails to load. Record the generated asset's prompt, model, date, source, and optimized export in a local provenance manifest. Test readability on the actual background at mobile and desktop widths before shipping.
- Show each opponent's actual public hand length and every hidden card as a distinct, complete NANA card back; do not reveal its value. **Do not overlap opponent cards or crop the artwork.** The card's full silhouette and back art must be visible at rest, not only on hover. Keep cards at least 44 CSS pixels wide, preserve their source aspect ratio, and leave a visible gap. For full hands, grow/scroll the hand or seat instead of shrinking or stacking cards until only slivers remain.
- Show every revealed card (in a hand, the public area, Challenge Ribbon, or a collected set) using its existing `/img/nana/card_1.png` through `card_12.png` face artwork. Do not substitute a plain numeric tile or layer an extra printed number over that artwork. The image itself includes its value; keep the number in an accessible name for assistive technology. Hidden cards continue to use `/img/nana/card_back.png`.
- When space is limited, opponent seats move into a horizontally scrollable strip with a visible scroll affordance. Their hands may scroll internally if a single seat cannot fit a full hand. Keyboard focus must scroll the selected end-card control into view; focused cards and labels must not be covered by the viewer dock, chat, or rail. Page-level horizontal overflow is not acceptable.
- Show low/high cues on the two actionable end cards when a reveal is legal; one remaining hidden card gets one clear action, not two redundant buttons. Retain meaningful accessible names and visible text cues; color, hover and motion alone do not carry the action. The viewer's own known hand values remain visible only to that viewer.
- At 390, 768, 1024 and 1440 CSS-pixel widths and at 200% zoom, the Turn HUD, public cards, challenge, event history, and legal reveal controls remain reachable. Text spacing overrides must not truncate essential labels or status. When a hand grows wider than its panel, horizontal scrolling stays within that panel.

## Confirmed state and motion

- Render the last confirmed server state immediately and never animate an optimistic reveal. A new reveal, set collection, deal, or turn change animates once on confirmation, not on every poll or component rerender. No fake result is inferred from the action click.
- Motion is brief and directional: card deal into its seat, reveal toward the Challenge Ribbon, collection toward the winner, and a quiet change of turn. The permanent card, challenge, and turn text remain correct if an animation is skipped or interrupted.
- On first load or reconnect, hydrate the confirmed snapshot without replaying old animations. Under `prefers-reduced-motion: reduce`, remove travel, tilt and celebratory motion while preserving immediate readable changes. Existing sound preferences remain independent.

## Event Rail and reconnect-safe sequence

- The server records a bounded, public sequence of confirmed round events with a stable monotonic ordering key, event type, actor/affected player IDs where applicable, public card numbers only after reveal, and server time. Events cover deal, reveal, set collection, failed challenge, turn change and game end; private hidden card values never leak in events or projections.
- Publish that history with the authoritative public state so a reconnect sees the same reveal order and turn explanation as a continuously connected client. The Challenge Ribbon uses confirmed event order for the current challenge; it does not reconstruct a potentially false order from player-seat and public-card array order. Retain a safe snapshot fallback for legacy rooms with no history, explicitly without claiming a historical order.
- The rail shows the latest few events in plain language and offers access to older events by scrolling or expanding, without taking over the table. Repeated polling must not duplicate entries. A disconnected client keeps the last confirmed table visible, freezes actions, and shows retry/connection status; the resumed projection reconciles by event key.
- Events are generated inside the same authoritative transition as game actions. Ordering and history cap are tested across concurrent/retried actions and reconnect. If the existing restart action resets the room, its event history resets with it; this phase does not introduce rematch voting. The active room does not require a new client identity or client-supplied event data.

## Accessibility and failure states

- One concise polite live region reports changes to turn/challenge or connection, not the entire event history after every poll. Event entries and seat cards are readable through headings and lists without unsolicited announcements; critical failures are adjacent to the affected action.
- Native reveal controls retain keyboard support and a visible focus ring. Any existing dialog touched by this phase traps focus, supports Escape where safe, and restores focus to its opener. No new modal is required solely for the rail.
- Recheck contrast for card cues, disabled controls, rail text, and status text on their actual surfaces. Test with reduced motion, keyboard-only input, text spacing overrides, mobile and 200% zoom. A disconnect must not turn into a silent action failure or erase the last confirmed board.

## Verification and delivery

Implement in separate testable slices: (1) opponent-card readability and responsive layout; (2) authoritative event history and projection; (3) Event Rail/Challenge Ribbon reconciliation; (4) confirmed-only motion and accessibility hardening. Use failing tests before behavior changes, then full tests, lint, typecheck, production build, and browser verification in two independent clients. Rebuild Docker only for a requested live preview; do not push or merge without asking. Leave unrelated untracked files untouched.

Acceptance: in a six-player match a player can distinguish every opponent card back and reach both legal end-card reveals without guessing; after reconnect they can see the same reveal order and turn history as another client; polling never replays animations or entries; and all essential actions remain usable at mobile width, 200% zoom, and reduced motion.
