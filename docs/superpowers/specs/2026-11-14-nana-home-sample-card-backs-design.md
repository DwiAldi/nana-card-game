# NANA Home Sample Card Backs

## Goal

Replace the five plain-star backs in the home-screen sample fan with the same NANA back artwork used by real game cards: `public/img/nana/card_back.png`.

## Scope and behavior

- Change only the home sample fan (`src/features/home/HomeScreen.tsx` and its CSS module). Do not change game-table cards, card artwork, the lobby, or server state.
- Each unrevealed sample card shows the existing NANA back image, sized to fit the card without cropping the logo or its ivory edge. Keep the fan layout, native buttons, optional click/keyboard flips, accessible labels and pressed state, and reduced-motion behavior.
- When flipped, the card displays its current ivory numbered face; flipping it again restores the NANA back. The back image is decorative within an already labeled button and must not repeat the accessible name.
- Keep the card dimensions and desktop/mobile layout stable; no additional image request or generated asset is needed.

## Verification

Extend the home component test to assert the back artwork appears on unrevealed cards and disappears for a revealed card, then returns when toggled. Run focused tests, lint, typecheck, and build. Inspect the home fan visually at desktop and mobile widths if the local app is available.
