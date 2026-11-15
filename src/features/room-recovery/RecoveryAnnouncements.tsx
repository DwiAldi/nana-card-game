"use client";

import { useEffect, useRef } from "react";
import type { PublicGameState } from "@/types";
import { recoveryOf } from "@/lib/room-recovery";
import styles from "./recovery.module.css";

function semanticSeats(state: PublicGameState) {
  return state.players.map(player => ({ id: player.id, name: player.name,
    connected: player.isConnected, host: player.isHost, ...recoveryOf(player) }));
}

export function RecoveryAnnouncements({ state, connectionError }: { state: PublicGameState; connectionError?: string }) {
  const previous = useRef<{ seats: ReturnType<typeof semanticSeats>; offline: boolean } | undefined>(undefined);
  const region = useRef<HTMLDivElement>(null);
  // Serialized semantic facts deliberately omit time, cards, revision and countdowns.
  const snapshot = JSON.stringify(semanticSeats(state));
  const offline = Boolean(connectionError);
  useEffect(() => {
    const seats: ReturnType<typeof semanticSeats> = JSON.parse(snapshot);
    const before = previous.current;
    previous.current = { seats, offline };
    if (!before) return;
    const messages: string[] = [];
    if (before.offline !== offline) messages.push(offline ? "Connection interrupted. Room controls are paused." : "Connection restored.");
    for (const seat of seats) {
      const old = before.seats.find(player => player.id === seat.id);
      if (!old) continue;
      if (seat.excluded && !old.excluded) { messages.push(`${seat.name} is leaving next round.`); continue; }
      if (seat.controller !== old.controller) messages.push(seat.controller === "bot" ? `${seat.name} is now bot-controlled.` : `${seat.name} has control back.`);
      else if (seat.returnRequested && !old.returnRequested) messages.push(`${seat.name} is waiting to return to their seat.`);
      if (seat.host && !old.host) messages.push(`${seat.name} is now host.`);
      if (seat.connected !== old.connected) messages.push(`${seat.name} ${seat.connected ? "reconnected" : "disconnected"}.`);
    }
    if (messages.length && region.current) region.current.textContent = messages.join(" ");
  }, [snapshot, offline]);
  return <div ref={region} className={styles.srOnly} role="status" aria-live="polite" aria-atomic="true" />;
}
