import { describe, expect, test } from "vitest";
import type { ServerState } from "@/types";
import { recoveryOf } from "@/lib/room-recovery";
import { applyGameAction, createGameState, type GameExecutionContext } from "../game-engine";
import { applyRecoveryAction, type RecoveryIntent } from "../recovery-actions";
import { toPublicState } from "../public-state";

const NOW = 61_000, HOST = "host", GUEST = "guest";
const room = (stage: ServerState["gameStage"] = "stage:in-game") => {
  let state = createGameState("recovery1", HOST, "Host", 1000);
  state = applyGameAction(state, { type: "join", name: "Guest" }, GUEST, 1000);
  state.gameStage = stage; state.gameSubStage = "sub:playing"; state.revision = 8;
  state.players[0].lastSeenAt = NOW;
  state.players[1].hand = [{ id: "private", number: 7, isRevealed: false }];
  state.players[1].collection = [{ id: "collected", number: 4, isRevealed: true }];
  state.players[1].wins = 3; state.players[1].isPlaying = true;
  state.publicCards = [{ id: "public", number: 2, isRevealed: false }];
  state.botDueAt = NOW + 1000;
  return state;
};
const expected = (state: ServerState, id = HOST) => ({ roundNumber: state.roundNumber ?? 1, controlRevision: recoveryOf(state.players.find(p => p.id === id)!).controlRevision });
const targetIntent = (state: ServerState, type: "substitute-bot" | "remove-seat" = "substitute-bot"): Exclude<RecoveryIntent, { type: "request-control" }> => ({ type, targetPlayerId: GUEST, targetControlRevision: recoveryOf(state.players[1]).controlRevision });
const run = (state: ServerState, intent: RecoveryIntent = targetIntent(state), actor = HOST, now = NOW) => applyRecoveryAction(state, intent, actor, expected(state, actor === "foreign" ? HOST : actor), now);
const denied = (state: ServerState, action: () => unknown, message?: RegExp) => {
  const before = structuredClone(state);
  if (message) expect(action).toThrow(message); else expect(action).toThrow();
  expect(state).toEqual(before);
};

describe("guarded recovery intents", () => {
  test("exact grace boundary substitutes the controller, preserving the seat and source", () => {
    const state = room(), before = structuredClone(state);
    denied(state, () => run(state, targetIntent(state), HOST, NOW - 1));
    const next = run(state);
    expect(next.players[1]).toEqual({ ...state.players[1], recovery: { controller: "bot", controlRevision: 9, returnRequested: false, excluded: false } });
    expect(next.revision).toBe(8); expect(next.botDueAt).toBeUndefined(); expect(state).toEqual(before);
    expect(next).not.toHaveProperty("history");
  });
  test("changing a nonactive controller keeps the due time", () => {
    const state = room(); state.players[1].isPlaying = false;
    expect(run(state).botDueAt).toBe(state.botDueAt);
  });
  test.each(["guest", "foreign"])("%s cannot manage another seat", actor => {
    const state = room(); denied(state, () => run(state, targetIntent(state), actor));
  });
  test.each(["connected", "bot", "host", "excluded", "lobby", "unknown-stage", "disconnected-host", "bot-host", "absent-target"])("rejects %s targets/authority immutably", kind => {
    const state = room();
    let intent: RecoveryIntent = targetIntent(state);
    if (kind === "connected") state.players[1].lastSeenAt = NOW;
    if (kind === "bot") state.players[1].recovery!.controller = "bot";
    if (kind === "host") intent = { ...intent, targetPlayerId: HOST, targetControlRevision: 0 };
    if (kind === "excluded") state.players[1].recovery!.excluded = true;
    if (kind === "lobby") state.gameStage = "stage:lobby";
    if (kind === "unknown-stage") state.gameStage = "stage:unknown";
    if (kind === "disconnected-host") state.players[0].lastSeenAt = 1000;
    if (kind === "bot-host") state.players[0].recovery!.controller = "bot";
    if (kind === "absent-target") intent = { ...intent, targetPlayerId: "missing" };
    denied(state, () => run(state, intent));
  });
  test.each(["round", "actor", "target", "overflow"])("rejects stale/invalid %s preconditions", kind => {
    const state = room(), precondition = expected(state);
    let intent = targetIntent(state);
    if (kind === "round") precondition.roundNumber++;
    if (kind === "actor") precondition.controlRevision++;
    if (kind === "target") intent = { ...intent, targetControlRevision: 50 };
    if (kind === "overflow") state.revision = Number.MAX_SAFE_INTEGER;
    denied(state, () => applyRecoveryAction(state, intent, HOST, precondition, NOW));
  });
  test("duplicate substitution is rejected", () => {
    const state = room(), intent = targetIntent(state), next = run(state, intent);
    denied(next, () => run(next, intent));
  });
  test.each(["safe", "revealed", "settling", "results"])("owner handback at %s boundary", boundary => {
    const state = run(room()); state.revision = 9; state.players[1].lastSeenAt = NOW; state.players[1].rematchReady = true; state.botDueAt = NOW + 1000;
    if (boundary === "revealed") state.publicCards![0].isRevealed = true;
    if (boundary === "settling") state.gameSubStage = "sub:settling";
    if (boundary === "results") state.gameStage = "stage:game-over";
    const next = run(state, { type: "request-control" }, GUEST);
    const safe = boundary === "safe" || boundary === "results";
    expect(next.players[1].recovery).toMatchObject({ controller: safe ? "human" : "bot", returnRequested: !safe, controlRevision: safe ? 10 : 9 });
    expect(next.players[1].hand).toEqual(state.players[1].hand);
    expect(next.players[1].rematchReady).toBe(!safe);
    if (safe) expect(next.botDueAt).toBeUndefined(); else expect(next.botDueAt).toBe(state.botDueAt);
  });
  test("handback belongs only to a present nonexcluded bot owner and validates old tokens first", () => {
    const state = room();
    denied(state, () => run(state, { type: "request-control" }, HOST));
    denied(state, () => run(state, { type: "request-control" }, "foreign"));
    const bot = run(state); bot.players[1].lastSeenAt = NOW; bot.players[1].recovery!.returnRequested = true; bot.revision = 10;
    denied(bot, () => applyRecoveryAction(bot, { type: "request-control" }, GUEST, { roundNumber: 1, controlRevision: 0 }, NOW));
    bot.players[1].recovery!.excluded = true;
    denied(bot, () => run(bot, { type: "request-control" }, GUEST));
  });
  test("active removal is denied; lobby removal/rejoin uses the vacant seat and new membership token", () => {
    const state = room(); denied(state, () => run(state, targetIntent(state, "remove-seat")));
    state.gameStage = "stage:lobby";
    const third = { ...structuredClone(state.players[1]), id: "third", seat: 3 };
    state.players.push(third);
    const oldContext: GameExecutionContext = { kind: "human", ...expected(state, GUEST) };
    const removed = run(state, targetIntent(state, "remove-seat")); removed.revision = 9;
    const rejoined = applyGameAction(removed, { type: "join", name: "Again" }, GUEST, NOW);
    expect(rejoined.players.map(p => p.seat)).toEqual([1, 3, 2]);
    expect(rejoined.players[2].recovery!.controlRevision).toBe(10);
    denied(rejoined, () => applyGameAction(rejoined, { type: "ready", timerRevision: 0, isReady: true }, GUEST, NOW, undefined, oldContext));
  });
  test("result removal excludes without rescoring or deleting winner data", () => {
    const state = room("stage:game-over"); state.players[1].isWinner = true; state.players[1].isReady = true; state.players[1].rematchReady = true;
    state.roundResult = { roundNumber: 1, winnerId: GUEST, reason: "sevens" };
    const next = run(state, targetIntent(state, "remove-seat"));
    expect(next.players[1]).toEqual({ ...state.players[1], isReady: false, rematchReady: false, recovery: { ...state.players[1].recovery, excluded: true, returnRequested: false, controlRevision: 9 } });
    expect(next.roundResult).toEqual(state.roundResult);
    denied(next, () => run(next, targetIntent(next, "remove-seat")));
    denied(next, () => applyGameAction(next, { type: "rematch-ready", timerRevision: 0, roundNumber: 1, isReady: true }, GUEST, NOW));
  });
  test.each(["guest", "foreign", "connected", "host", "stale", "grace", "unknown-stage"])("removal rejects %s immutably", kind => {
    const state = room("stage:lobby"); let intent = targetIntent(state, "remove-seat");
    if (kind === "connected") state.players[1].lastSeenAt = NOW;
    if (kind === "host") intent = { ...intent, targetPlayerId: HOST, targetControlRevision: 0 };
    if (kind === "stale") intent.targetControlRevision++;
    if (kind === "unknown-stage") state.gameStage = "stage:unknown";
    denied(state, () => run(state, intent, kind === "guest" || kind === "foreign" ? kind : HOST, kind === "grace" ? NOW - 1 : NOW));
  });
  test("initial join token uses the next room revision and rejects overflow", () => {
    const state = createGameState("recovery1", HOST, "Host", NOW);
    state.revision = 100;
    expect(applyGameAction(state, { type: "join", name: "Guest" }, GUEST, NOW).players[1].recovery!.controlRevision).toBe(101);
    state.revision = Number.MAX_SAFE_INTEGER;
    denied(state, () => applyGameAction(state, { type: "join", name: "Guest" }, GUEST, NOW));
  });
  test("recovery transitions add no history or opponent private values to the projection", () => {
    const bot = run(room()); bot.revision = 9; bot.players[1].lastSeenAt = NOW;
    const returned = run(bot, { type: "request-control" }, GUEST);
    const results = room("stage:game-over");
    const excluded = run(results, targetIntent(results, "remove-seat"));
    for (const state of [bot, returned, excluded]) {
      const view = toPublicState(state, HOST, NOW);
      expect(view.players[1].hand).toEqual([{ id: "private", isRevealed: false }]);
      expect(view).not.toHaveProperty("history"); expect(view).not.toHaveProperty("botDueAt");
      expect(view).not.toHaveProperty("cardDeck");
    }
  });
});

describe("engine execution authority", () => {
  test("host management uses the reconciled host rather than its old member object", () => {
    const state = room("stage:lobby"); state.players[0].lastSeenAt = 1000; state.players[1].lastSeenAt = NOW; state.players[1].isReady = true;
    denied(state, () => applyGameAction(state, { type: "start", timerRevision: 0 }, HOST, NOW));
    state.players[0].isReady = true;
    // The new host is recognized, but the absent former host still blocks the deal.
    denied(state, () => applyGameAction(state, { type: "start", timerRevision: 0 }, GUEST, NOW), /disconnected/);
  });
  test("explicit stale round and bot authority on a human seat cannot reveal", () => {
    const state = room();
    for (const context of [{ kind: "human", roundNumber: 2, controlRevision: 1 }, { kind: "bot", ...expected(state, GUEST) }] as const) {
      denied(state, () => applyGameAction(state, { type: "reveal-public", cardId: "public" }, GUEST, NOW, undefined, context));
    }
  });
  test("only trusted bot contexts reveal for a bot; its owner may chat, not ready or start", () => {
    const bot = run(room()); const context: GameExecutionContext = { kind: "bot", ...expected(bot, GUEST) };
    denied(bot, () => applyGameAction(bot, { type: "reveal-public", cardId: "public" }, GUEST, NOW));
    expect(applyGameAction(bot, { type: "reveal-public", cardId: "public" }, GUEST, NOW, undefined, context).publicCards![0].isRevealed).toBe(true);
    expect(applyGameAction(bot, { type: "chat", message: "hello" }, GUEST, NOW).messages[0].content).toBe("hello");
    for (const action of [{ type: "ready", timerRevision: 0, isReady: true }, { type: "start", timerRevision: 0 }, { type: "rematch-ready", timerRevision: 0, roundNumber: 1, isReady: true }, { type: "rematch-start", timerRevision: 0, roundNumber: 1 }] as const) {
      denied(bot, () => applyGameAction(bot, action, GUEST, NOW));
    }
    denied(bot, () => applyGameAction(bot, { type: "chat", message: "bot chat" }, GUEST, NOW, undefined, context));
  });
  test("stale human and bot actions cannot cross a handback, even on the owner's turn", () => {
    const state = room(), human: GameExecutionContext = { kind: "human", ...expected(state, GUEST) };
    const bot = run(state); bot.players[1].lastSeenAt = NOW; bot.revision = 9;
    const botContext: GameExecutionContext = { kind: "bot", ...expected(bot, GUEST) };
    const returned = run(bot, { type: "request-control" }, GUEST);
    for (const context of [human, botContext]) denied(returned, () => applyGameAction(returned, { type: "reveal-public", cardId: "public" }, GUEST, NOW, undefined, context));
    expect(applyGameAction(returned, { type: "reveal-public", cardId: "public" }, GUEST, NOW).publicCards![0].isRevealed).toBe(true);
  });
});
