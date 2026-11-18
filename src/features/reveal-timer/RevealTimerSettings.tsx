"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { PublicGameState } from "@/types";
import { isRevealTimerSeconds, REVEAL_TIMER_SECONDS, timerRevisionOf, timerSecondsOf, type RevealTimerSeconds } from "@/lib/reveal-timer";
import { humanControls } from "@/features/room-recovery/recovery-view";
import styles from "./reveal-timer.module.css";

export function RevealTimerSettings({ state, pending, error, connectionError, onSave }: {
  state: PublicGameState; pending: boolean; error?: string; connectionError?: string;
  onSave: (seconds: RevealTimerSeconds) => void;
}) {
  const id = useId();
  const viewer = state.players.find(player => player.id === state.viewerId);
  const betweenRounds = state.gameStage === "stage:lobby" || state.gameStage === "stage:game-over";
  const canEdit = betweenRounds && Boolean(viewer?.isHost && viewer.isConnected && humanControls(viewer));
  const confirmed = timerSecondsOf(state);
  const revision = timerRevisionOf(state);
  const incarnation = `${state.gameId}:${revision}:${canEdit}:${state.viewerId}`;
  const [draft, setDraft] = useState({ incarnation, seconds: confirmed });
  // Reset only when confirmed configuration or editing authority changes, not on polls.
  if (draft.incarnation !== incarnation) setDraft({ incarnation, seconds: confirmed });
  const seconds = draft.incarnation === incarnation ? draft.seconds : confirmed;
  const select = useRef<HTMLSelectElement>(null);
  const save = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  useEffect(() => {
    if (pending || !returnFocus.current) return;
    returnFocus.current = false;
    if ((document.activeElement === document.body || document.activeElement === save.current) && select.current && !select.current.disabled) select.current.focus();
  }, [pending]);
  const disabled = pending || Boolean(connectionError);

  return <section className={styles.settings} aria-label="Time per reveal settings">
    {canEdit ? <>
      <label htmlFor={id}>Time per reveal</label>
      <div className={styles.controls}>
        <select ref={select} id={id} value={seconds} disabled={disabled} aria-describedby={`${id}-help ${id}-consent`}
          onChange={event => { const value = Number(event.target.value); if (isRevealTimerSeconds(value)) setDraft({ incarnation, seconds: value }); }}>
          {REVEAL_TIMER_SECONDS.map(value => <option key={value} value={value}>{value === 0 ? "Off" : `${value} seconds`}</option>)}
        </select>
        <button ref={save} type="button" disabled={disabled || seconds === confirmed}
          onClick={event => { returnFocus.current = document.activeElement === event.currentTarget; onSave(seconds); }}>{pending ? "Saving…" : "Save"}</button>
      </div>
    </> : <p><strong>Time per reveal</strong> · <span>{confirmed === 0 ? "Off" : `${confirmed} seconds`}</span></p>}
    {betweenRounds && <>
      <p id={`${id}-help`}>A fresh countdown for each card choice. Time out ends your turn; collected sets stay safe.</p>
      <p id={`${id}-consent`}>{canEdit ? "Changing this clears human readiness. Everyone confirms the new setup before dealing." : "Only the host can change this between rounds."}</p>
    </>}
    {canEdit && error && <p className={styles.error} role="alert">{error}</p>}
  </section>;
}
