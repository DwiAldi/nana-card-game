"use client";

import { createContext, useContext } from "react";
import type { PublicPlayer } from "@/types";
import { recoveryOf } from "@/lib/room-recovery";
import { recoverySeatView } from "./recovery-view";
import styles from "./recovery.module.css";

export const RecoveryTime = createContext<number | undefined>(undefined);

/** Deliberately not a live region: countdown ticks are visual hints, not events. */
export function RecoveryBadge({ player }: { player: PublicPlayer }) {
  const now = useContext(RecoveryTime);
  const bot = recoveryOf(player).controller === "bot";
  return <span className={styles.badge}>
    {recoverySeatView(player, now).label}
    {bot && <span className={styles.owner}> · Owner {player.isConnected ? "connected" : "disconnected"}</span>}
  </span>;
}
