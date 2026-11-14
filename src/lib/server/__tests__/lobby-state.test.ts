import { describe, expect, it } from "vitest";
import { createGameState } from "../game-engine";
import { isConnected, startBlocker } from "../lobby-state";

const host = "a".repeat(32);
const guestId = "b".repeat(32);

function lobby(now = 1000) {
  const state = createGameState("room1234", host, "Host", now);
  state.players.push({
    id: guestId,
    name: "Guest",
    seat: 2,
    hand: [],
    collection: [],
    isReady: false,
    lastSeenAt: now,
  });
  return state;
}

describe("lobby presence and start gate", () => {
  it("treats an old player record as disconnected and applies a 15-second boundary", () => {
    expect(isConnected({}, 1000)).toBe(false);
    expect(isConnected({ lastSeenAt: 1000 }, 15999)).toBe(true);
    expect(isConnected({ lastSeenAt: 1000 }, 16000)).toBe(false);
  });

  it("explains the missing guest, disconnected guest and unready guest", () => {
    const state = lobby();
    expect(startBlocker({ ...state, players: [state.players[0]] }, 1000))
      .toBe("Waiting for at least one guest.");
    expect(startBlocker(state, 1000)).toBe("Waiting for Guest to ready up.");
    state.players[1].isReady = true;
    expect(startBlocker(state, 16000)).toBe("Guest is disconnected.");
    expect(startBlocker(state, 15999)).toBeNull();
  });
});
