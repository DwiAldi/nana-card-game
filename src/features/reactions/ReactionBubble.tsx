"use client";

import { useContext } from "react";
import type { PublicPlayer } from "@/types";
import { REACTIONS, type SeatReaction } from "@/lib/reactions";
import { recoveryOf } from "@/lib/room-recovery";
import { RecoveryTime } from "@/features/room-recovery/RecoveryBadge";
import styles from "./reactions.module.css";

export function activeReaction(player: PublicPlayer, now: number | undefined): SeatReaction | undefined {
  const recovery = recoveryOf(player);
  return player.isConnected && recovery.controller === "human" && !recovery.excluded &&
    now !== undefined && player.reaction && player.reaction.expiresAt > now ? player.reaction : undefined;
}

export function ReactionBubble({ player }: { player: PublicPlayer }) {
  const now = useContext(RecoveryTime);
  const reaction = activeReaction(player, now);
  return <span className={styles.bubbleSlot}>{reaction && <span className={styles.bubble}>
    <span aria-hidden="true">{REACTIONS[reaction.kind].emoji}</span> {REACTIONS[reaction.kind].caption}
  </span>}</span>;
}
