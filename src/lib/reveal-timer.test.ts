import { describe, expect, it } from "vitest";
import { REVEAL_TIMER_SECONDS, isRevealTimerSeconds, timerSecondsOf, timerRevisionOf, timerDeadline } from "./reveal-timer";

describe("time per reveal contract", () => {
  it("accepts exactly the approved numeric enum", () => {
    expect(REVEAL_TIMER_SECONDS).toEqual([0, 30, 60, 90]);
    for (const value of REVEAL_TIMER_SECONDS) expect(isRevealTimerSeconds(value)).toBe(true);
    for (const value of [1, 29, 120, -1, 30.5, "30", null, undefined, NaN, Infinity]) expect(isRevealTimerSeconds(value)).toBe(false);
  });
  it("reads legacy Off without materializing configuration", () => {
    const legacy = {};
    expect(timerSecondsOf(legacy)).toBe(0);
    expect(timerRevisionOf(legacy)).toBe(0);
    expect(legacy).toEqual({});
  });
  it("checks arithmetic before adding the budget", () => {
    expect(timerDeadline(1000, 0)).toBeUndefined();
    expect(timerDeadline(1000, 30)).toBe(31000);
    expect(timerDeadline(Number.MAX_SAFE_INTEGER - 90000, 90)).toBe(Number.MAX_SAFE_INTEGER);
    for (const now of [-1, 0.5, Infinity, Number.MAX_SAFE_INTEGER - 29999]) expect(() => timerDeadline(now, 30)).toThrow(RangeError);
    expect(() => timerDeadline(0, 1 as 30)).toThrow();
  });
});
