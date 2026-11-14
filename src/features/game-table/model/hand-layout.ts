const CARD_WIDTH = 44;
const CARD_HEIGHT = CARD_WIDTH * 249 / 163;
const MIN_STRIP = 22;
const FULL_ADVANCE = CARD_WIDTH + 4;
const ROW_GAP = 10;

/** Presentation only: card order/identity and hidden values never change. */
export function layoutHand(count: number, width: number, protectedIndices: number[]) {
  const protectedCards = new Set([0, count - 1, ...protectedIndices]);
  const positions: { left: number; top: number }[] = [];
  let start = 0;
  let row = 0;
  while (start < count) {
    let end = start;
    let minimumWidth = CARD_WIDTH;
    while (end + 1 < count) {
      const advance = protectedCards.has(end) ? FULL_ADVANCE : MIN_STRIP;
      if (minimumWidth + advance > width) break;
      minimumWidth += advance;
      end++;
    }
    let flexible = 0;
    for (let i = start; i < end; i++) if (!protectedCards.has(i)) flexible++;
    const extra = flexible ? Math.min(FULL_ADVANCE - MIN_STRIP, Math.max(0, width - minimumWidth) / flexible) : 0;
    let left = 0;
    for (let i = start; i <= end; i++) {
      positions.push({ left, top: row * (CARD_HEIGHT + ROW_GAP) });
      left += protectedCards.has(i) ? FULL_ADVANCE : MIN_STRIP + extra;
    }
    start = end + 1;
    row++;
  }
  return { positions, height: row ? row * CARD_HEIGHT + (row - 1) * ROW_GAP : 0 };
}
