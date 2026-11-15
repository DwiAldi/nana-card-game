import type { PublicGameState, PublicPlayer } from "@/types";
import { recoveryOf } from "@/lib/room-recovery";

export function participatingPlayers(state: PublicGameState): PublicPlayer[] {
  return state.players.filter(player => !recoveryOf(player).excluded);
}

export function humanControls(player?: PublicPlayer): boolean {
  return Boolean(player && recoveryOf(player).controller === "human" && !recoveryOf(player).excluded);
}

export function recoverySeatView(player: PublicPlayer, now?: number) {
  const recovery = recoveryOf(player);
  const remaining = now !== undefined && player.graceEndsAt !== undefined
    ? Math.max(0, Math.ceil((player.graceEndsAt - now) / 1000)) : undefined;
  const label = recovery.excluded ? "Leaving next round" : recovery.returnRequested ? "Returning" :
    recovery.controller === "bot" ? "Bot" : player.isConnected ? "Connected" :
    remaining !== undefined && remaining > 0 ? `Reconnecting ${remaining}s` : "Disconnected";
  return { label, remaining, graceExpired: !player.isConnected && remaining === 0 };
}

/** Display hints only. The route sends displayed tokens; the server rechecks authority. */
export function recoveryView(state: PublicGameState, now = state.serverNow) {
  const viewer = state.players.find(player => player.id === state.viewerId);
  const canManage = Boolean(viewer?.isHost && viewer.isConnected && humanControls(viewer));
  const canReturn = Boolean(viewer && !recoveryOf(viewer).excluded &&
    recoveryOf(viewer).controller === "bot" && !recoveryOf(viewer).returnRequested);
  const seats = state.players.filter(player => !player.isConnected ||
    recoveryOf(player).controller === "bot" || recoveryOf(player).excluded).map(player => {
    const status = recoverySeatView(player, now);
    const eligible = canManage && !player.isHost && !recoveryOf(player).excluded && status.graceExpired;
    return { player, ...status,
      canSubstitute: eligible && recoveryOf(player).controller === "human" &&
        ["stage:in-game", "stage:game-over"].includes(state.gameStage),
      canRemove: eligible && ["stage:lobby", "stage:game-over"].includes(state.gameStage),
    };
  });
  return { viewer, canManage, canReturn, seats };
}
