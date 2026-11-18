import { describe, expect, test } from "vitest";
import type { Card } from "@/types";
import { winningReason } from "@/lib/round-result";
import { isPlayerWin } from "@/lib/game-helper";
import { applyGameAction, createGameState, settleIfOverdue, SETTLE_DELAY_MS } from "../game-engine";
import { normalizeGameState } from "../game-repository";
import { toPublicState } from "../public-state";
import { parseActionInput } from "../validation";

const HOST = "aa".repeat(16), GUEST = "bb".repeat(16), NOW = 1000;
let nextCard = 0;
const card = (number: number, isRevealed = false): Card => ({ id: (++nextCard).toString(16).padStart(24, "0"), number, isRevealed });
const deps = { generateCardId: () => card(1).id, shuffle: <T,>(items: T[]) => items };
const triplet = (number: number) => Array.from({ length: 3 }, () => card(number, true));
const settling = (previous: number[] = [], last = 7) => {
  let state = createGameState("phasefour1", HOST, "Host", NOW);
  state = applyGameAction(state, { type: "join", name: "Guest" }, GUEST, NOW);
  state = applyGameAction(state, { type: "ready", timerRevision: 0, isReady: true }, GUEST, NOW);
  state = applyGameAction(state, { type: "start", timerRevision: 0 }, HOST, NOW, deps);
  state.players[0].wins = 2;
  state.players[0].collection = previous.flatMap(triplet);
  state.players[0].hand = [card(10)];
  state.players[1].hand = [card(12)];
  state.publicCards = [...triplet(last), card(11)];
  state.gameSubStage = "sub:settling";
  return state;
};
const finish = (previous: number[] = [], last = 7) => settleIfOverdue(settling(previous, last), GUEST, NOW + SETTLE_DELAY_MS + 1);
const vote = (state: ReturnType<typeof finish>, id: string, isReady = true) => applyGameAction(state, { type: "rematch-ready", timerRevision: 0, roundNumber: 1, isReady }, id, NOW + 3000, deps);

describe("round results", () => {
  test("winning explanations preserve the existing rule decisions", () => {
    for (let first = 1; first <= 12; first++) {
      for (let second = first + 1; second <= 12; second++) {
        const collection = [...triplet(first), ...triplet(second)];
        expect(Boolean(winningReason(collection))).toBe(Boolean(isPlayerWin({ id: HOST, name: "Host", seat: 1, hand: [], collection })));
      }
    }
  });
  test.each([
    { previous: [], last: 7, reason: "sevens" },
    { previous: [1, 4], last: 9, reason: "three-sets" },
    { previous: [1], last: 6, reason: "sum-seven" },
    { previous: [2], last: 5, reason: "sum-seven" },
    { previous: [3], last: 4, reason: "sum-seven" },
  ])("scores $reason once and retains its current-round reason", ({ previous, last, reason }) => {
    const state = finish(previous, last);
    expect(state.gameStage).toBe("stage:game-over");
    expect(state.roundResult).toEqual({ roundNumber: 1, winnerId: HOST, reason });
    expect(state.players[0].wins).toBe(3);
    expect(state.players.every(player => player.rematchReady === false)).toBe(true);
    expect(settleIfOverdue(state, HOST, NOW + 4000)).toEqual(state);
    expect(normalizeGameState(state)).toEqual(state);
    expect(toPublicState(state, GUEST).roundResult).toEqual(state.roundResult);
    expect(state).not.toHaveProperty("history");
  });

  test("a non-winning collection does not create a result or award wins", () => {
    const state = settleIfOverdue(settling([], 4), HOST, NOW + SETTLE_DELAY_MS + 1);
    expect(state.gameStage).toBe("stage:in-game");
    expect(state.roundResult).toBeUndefined();
    expect(state.players[0].wins).toBe(2);
    expect(winningReason(triplet(3))).toBeNull();
  });

  test("a valid legacy game-over room scores only its current round once", () => {
    const state = finish();
    delete state.roundResult;
    delete state.roundNumber;
    for (const player of state.players) delete player.wins;
    const initialized = settleIfOverdue(state, GUEST, NOW + 5000);
    expect(initialized.roundResult).toMatchObject({ roundNumber: 1, reason: "sevens" });
    expect(initialized.players[0].wins).toBe(1);
    expect(settleIfOverdue(initialized, GUEST, NOW + 6000)).toEqual(initialized);
    expect(state.players[0].wins).toBeUndefined();
  });

  test("result projection exposes public collections, not concealed hand values or arbitrary metadata", () => {
    const state = finish([1, 4], 9);
    Object.assign(state.roundResult!, { hiddenHand: [8], token: "secret" });
    const result = toPublicState(state, GUEST);
    expect(result.players[0].hand[0]).toEqual({ id: state.players[0].hand[0].id, isRevealed: false });
    expect(result.players[0].collection).toHaveLength(9);
    expect(JSON.stringify(result.roundResult)).not.toMatch(/hiddenHand|secret|token/);
    expect(result).not.toHaveProperty("history");
  });

  test("storage rejects malformed scores, rounds, votes, and result metadata", () => {
    const state = finish();
    for (const changes of [{ wins: -1 }, { wins: 0.5 }, { wins: Number.MAX_SAFE_INTEGER + 1 }, { rematchReady: "yes" }]) {
      expect(normalizeGameState({ ...state, players: [{ ...state.players[0], ...changes }, state.players[1]] })).toBeNull();
    }
    for (const roundResult of [{ ...state.roundResult, reason: "invented" }, { ...state.roundResult, roundNumber: 2 }, { ...state.roundResult, winnerId: "ff".repeat(16) }, { ...state.roundResult, token: "secret" }]) {
      expect(normalizeGameState({ ...state, roundResult })).toBeNull();
    }
    expect(normalizeGameState({ ...state, roundNumber: 0 })).toBeNull();
    expect(normalizeGameState({ ...state, roundResult: { ...state.roundResult, reason: { toString: () => "sevens" } } })).toBeNull();
  });

  test("a saturated win counter rejects the transition without altering the input", () => {
    const state = settling(); state.players[0].wins = Number.MAX_SAFE_INTEGER;
    const before = JSON.stringify(state);
    expect(() => settleIfOverdue(state, HOST, NOW + SETTLE_DELAY_MS + 1)).toThrow(/counter/);
    expect(JSON.stringify(state)).toBe(before);
  });
});

describe("rematch consent", () => {
  test("bots auto-ready but the connected human host must explicitly consent", () => {
    let state = finish(); state.players[1].recovery!.controller = "bot"; state.players[1].lastSeenAt = 0;
    expect(() => applyGameAction(state, { type: "rematch-start", timerRevision: 0, roundNumber: 1 }, HOST, NOW + 3000, deps)).toThrow(/ready/);
    state = vote(state, HOST);
    const next = applyGameAction(state, { type: "rematch-start", timerRevision: 0, roundNumber: 1 }, HOST, NOW + 3000, deps);
    expect(next.roundNumber).toBe(2); expect(next.players[1].recovery!.controller).toBe("bot");
  });
  test("pending returns resolve before readiness gates and clear their previous vote", () => {
    const state = vote(vote(finish(), HOST), GUEST);
    state.players[1].recovery = { controller: "bot", controlRevision: 4, returnRequested: true, excluded: false };
    const before = structuredClone(state);
    expect(() => applyGameAction(state, { type: "rematch-start", timerRevision: 0, roundNumber: 1 }, HOST, NOW + 3000, deps)).toThrow(/ready/);
    expect(state).toEqual(before);
  });
  test.each([1, 2, 6])("fresh deal supports exactly %i participating seats after exclusions", count => {
    const state = vote(finish(), HOST);
    state.players[1].recovery!.excluded = count !== 6;
    if (count === 6) state.players[1].recovery!.controller = "bot";
    state.players[1].wins = 5; state.players[1].isWinner = true;
    state.players[0].isWinner = false;
    state.roundResult = { roundNumber: 1, winnerId: GUEST, reason: "sevens" };
    for (let seat = 3; seat < (count === 6 ? 7 : count + 2); seat++) state.players.push({ ...structuredClone(state.players[0]), id: `player-${seat}`, seat, isHost: false, isWinner: false, recovery: { controller: "bot", controlRevision: 0, excluded: false, returnRequested: false }, rematchReady: false });
    const before = structuredClone(state); let generated = 0;
    const counted = { ...deps, generateCardId: () => { generated++; return card(1).id; } };
    const start = () => applyGameAction(state, { type: "rematch-start", timerRevision: 0, roundNumber: 1 }, HOST, NOW + 3000, counted);
    if (count === 1) { expect(start).toThrow(/two|2/); expect(generated).toBe(0); }
    else {
      const next = start();
      expect(next.players).toHaveLength(count); expect(next.players.map(p => p.seat)).toEqual(count === 6 ? [1, 2, 3, 4, 5, 6] : [1, ...Array.from({ length: count - 1 }, (_, i) => i + 3)]);
      expect(next.players[0].wins).toBe(state.players[0].wins); expect(next.messages).toEqual(state.messages);
      expect(next.roundResult).toBeUndefined(); expect(next.roundNumber).toBe(2);
      expect(generated).toBe(next.players.flatMap(p => p.hand).length + next.publicCards!.length);
      expect(() => applyGameAction(next, { type: "rematch-start", timerRevision: 0, roundNumber: 1 }, HOST, NOW + 3000, counted)).toThrow();
      expect(generated).toBe(next.players.flatMap(p => p.hand).length + next.publicCards!.length);
      expect(next).not.toHaveProperty("history");
    }
    expect(state).toEqual(before); expect(state.players[1].wins).toBe(5);
  });
  test("both players vote, only the host deals, and the next round preserves identity and wins", () => {
    let state = finish([1, 4], 9);
    state.messages = [{ playerName: "Guest", content: "Again?", timestamp: NOW }];
    const oldIds = new Set([...state.players.flatMap(player => [...player.hand, ...player.collection]), ...state.publicCards!].map(card => card.id));
    expect(() => applyGameAction(state, { type: "rematch-start", timerRevision: 0, roundNumber: 1 }, HOST, NOW + 3000, deps)).toThrow();
    state = vote(state, HOST);
    expect(state.players[0].rematchReady).toBe(true);
    expect(state.players[1].rematchReady).toBe(false);
    state = vote(state, GUEST);
    expect(() => applyGameAction(state, { type: "rematch-start", timerRevision: 0, roundNumber: 1 }, GUEST, NOW + 3000, deps)).toThrow();
    const next = applyGameAction(state, { type: "rematch-start", timerRevision: 0, roundNumber: 1 }, HOST, NOW + 3000, deps);
    expect(next.gameId).toBe(state.gameId);
    expect(next.roundNumber).toBe(2);
    expect(next.gameStage).toBe("stage:in-game");
    expect(next.roundResult).toBeUndefined();
    expect(next.players.map(player => [player.id, player.name, player.seat, player.isHost, player.wins])).toEqual(state.players.map(player => [player.id, player.name, player.seat, player.isHost, player.wins]));
    expect(next.players.every(player => player.collection.length === 0 && !player.isWinner && !player.rematchReady && !player.isReady)).toBe(true);
    expect(next.players.map(player => player.isPlaying)).toEqual([true, false]);
    expect(next.players.map(player => player.hand.length)).toEqual([10, 10]);
    expect(next.players.flatMap(player => player.hand).every(card => !card.isRevealed && !oldIds.has(card.id))).toBe(true);
    expect(next.messages).toEqual(state.messages);
    expect(next).not.toHaveProperty("history");
    expect(state.gameStage).toBe("stage:game-over");
  });

  test("unready, disconnected, stale-round, wrong-phase, and foreign-member requests cannot deal", () => {
    let state = vote(vote(finish(), HOST), GUEST);
    state = vote(state, GUEST, false);
    const before = JSON.stringify(state);
    expect(() => applyGameAction(state, { type: "rematch-start", timerRevision: 0, roundNumber: 1 }, HOST, NOW + 3000, deps)).toThrow();
    expect(JSON.stringify(state)).toBe(before);
    state = vote(state, GUEST);
    state.players[1].lastSeenAt = 0;
    state.players[0].lastSeenAt = NOW + 30000;
    expect(() => applyGameAction(state, { type: "rematch-start", timerRevision: 0, roundNumber: 1 }, HOST, NOW + 30000, deps)).toThrow(/disconnected/);
    expect(() => applyGameAction(state, { type: "rematch-ready", timerRevision: 0, roundNumber: 2, isReady: true }, HOST, NOW + 3000)).toThrow();
    expect(() => applyGameAction(state, { type: "rematch-ready", timerRevision: 0, roundNumber: 1, isReady: true }, "ff".repeat(16), NOW + 3000)).toThrow();
    const playing = settling();
    expect(() => applyGameAction(playing, { type: "rematch-ready", timerRevision: 0, roundNumber: 1, isReady: true }, HOST, NOW)).toThrow();
    expect(() => applyGameAction(playing, { type: "rematch-start", timerRevision: 0, roundNumber: 1 }, HOST, NOW)).toThrow();
  });

  test("strict input permits only current-round rematch intent, never client scores", () => {
    expect(parseActionInput({ action: "rematch-ready", roomId: "phasefour1", roundNumber: 1, controlRevision: 0, timerRevision: 0, isReady: true })).toEqual({ action: "rematch-ready", roomId: "phasefour1", roundNumber: 1, controlRevision: 0, timerRevision: 0, isReady: true });
    expect(parseActionInput({ action: "rematch-start", roomId: "phasefour1", roundNumber: 1, controlRevision: 0, timerRevision: 0 })).toEqual({ action: "rematch-start", roomId: "phasefour1", roundNumber: 1, controlRevision: 0, timerRevision: 0 });
    for (const roundNumber of [0, -1, 1.5, "1", Number.MAX_SAFE_INTEGER + 1]) expect(() => parseActionInput({ action: "rematch-start", roomId: "phasefour1", roundNumber, controlRevision: 0, timerRevision: 0 })).toThrow();
    expect(() => parseActionInput({ action: "rematch-ready", roomId: "phasefour1", roundNumber: 1, controlRevision: 0, timerRevision: 0, isReady: true, wins: 99 })).toThrow();
  });
});
