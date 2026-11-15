import { expect, test } from "vitest";
import type { PublicGameState, PublicPlayer } from "@/types";
import { participatingPlayers, recoverySeatView, recoveryView } from "./recovery-view";

export const player = (id: string, extra: Partial<PublicPlayer> = {}): PublicPlayer => ({ id, name: id, seat: id === "host" ? 1 : 2, isHost: id === "host", isReady: false, isConnected: true, isWinner: false, isPlaying: false, hand: [], collection: [], ...extra });
export const room = (): PublicGameState => ({ gameId: "recovery", gameStage: "stage:in-game", gameSubStage: "sub:playing", viewerId: "host", timestamp: 1, serverNow: 1000, players: [player("host"), player("guest", { isConnected: false, graceEndsAt: 3000 })], publicCards: [], messages: [] });

test("statuses use only projected presence and estimated server time", () => {
  const state = room();
  expect(recoverySeatView(state.players[0], 1000).label).toBe("Connected");
  expect(recoverySeatView(state.players[1], 1000).label).toBe("Reconnecting 2s");
  expect(recoverySeatView(state.players[1], 3000).label).toBe("Disconnected");
  expect(recoverySeatView(player("g", { isConnected: false }), 999999).graceExpired).toBe(false);
});
test("only the connected human host manages nonhost disconnected seats after grace in permitted stages", () => {
  const state = room();
  expect(recoveryView(state, 1000).seats[0].canSubstitute).toBe(false);
  expect(recoveryView(state, 3000).seats[0]).toMatchObject({ canSubstitute: true, canRemove: false });
  state.gameStage = "stage:lobby";
  expect(recoveryView(state, 3000).seats[0]).toMatchObject({ canSubstitute: false, canRemove: true });
  state.gameStage = "stage:game-over";
  expect(recoveryView(state, 3000).seats[0]).toMatchObject({ canSubstitute: true, canRemove: true });
  state.viewerId = "guest";
  expect(recoveryView(state, 3000).canManage).toBe(false);
  state.viewerId = "host";
  state.players[0].recovery = { controller: "bot", controlRevision: 1, returnRequested: false, excluded: false };
  expect(recoveryView(state, 3000).canManage).toBe(false);
});
test("bot owner may request return once; outgoing seats stay in results but not participating counts", () => {
  const state = room(); state.viewerId = "guest";
  state.players[1].recovery = { controller: "bot", controlRevision: 2, returnRequested: false, excluded: false };
  expect(recoverySeatView(state.players[1], 3000).label).toBe("Bot");
  expect(recoveryView(state, 3000).canReturn).toBe(true);
  state.players[1].recovery.returnRequested = true;
  expect(recoverySeatView(state.players[1], 3000).label).toBe("Returning");
  expect(recoveryView(state, 3000).canReturn).toBe(false);
  state.players[1].recovery.excluded = true;
  expect(recoverySeatView(state.players[1], 3000).label).toBe("Leaving next round");
  expect(participatingPlayers(state)).toHaveLength(1);
  expect(state.players).toHaveLength(2);
});
