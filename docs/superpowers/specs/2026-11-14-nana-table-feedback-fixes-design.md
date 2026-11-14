# NANA Table Feedback Fixes

## Scope

Address the three issues visible in the owner's gameplay screenshot without changing multiplayer rules, privacy projection, card art, or the running Docker app. This is a follow-up to the readable-cards slice, not the Event Rail/motion phase.

## Approved direction

1. **Chat:** Keep a compact, always-open, readable panel below the table in normal document flow, with a clear heading and legible message list. Remove the current ineffective animated collapse control. Empty history shows an intentional empty state rather than a blank gray box. The message list scrolls vertically only when messages exceed an 8rem maximum height; the composer stays visible. Long text wraps without horizontal scrolling. The page has only one page-level vertical scrollbar; individual card hands may still scroll horizontally.
2. **Table surface:** Remove the large visible oval outline drawn by the central public-card container. Keep the approved felt texture and existing Challenge Ribbon, public cards, and seat composition. Do not replace the oval with another decorative ring or embed a ring in the image.
3. **Card motion:** Clicking an opponent end card or a public card must not re-flip the viewer's already face-up hand. The clicked card may reveal/flip once after the server confirms it; unrelated cards, the viewer's hand, and polling updates stay visually still. The Challenge Ribbon displays the confirmed face without a second independent flip. Reduced-motion users see an immediate readable face change. Preserve the current end-card actions, focus, and hidden-value safety. Do not add speculative deal/collection/turn choreography here; that belongs to a later Phase 3 slice.

## Verification

- Reproduce the reported scrollbars and unwanted flips in a disposable local match before changing behavior. Check DOM scroll containers and card mount/animation transitions, not only screenshots. Add focused regressions for the identified root causes.
- Check chat with no messages and long messages; test keyboard expand/collapse, composer, and message-list scrolling. Verify one page scrollbar at desktop and mobile widths with no horizontal page overflow.
- Inspect two- and six-player matches at 390, 768, 1024, and 1440px, reduced motion, and an effective-width reflow check. Confirm no oval, no incidental viewer-hand flip, selected card face and Ribbon art, opponent privacy, and unchanged end-card focus behavior.
- Run tests, lint, typecheck, and production build. Document any browser checks that remain unverified. Do not rebuild/restart Docker or publish anything without explicit permission.
