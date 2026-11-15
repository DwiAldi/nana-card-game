import { expect, test } from "vitest";
import type { PublicGameState } from "@/types";
import { estimateServerNow, recordResponseTiming } from "./client-server-clock";

const state = () => ({ serverNow: 1000 } as PublicGameState);
test("first delayed response includes the full request duration, then monotonic elapsed time", () => {
  const room = state();
  recordResponseTiming(room, 10, 4010);
  expect(estimateServerNow(room, 4010)).toBe(5000);
  expect(estimateServerNow(room, 4510)).toBe(5500);
  expect(Object.keys(room)).toEqual(["serverNow"]);
});
test("fixtures use a fixed server timestamp and invalid arithmetic is ignored", () => {
  const room = state();
  expect(estimateServerNow(room, 99999)).toBe(1000);
  recordResponseTiming(room, NaN, Infinity);
  expect(estimateServerNow(room, 99999)).toBe(1000);
  recordResponseTiming(room, 20, 10);
  expect(estimateServerNow(room, 99999)).toBe(1000);
});
test("invalid timestamps and unsafe sums never establish a transport clock", () => {
  for (const serverNow of [-1, NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    const room = { serverNow } as PublicGameState;
    recordResponseTiming(room, 0, 100);
    expect(estimateServerNow(room, 100)).toBeUndefined();
  }
  const room = state(); recordResponseTiming(room, -10, 100);
  expect(estimateServerNow(room, 100)).toBe(1000);
  const overflow = { serverNow: Number.MAX_SAFE_INTEGER } as PublicGameState;
  recordResponseTiming(overflow, 0, 100);
  expect(estimateServerNow(overflow, 200)).toBe(Number.MAX_SAFE_INTEGER);
});
