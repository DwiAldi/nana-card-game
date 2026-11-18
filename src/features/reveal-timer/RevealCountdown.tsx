"use client";

import { useContext } from "react";
import type { PublicGameState } from "@/types";
import { timerSecondsOf } from "@/lib/reveal-timer";
import { recoveryOf } from "@/lib/room-recovery";
import { RecoveryTime } from "@/features/room-recovery/RecoveryBadge";
import { estimateServerNow } from "@/lib/client-server-clock";
import styles from "./reveal-timer.module.css";

/** Reads one shared clock; never schedules or applies gameplay transitions. */
export function RevealCountdown({ state, playerId }: { state: PublicGameState; playerId: string }) {
  const clock = useContext(RecoveryTime);
  const choice = state.revealChoice;
  const player = state.players.find(player => player.id === playerId);
  if (!timerSecondsOf(state) || state.gameStage !== "stage:in-game" || state.gameSubStage !== "sub:playing" ||
      !choice || choice.playerId !== playerId || !player?.isPlaying || recoveryOf(player).excluded ||
      choice.roundNumber !== (state.roundNumber ?? 1) || choice.controlRevision !== recoveryOf(player).controlRevision) return null;
  const now = Math.max(clock ?? 0, estimateServerNow(state) ?? 0);
  const seconds = Math.max(0, Math.ceil((choice.expiresAt - now) / 1000));
  return <span className={styles.countdown} aria-live="off">{seconds > 0 ? `${seconds}s to reveal` : "Time up · updating…"}</span>;
}
