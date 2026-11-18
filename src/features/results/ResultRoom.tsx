"use client";

import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import Image from "next/image";
import type { MultiplayerAction, PublicGameState } from "@/types";
import { winningReasonText } from "@/lib/round-result";
import { resultView } from "./result-view";
import styles from "./results.module.css";
import { RecoveryBadge } from "@/features/room-recovery/RecoveryBadge";
import { humanControls } from "@/features/room-recovery/recovery-view";
import { recoveryOf } from "@/lib/room-recovery";
import { ReactionBubble } from "@/features/reactions/ReactionBubble";

interface ResultRoomProps {
  state: PublicGameState;
  actionPending: boolean;
  onAction: (action: MultiplayerAction, data?: unknown) => void;
  connectionError?: string;
  actionError?: string;
  reactionControls?: ReactNode;
  timerControls?: ReactNode;
}

export function ResultRoom({ state, actionPending, onAction, connectionError, actionError, reactionControls, timerControls }: ResultRoomProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  const { winner, reason, groups, players, viewer, readyCount, blocker, participants } = resultView(state);
  const roundNumber = state.roundNumber ?? 1;
  const disabled = actionPending || Boolean(connectionError) || !state.roundResult || !humanControls(viewer) || !viewer?.isConnected || !winner || !reason;
  useEffect(() => { heading.current?.focus(); }, [state.gameId, roundNumber]);
  useEffect(() => {
    if (actionPending || connectionError) return;
    const button = returnFocus.current;
    if (button?.isConnected && !button.disabled && document.activeElement === document.body) button.focus();
    returnFocus.current = null;
  }, [actionPending, connectionError]);

  return (
    <main className={styles.result} aria-label="NANA round results">
      <header className={styles.top}>
        <span className={styles.brand}>NANA</span>
        <span className={styles.room}>Room <strong>{state.gameId}</strong><br />{viewer?.name}{viewer?.isHost ? " · Host" : ""}</span>
      </header>
      <div className={styles.content}>
        <section className={styles.hero} aria-label="Round result">
          <p className={styles.round}>Round {roundNumber} complete</p>
          <h1 ref={heading} tabIndex={-1}>{winner && reason ? `${winner.name} wins!` : "Round complete"}</h1>
          <p className={styles.reason}>{reason ? winningReasonText[reason] : "The result is being confirmed."}</p>
          <div className={styles.sets} style={{ "--set-count": Math.max(1, groups.length) } as CSSProperties} aria-label="Winning collected sets">
            {groups.map(group => (
              <div className={styles.set} key={group.number} role="group" aria-label={`Collected set of ${group.number}s`}>
                {group.cards.map(card => <Image className={styles.card} key={card.id} src={`/img/nana/card_${group.number}.png`} alt={`Collected card ${group.number}`} width={163} height={249} unoptimized />)}
              </div>
            ))}
          </div>
        </section>
        <section className={styles.ledger} aria-labelledby="results-scoreboard">
          <header className={styles.ledgerHead}>
            <h2 id="results-scoreboard">Wins in this room</h2>
            <span className={styles.count}>{readyCount} of {participants.length} ready for rematch</span>
          </header>
          <div className={styles.labels} aria-hidden="true"><span>Player</span><span>Wins</span><span>Rematch</span></div>
          <ol className={styles.players} role="list">
            {players.map(player => (
              <li className={styles.row} key={player.id} data-winner={player.id === winner?.id || undefined}>
                <div className={styles.person}>
                  <strong>{player.name}</strong>{player.id === state.viewerId && <span className={styles.you}> (You)</span>}
                  {player.isHost && <span className={styles.you}> · Host</span>}
                  {" "}<RecoveryBadge player={player} />
                  <ReactionBubble player={player} />
                  <small>{player.id === winner?.id && state.roundResult ? "+1 win this round" : `${Math.floor(player.collection.length / 3)} ${player.collection.length === 3 ? "set" : "sets"} collected`}</small>
                </div>
                <span className={styles.wins} aria-label={`${player.wins ?? 0} wins`}>{player.wins ?? 0}</span>
                <span className={styles.readiness} data-ready={!recoveryOf(player).excluded && !recoveryOf(player).returnRequested && (recoveryOf(player).controller === "bot" || player.isConnected && player.rematchReady) || undefined}>
                  {recoveryOf(player).excluded ? "–" : recoveryOf(player).returnRequested ? "– Waiting" : recoveryOf(player).controller === "bot" ? "✓ Auto-ready" : !player.isConnected ? "Disconnected" : player.rematchReady ? "✓ Ready" : "– Waiting"}
                </span>
              </li>
            ))}
          </ol>
          <div className={styles.actions}>
            {timerControls}
            <div className={styles.buttons}>
              {viewer && <button type="button" className={!viewer.rematchReady ? styles.primary : undefined} aria-pressed={viewer.rematchReady === true} disabled={disabled} onClick={event => { returnFocus.current = event.currentTarget; onAction("rematch-ready", { roundNumber, isReady: !viewer.rematchReady }); }}>{viewer.rematchReady ? "Not ready" : "Ready for rematch"}</button>}
              {viewer?.isHost && <button type="button" className={!blocker ? styles.primary : undefined} disabled={disabled || Boolean(blocker)} onClick={event => { returnFocus.current = event.currentTarget; onAction("rematch-start", { roundNumber }); }}>Start rematch</button>}
            </div>
            <p className={styles.hint} role={connectionError ? undefined : "status"}>{connectionError || blocker || (viewer?.isHost ? "Everyone’s ready. Start when you’re ready to deal." : "Everyone’s ready. Waiting for the host to start.")}</p>
            {actionError && <p className={styles.error} role="alert">{actionError}</p>}
            {reactionControls}
          </div>
        </section>
        <footer className={styles.bottom}><span>One win per round · totals kept for rematches</span><span>Hidden hands stay private</span></footer>
      </div>
    </main>
  );
}
