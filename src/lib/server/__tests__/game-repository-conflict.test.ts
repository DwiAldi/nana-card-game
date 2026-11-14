import { beforeEach, expect, test, vi } from "vitest";
import { RedisGameRepository } from "../game-repository";
import { createGameState } from "../game-engine";

const io = vi.hoisted(() => {
  const exec = vi.fn();
  const transaction = { set: vi.fn(), exec };
  const client = { watch: vi.fn(), get: vi.fn(), multi: vi.fn() };
  return { exec, transaction, client, release: vi.fn() };
});
vi.mock("@/lib/redis", () => ({
  createIsolatedConnection: async () => ({ client: io.client, release: io.release }),
  getRedis: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks(); io.exec.mockReset();
  io.transaction.set.mockReturnValue(io.transaction);
  io.client.multi.mockReturnValue(io.transaction);
  io.client.get.mockResolvedValue(JSON.stringify(createGameState("room1234", "aa".repeat(16), "Host", 1000)));
});

test("retries a genuine WatchError from a different bundled Redis constructor", async () => {
  // Next's RSC bundle can have a different class identity than getRedis's client.
  // Redis's WatchError still inherits the generic Error.name, as in the live trace.
  const OtherWatchError = class WatchError extends Error {};
  const conflict = new OtherWatchError("One (or more) of the watched keys has been changed");
  expect(conflict.name).toBe("Error");
  io.exec.mockRejectedValueOnce(conflict).mockResolvedValueOnce([]);
  const repository = new RedisGameRepository();
  const next = await repository.updateGame("room1234", state => {
    state.messages.push({ playerName: "Host", content: "one message", timestamp: 1000 });
    return state;
  });
  expect(next.messages).toHaveLength(1);
  expect(io.exec).toHaveBeenCalledTimes(2);
  expect(io.release).toHaveBeenCalledTimes(2);
});

test("does not retry an unrelated Redis failure", async () => {
  io.exec.mockRejectedValueOnce(new Error("Connection unavailable"));
  const repository = new RedisGameRepository();
  await expect(repository.updateGame("room1234", state => {
    state.messages.push({ playerName: "Host", content: "not committed", timestamp: 1000 });
    return state;
  })).rejects.toThrow("Connection unavailable");
  expect(io.exec).toHaveBeenCalledTimes(1);
  expect(io.release).toHaveBeenCalledTimes(1);
});
