"use client";

import { useContext, useEffect, useRef } from "react";
import type { PublicGameState } from "@/types";
import { timerRevisionOf, timerSecondsOf, type RevealChoice } from "@/lib/reveal-timer";
import { RoomServerTimeReader } from "@/features/room-recovery/RoomRecovery";
import { estimateServerNow } from "@/lib/client-server-clock";
import { recoveryOf } from "@/lib/room-recovery";
import styles from "./reveal-timer.module.css";

const choiceKey = (choice?: RevealChoice) => choice && `${choice.roundNumber}:${choice.playerId}:${choice.expiresAt}`;

export function TimerAnnouncements({ state, connectionError }: { state: PublicGameState; connectionError?: string }) {
  const readServerNow = useContext(RoomServerTimeReader);
  const previous = useRef<{ revision: number; choice?: RevealChoice; offline: boolean } | undefined>(undefined);
  const region = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = previous.current;
    const revision = timerRevisionOf(state);
    const rawChoice = state.revealChoice;
    const player = state.players.find(player => player.id === rawChoice?.playerId);
    const choice = timerSecondsOf(state) && state.gameStage === "stage:in-game" && state.gameSubStage === "sub:playing" &&
      player?.isPlaying && rawChoice?.roundNumber === (state.roundNumber ?? 1) &&
      rawChoice.controlRevision === recoveryOf(player).controlRevision ? rawChoice : undefined;
    previous.current = { revision, choice, offline: Boolean(connectionError) };
    if (!before || before.offline || connectionError) return;
    const messages: string[] = [];
    if (revision > before.revision) messages.push(`Time per reveal changed to ${timerSecondsOf(state) === 0 ? "Off" : `${timerSecondsOf(state)} seconds`}.`);
    // Read at effect time, after the provider's layout-effect floor has advanced.
    const now = Math.max(readServerNow?.() ?? 0, estimateServerNow(state) ?? 0);
    if (choice?.startedByTimeout && before.choice && choice.roundNumber === before.choice.roundNumber &&
        choiceKey(choice) !== choiceKey(before.choice) && choice.expiresAt > before.choice.expiresAt &&
        before.choice.expiresAt <= now && choice.expiresAt > now) messages.push(`Time up. ${player!.name}’s turn.`);
    if (messages.length && region.current) region.current.textContent = messages.join(" ");
  }, [state, connectionError, readServerNow]);
  return <div ref={region} className={styles.srOnly} role="status" aria-live="polite" aria-atomic="true" />;
}
