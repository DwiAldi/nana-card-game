# NANA compact hands

## Approved direction

Replace horizontally scrolling hands with the compact overlapping-row treatment selected in the mockup. Apply it to every multiplayer player seat, not just the viewer. Preserve the existing felt, seat styling, card artwork, ascending order, and LOW/HIGH cues. This supersedes the earlier non-overlap requirement for hands only; public cards, collections, and results are unchanged.

## Layout and interaction

- Fit every remaining card position within the seat, with no hand scrollbar or clipped-off cards. Keep cards at least 44px wide; adjust overlap rather than shrinking the artwork.
- Expose the first and last cards completely, including their LOW/HIGH labels and native reveal buttons. Both actionable end controls retain at least 44×44px targets and visible, unclipped keyboard focus. A one-card hand retains the existing single-control behavior.
- Overlap only interior cards. Keep their upper-left number strip visible when their value is already known; hidden opponent cards remain backs with no added numbers. Retain duplicate cards as distinct positions.
- At widths too narrow for a readable single fan, wrap into additional compact rows instead of introducing horizontal scrolling or hiding cards. Preserve ascending DOM/visual order and fully exposed actionable endpoints.
- Do not introduce hover-to-read as a requirement: the layout must work on touch screens. Preserve current pending/turn restrictions, accessible labels, and direct end-card actions. No new animation or server behavior.

## Implementation boundary

Limit changes to multiplayer hand presentation in `PlayerSeat` and the table CSS, plus focused regressions. Derive geometry from the current hand count and available seat width; do not change card identities, state projection, dealing, winning rules, or retained metadata. Keep stable card artwork nodes to avoid incidental flips.

## Verification

Check 2–6-player tables, especially ten-card hands, repeated values, one-card/empty hands, and narrow opponent seats. Verify all card positions fit without hand/page horizontal overflow at 390/768/1024/1440px and narrow reflow; inspect actual number-strip readability. Test end controls with pointer and keyboard, visible focus, pending states, reduced motion, and unchanged hidden-value safety. Run focused tests, lint, typecheck, and production build. Do not rebuild/restart the Docker app or push/merge without permission.
