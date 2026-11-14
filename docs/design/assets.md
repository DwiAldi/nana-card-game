# Generated NANA assets

## Felt table background

- **Use:** the multiplayer table, home, lobby, and approved Phase 4 results screen. The owner requested the same felt across these surfaces; panels retain opaque, readable backgrounds.
- **Generated:** 2026-11-14, `openai/gpt-image-2`.
- **Source draft:** `/tmp/opencode/nana-table-felt-draft.png` (1672 × 941 PNG, temporary local preview; not shipped).
- **Export:** `public/img/table/nana-felt.webp` (1672 × 941, ImageMagick WebP quality 82, approximately 164 KB).
- **Approval:** user selected the felt preview for the table. The live layout must still pass mobile, 200% zoom, and contrast checks before Phase 3 is complete.
- **Review:** top-down woven green texture, no text, cards, objects, icons, hard edges, or visible artifacts; central region is quieter than the edges. Decorative only: no image alternative is needed for a CSS background. A solid `--nana-night-felt` fallback remains.

### Generation prompt

> Create a production-quality BACKGROUND IMAGE ONLY for the central play surface of NANA, a friendly tabletop card game. Wide landscape 16:9, seamless-feeling top-down view of deep green woven card-table felt with a tactile, fine, realistic textile grain. Palette strictly within the existing brand colors: central felt #1D614B, darker edge tone #102F27, subtly varied green threads and low-frequency tonal variation; a very soft natural light pool near the center and restrained darker falloff towards the outer edges. The central 70% must remain calm and LOW CONTRAST so ivory cards, gold highlights and small white text are highly legible. Warm, inviting home game-night atmosphere, not casino luxury, not photorealistic poker props. No card objects, no people, no hands, no numbers, no words, no logos, no patterns, no borders, no tabletop frame, no vignette with hard rings, no bright hotspots, no gradients that look digitally banded. This is a continuous surface texture meant to sit behind live UI and crop responsively on phone and desktop. Use controlled tactile detail and rich color, never busy.
