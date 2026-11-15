"use client";

import { useContext, useEffect, useId, useRef, useState } from "react";
import type { PublicGameState } from "@/types";
import { REACTIONS, type ReactionKind } from "@/lib/reactions";
import { recoveryOf } from "@/lib/room-recovery";
import { RecoveryTime } from "@/features/room-recovery/RecoveryBadge";
import { RoomMonotonicTime } from "@/features/room-recovery/RoomRecovery";
import styles from "./reactions.module.css";

export interface ReactionPickerProps {
  state: PublicGameState;
  pending: boolean;
  onReaction: (kind: ReactionKind) => void;
  connectionError?: string;
  error?: string;
  /** Local performance.now() deadline from Retry-After. */
  cooldownUntil?: number;
}

export function ReactionPicker({ state, pending, onReaction, connectionError, error, cooldownUntil }: ReactionPickerProps) {
  const now = useContext(RecoveryTime) ?? state.serverNow ?? 0;
  const monotonicNow = useContext(RoomMonotonicTime);
  const viewer = state.players.find(player => player.id === state.viewerId);
  const cooldown = (cooldownUntil ?? 0) > monotonicNow || (viewer?.reaction?.expiresAt ?? 0) > now;
  const disabled = pending || Boolean(connectionError) || cooldown || !viewer || !viewer.isConnected || recoveryOf(viewer).excluded || recoveryOf(viewer).controller !== "human";
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault(); setOpen(false);
      if (root.current?.contains(document.activeElement)) trigger.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);
  return <div className={styles.picker} ref={root}>
    <button type="button" className={styles.trigger} ref={trigger} aria-expanded={open} aria-controls={id} aria-disabled={disabled}
      onClick={() => { if (!disabled) setOpen(value => !value); }}>React</button>
    {pending ? <span className={styles.hint}>Sending reaction…</span> : cooldown ? <span className={styles.hint}>React again shortly.</span> : null}
    {open && <div id={id} className={styles.choices} role="group" aria-label="Quick reactions">
      {(Object.keys(REACTIONS) as ReactionKind[]).map(kind => <button type="button" key={kind} disabled={disabled} onClick={() => {
        if (disabled) return;
        const restore = root.current?.contains(document.activeElement);
        setOpen(false); if (restore) trigger.current?.focus(); onReaction(kind);
      }}><span aria-hidden="true">{REACTIONS[kind].emoji}</span><span>{REACTIONS[kind].caption}</span></button>)}
    </div>}
    {error && <p className={styles.error} role="alert">{error}</p>}
  </div>;
}
