"use client";

import { useContext, useEffect, useRef } from "react";
import type { PublicGameState } from "@/types";
import { REACTIONS } from "@/lib/reactions";
import { RecoveryTime } from "@/features/room-recovery/RecoveryBadge";
import { activeReaction } from "./ReactionBubble";
import styles from "./reactions.module.css";
import { estimateServerNow } from "@/lib/client-server-clock";

export function ReactionAnnouncements({ state, connectionError }: { state: PublicGameState; connectionError?: string }) {
  const now = useContext(RecoveryTime);
  const previous = useRef<Map<string, { id?: string; connected: boolean }> | undefined>(undefined);
  const wasOffline = useRef(false);
  const region = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const last = previous.current;
    const next = new Map<string, { id?: string; connected: boolean }>();
    const announcements: string[] = [];
    for (const player of state.players) {
      const reaction = activeReaction(player, Math.max(now ?? 0, estimateServerNow(state) ?? 0));
      // One last ID per current seat, retained across expiry/temporary absence.
      const before = last?.get(player.id);
      const id = reaction?.id ?? before?.id;
      next.set(player.id, { id, connected: player.isConnected });
      if (reaction && before?.connected && before.id !== reaction.id && !connectionError && !wasOffline.current) announcements.push(`${player.name}: ${REACTIONS[reaction.kind].caption}`);
    }
    previous.current = next;
    wasOffline.current = Boolean(connectionError);
    if (announcements.length && region.current) region.current.textContent = announcements.join(" ");
  }, [state, now, connectionError]);
  return <div ref={region} className={styles.srOnly} role="status" aria-live="polite" aria-atomic="true" />;
}
