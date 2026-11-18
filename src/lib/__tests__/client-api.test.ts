import { afterEach, describe, expect, it, vi } from "vitest";
import { gameApi, GameApiError } from "../client-api";
import { estimateServerNow } from "../client-server-clock";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("client game API", () => {
  it("serializes explicit timer consent and optional reveal choice without smuggling fields", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ gameId: "room1234" }));
    vi.stubGlobal("fetch", fetchMock);
    const expected = { roundNumber: 2, controlRevision: 4, timerRevision: 7, choiceId: "a".repeat(24), actorId: "forged", expiresAt: 99 };
    await gameApi.setRevealTimer("room1234", 30, expected);
    await gameApi.ready("room1234", true, expected);
    await gameApi.start("room1234", expected);
    await gameApi.rematchReady("room1234", true, expected);
    await gameApi.startRematch("room1234", expected);
    await gameApi.revealPublic("room1234", "b".repeat(24), expected);
    await gameApi.revealPlayer("room1234", "c".repeat(32), "min", expected);
    const bodies = fetchMock.mock.calls.map(call => JSON.parse(call[1].body));
    expect(bodies[0]).toEqual({ action: "set-reveal-timer", roomId: "room1234", seconds: 30, roundNumber: 2, controlRevision: 4, timerRevision: 7 });
    for (const body of bodies) { expect(body.timerRevision).toBe(7); expect(body).not.toHaveProperty("actorId"); expect(body).not.toHaveProperty("expiresAt"); }
    for (const body of bodies.slice(0, 5)) expect(body).not.toHaveProperty("choiceId");
    for (const body of bodies.slice(5)) expect(body.choiceId).toBe(expected.choiceId);
  });
  it.each(["host", "join", "action", "poll"])("records full fetch and JSON parse time for %s", async lane => {
    let time = 100;
    vi.spyOn(performance, "now").mockImplementation(() => time);
    vi.stubGlobal("fetch", vi.fn(async () => {
      time = 1100;
      return { ok: true, json: async () => { time = 4100; return { serverNow: 1000 }; } };
    }));
    const expected = { roundNumber: 1, controlRevision: 0 };
    const state = await (lane === "host" ? gameApi.host("Host") : lane === "join" ? gameApi.join("r", "Guest") : lane === "poll" ? gameApi.poll("r") : gameApi.react("r", "nice", expected));
    expect(estimateServerNow(state)).toBe(5000);
    time = 4200; expect(estimateServerNow(state)).toBe(5100);
  });
  it("serializes reactions with only explicit displayed control tokens", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ gameId: "room1234" }));
    vi.stubGlobal("fetch", fetchMock);
    await gameApi.react("room1234", "love", { roundNumber: 2, controlRevision: 4, playerId: "forged", kind: "wow", caption: "injected", expiresAt: 99 } as Parameters<typeof gameApi.react>[2]);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ action: "react", roomId: "room1234", kind: "love", roundNumber: 2, controlRevision: 4 });
    fetchMock.mockResolvedValue(Response.json({ error: "Wait", retryAfterSeconds: 2 }, { status: 429, headers: { "retry-after": "2" } }));
    await expect(gameApi.react("room1234", "nice", { roundNumber: 2, controlRevision: 4 })).rejects.toMatchObject({ status: 429, retryAfterSeconds: 2 });
  });
  it("sends displayed control and recovery target tokens and parses terminal codes", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ gameId: "room1234" }));
    vi.stubGlobal("fetch", fetchMock);
    const expected = { roundNumber: 4, controlRevision: 9, timerRevision: 0 };
    await gameApi.start("room1234", expected);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ action: "start", roomId: "room1234", ...expected });
    await gameApi.substituteBot("room1234", "a".repeat(32), 7, expected);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ action: "substitute-bot", roomId: "room1234", targetPlayerId: "a".repeat(32), targetControlRevision: 7, roundNumber: 4, controlRevision: 9 });
    fetchMock.mockResolvedValue(Response.json({ error: "You are no longer seated in this room.", code: "ROOM_SEAT_UNAVAILABLE" }, { status: 403 }));
    await expect(gameApi.requestControl("room1234", expected)).rejects.toMatchObject({ status: 403, code: "ROOM_SEAT_UNAVAILABLE" });
  });
  it("sends same-origin JSON without a client identity", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ gameId: "roomabc123", viewerId: "viewer" }));
    vi.stubGlobal("fetch", fetchMock);
    await gameApi.host("Host");
    expect(fetchMock).toHaveBeenCalledWith("/api/action", expect.objectContaining({
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "host", name: "Host" }),
    }));
    expect(fetchMock.mock.calls[0][1].body).not.toContain("playerId");
  });

  it("returns typed retry information from a 429 without retrying", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json(
      { error: "Slow down", retryAfterSeconds: 9 },
      { status: 429, headers: { "retry-after": "9" } },
    ));
    vi.stubGlobal("fetch", fetchMock);
    await expect(gameApi.poll("roomabc123")).rejects.toMatchObject({
      name: "GameApiError",
      status: 429,
      retryAfterSeconds: 9,
      message: "Slow down",
    } satisfies Partial<GameApiError>);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("uses the secure payload contract for every action and poll", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ gameId: "roomabc123", viewerId: "viewer" }));
    vi.stubGlobal("fetch", fetchMock);
    await gameApi.join("roomabc123", "Guest");
    const expected = { roundNumber: 1, controlRevision: 0, timerRevision: 0 };
    await gameApi.start("roomabc123", expected);
    await gameApi.revealPublic("roomabc123", "1".repeat(24), expected);
    await gameApi.revealPlayer("roomabc123", "a".repeat(32), "min", expected);
    await gameApi.chat("roomabc123", "hello");
    await gameApi.poll("roomabc123");
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe("/api/game-state?id=roomabc123");
    for (const call of fetchMock.mock.calls) {
      expect(JSON.stringify(call)).not.toContain("playerId");
    }
  });
  it("maps only explicit safe error codes, preserving positional retry fields", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ error: "No", code: "internal-secret" }, { status: 403 })));
    await expect(gameApi.poll("room1234")).rejects.toMatchObject({ status: 403, code: undefined, retryAfterSeconds: null });
    const error = new GameApiError("Wait", 429, 8, "ROOM_SEAT_UNAVAILABLE");
    expect(error.retryAfterSeconds).toBe(8);
    expect(error.code).toBe("ROOM_SEAT_UNAVAILABLE");
  });
});
