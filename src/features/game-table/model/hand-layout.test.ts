import { expect, test } from "vitest";
import { layoutHand } from "./hand-layout";

test("fits ten cards in a compact row without covering either end", () => {
  const { positions, height } = layoutHand(10, 310, [0, 9]);
  expect(new Set(positions.map(card => card.top)).size).toBe(1);
  expect(positions[1].left - positions[0].left).toBeGreaterThanOrEqual(48);
  expect(positions[9].left + 44).toBeCloseTo(310);
  expect(height).toBeCloseTo(44 * 249 / 163);
});

test.each([100, 150, 195, 264, 310, 500])("keeps every card and protected control inside %ipx", width => {
  for (const count of [1, 5, 10]) {
    const protectedIndices = [0, 1, count - 2, count - 1];
    const { positions } = layoutHand(count, width, protectedIndices);
    expect(positions).toHaveLength(count);
    positions.forEach((position, i) => {
      expect(position.left).toBeGreaterThanOrEqual(0);
      expect(position.left + 44).toBeLessThanOrEqual(width + .001);
      if (!i) return;
      const previous = positions[i - 1];
      if (position.top === previous.top) {
        expect(position.left - previous.left).toBeGreaterThanOrEqual(protectedIndices.includes(i - 1) ? 48 : 22);
      } else {
        expect(position.top).toBeGreaterThanOrEqual(previous.top + 44 * 249 / 163 + 10);
        expect(position.left).toBe(0);
      }
    });
  }
});

test("wraps a narrow hand rather than clipping or shrinking its artwork", () => {
  const { positions, height } = layoutHand(10, 150, [0, 9]);
  expect(new Set(positions.map(card => card.top)).size).toBeGreaterThan(1);
  expect(height).toBeGreaterThan(100);
});

test("handles an empty or single-card hand", () => {
  expect(layoutHand(0, 310, [])).toEqual({ positions: [], height: 0 });
  expect(layoutHand(1, 100, [0])).toEqual({ positions: [{ left: 0, top: 0 }], height: 44 * 249 / 163 });
});
