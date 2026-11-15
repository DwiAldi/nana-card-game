"use client";

import { useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { MultiplayerAction, PublicGameState } from "@/types";
import { recoveryOf } from "@/lib/room-recovery";
import { RecoveryTime } from "./RecoveryBadge";
import { recoveryView } from "./recovery-view";
import styles from "./recovery.module.css";

/** One route-level clock; only consumers update, not the table/card tree. */
export function RecoveryClock({ state, children }: { state: PublicGameState; children: ReactNode }) {
  const [clock, setClock] = useState<{ state: PublicGameState; now: number | undefined }>(() => ({ state, now: state.serverNow }));
  useEffect(() => {
    if (state.serverNow === undefined) return;
    const origin = performance.now();
    const serverNow = state.serverNow;
    const deadlines = state.players.filter(player => !player.isConnected).map(player => player.graceEndsAt ?? 0);
    const finalDeadline = Math.max(0, ...deadlines);
    if (finalDeadline <= serverNow) return;
    const tick = () => {
      const now = serverNow + Math.max(0, performance.now() - origin);
      setClock({ state, now });
      if (now >= finalDeadline) clearInterval(timer);
    };
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [state]);
  return <RecoveryTime value={clock.state === state ? clock.now : state.serverNow}>{children}</RecoveryTime>;
}

interface RoomRecoveryProps {
  state: PublicGameState;
  actionPending: boolean;
  onAction: (action: MultiplayerAction, data?: unknown) => void;
  connectionError?: string;
  actionError?: string;
}

function RemovalConfirmation({ children, restoreFocus }: { children: ReactNode; restoreFocus: RefObject<boolean> }) {
  const container = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = container.current;
    return () => {
      // Capture before React detaches the focused control and focus falls to body.
      if (element?.contains(document.activeElement)) restoreFocus.current = true;
    };
  }, [restoreFocus]);
  return <div ref={container} className={styles.confirmation}>{children}</div>;
}

export function RoomRecovery({ state, actionPending, onAction, connectionError, actionError }: RoomRecoveryProps) {
  const now = useContext(RecoveryTime);
  const { viewer, canManage, canReturn, seats } = recoveryView(state, now ?? state.serverNow);
  const [confirm, setConfirm] = useState<string>();
  const disclosure = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const requestButton = useRef<HTMLButtonElement | null>(null);
  const restoreConfirmationFocus = useRef(false);
  const disabled = actionPending || Boolean(connectionError);
  const confirmationKey = (id: string, revision: number) => `${id}:${state.roundNumber ?? 1}:${state.gameStage}:${revision}`;
  const confirmed = confirm && seats.find(seat => confirmationKey(seat.player.id, recoveryOf(seat.player).controlRevision) === confirm && seat.canRemove);
  // Never let a confirmed roster/controller/round change retain an old consent.
  if (confirm && !confirmed) setConfirm(undefined);
  useLayoutEffect(() => {
    if (!restoreConfirmationFocus.current) return;
    restoreConfirmationFocus.current = false;
    if (!disclosure.current?.open) return;
    const button = trigger.current;
    if (button?.isConnected && !button.disabled) button.focus();
    else summary.current?.focus();
  });
  useEffect(() => {
    if (actionPending) return;
    const button = requestButton.current;
    if (button && disclosure.current?.open && (document.activeElement === document.body || document.activeElement === button)) {
      if (button.isConnected && !button.disabled) button.focus();
      else if (disclosure.current?.open) summary.current?.focus();
    }
    requestButton.current = null;
  }, [state, actionPending]);

  function cancel() {
    setConfirm(undefined);
    trigger.current?.focus();
  }

  return <div className={styles.management}>
    <details ref={disclosure} className={styles.disclosure} onToggle={event => { if (!event.currentTarget.open) setConfirm(undefined); }}>
      <summary ref={summary} tabIndex={0}>Room recovery</summary>
      <div className={styles.body}>
        <p>Waiting is the default. Disconnected seats keep their cards and identity.</p>
        {seats.length === 0 && <p>Everyone is connected.</p>}
        {seats.map(seat => <section key={seat.player.id} className={styles.seat} aria-label={`Recovery for ${seat.player.name}`}>
          <p><strong>{seat.player.name}</strong> · {seat.label}</p>
          {canManage && !seat.player.isHost && !recoveryOf(seat.player).excluded && !seat.player.isConnected && <>
            {!seat.graceExpired && <p>Wait for reconnect grace before managing this seat.</p>}
            <div className={styles.actions}>
              {["stage:in-game", "stage:game-over"].includes(state.gameStage) && recoveryOf(seat.player).controller === "human" &&
                <button type="button" disabled={disabled || !seat.canSubstitute} aria-label={`Substitute bot for ${seat.player.name}`}
                  onClick={event => { requestButton.current = event.currentTarget; onAction("substitute-bot", { targetPlayerId: seat.player.id }); }}>Substitute bot</button>}
              {["stage:lobby", "stage:game-over"].includes(state.gameStage) &&
                <button type="button" disabled={disabled || !seat.canRemove} aria-label={`Remove ${seat.player.name}`}
                  onClick={event => { trigger.current = event.currentTarget; setConfirm(confirmationKey(seat.player.id, recoveryOf(seat.player).controlRevision)); }}>Remove</button>}
            </div>
            {confirmed && confirmed.player.id === seat.player.id && <RemovalConfirmation restoreFocus={restoreConfirmationFocus}>
              <p>Remove {seat.player.name}{state.gameStage === "stage:game-over" ? " from the next round" : " from this room"}? This cannot be undone.</p>
              <div className={styles.actions}>
                <button type="button" disabled={disabled} onClick={event => { requestButton.current = event.currentTarget; onAction("remove-seat", { targetPlayerId: seat.player.id }); }}>Confirm removal</button>
                <button type="button" disabled={actionPending} onClick={cancel}>Cancel</button>
              </div>
            </RemovalConfirmation>}
          </>}
        </section>)}
        {canReturn && <button type="button" disabled={disabled} onClick={event => { requestButton.current = event.currentTarget; onAction("request-control"); }}>Return to my seat</button>}
        {viewer && !recoveryOf(viewer).excluded && recoveryOf(viewer).returnRequested && <p>Waiting for a safe turn boundary. The bot keeps control until your return is confirmed.</p>}
        {actionPending && <p>Request pending. Waiting for the room to confirm.</p>}
        {connectionError && <p>{connectionError}</p>}
        {actionError && <p className={styles.error} role="alert">{actionError}</p>}
      </div>
    </details>
  </div>;
}
