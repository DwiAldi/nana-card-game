"use client";

import { useState, type ReactNode } from "react";
import Image from "next/image";
import type { PublicGameState } from "@/types";
import { getLobbySeats, initials, lobbyDeal, publicStartBlocker } from "./lobby-view";
import styles from "./lobby.module.css";
import { RecoveryBadge } from "@/features/room-recovery/RecoveryBadge";
import { humanControls } from "@/features/room-recovery/recovery-view";
import { ReactionBubble } from "@/features/reactions/ReactionBubble";

interface RoomLobbyProps {
  state: PublicGameState;
  onReady: (ready: boolean) => void;
  onStart: () => void;
  actionPending: boolean;
  connectionError?: string;
  actionError?: string;
  children?: ReactNode;
  reactionControls?: ReactNode;
  timerControls?: ReactNode;
}

export function RoomLobby({
  state, onReady, onStart, actionPending, connectionError, actionError, children, reactionControls, timerControls,
}: RoomLobbyProps) {
  const [copyMessage, setCopyMessage] = useState("");
  const viewer = state.players.find((player) => player.id === state.viewerId);
  const deal = lobbyDeal(state.players.length);
  const blocker = publicStartBlocker(state);
  const disabled = actionPending || Boolean(connectionError) || !humanControls(viewer) || !viewer?.isConnected;

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}?join=${state.gameId}`);
      setCopyMessage("Invite link copied.");
    } catch {
      setCopyMessage("Could not copy the link. Share the room code instead.");
    }
  }

  return (
    <main className={styles.lobby} aria-label="NANA waiting room">
      <div className={styles.content}>
        <header className={styles.top}>
          <div className={styles.brand}>NANA <span>GAME NIGHT</span></div>
          <div className={styles.invite}>
            <span className={styles.roomCode}>ROOM <strong className="nana-numeric">{state.gameId}</strong></span>
            <button className={styles.copy} type="button" onClick={() => void copyInvite()}>
              Copy invite link
            </button>
          </div>
        </header>
        <p className={styles.feedback} role="status">{copyMessage}</p>
        <div className={styles.intro}>
          <h1>Waiting to start</h1>
          <p>Guests select Ready. The current host starts when guests are ready and connected. Host authority can transfer after reconnect grace.</p>
        </div>
        <div className={styles.table} aria-label="Seats at the table">
          {getLobbySeats(state.players).map((player, index) => (
            <div className={styles.seat} key={player?.id ?? `empty-${index + 1}`} data-ready={player?.isReady || undefined}
              data-open={!player || undefined} data-seat={index + 1}>
              <span className={styles.avatar} aria-hidden="true">
                {player ? initials(player.name) : "+"}
              </span>
              <span className={styles.seatText}>
                {player ? <>
                  <strong title={player.name}>{player.name}{player.id === state.viewerId ? " (you)" : ""}</strong>
                  <ReactionBubble player={player} />
                  <small className={styles.seatStatus}>
                    {player.isHost ? "Host · " : player.isReady ? "Ready · " : "Not ready · "}
                    <RecoveryBadge player={player} />
                  </small>
                </> : <><strong>Open seat</strong><small>Waiting for player</small></>}
              </span>
            </div>
          ))}
          <div className={styles.center} aria-hidden="true">
            <div className={styles.deck}>
              {[0, 1, 2].map((card) => (
                <i key={card}><Image src="/img/nana/card_back.png" alt=""
                  width={165} height={249} unoptimized className={styles.cardBack} /></i>
              ))}
            </div>
            <small>{state.players.length} {state.players.length === 1 ? "player" : "players"} · waiting to deal</small>
          </div>
        </div>
        <div className={styles.bottom}>
          <section className={styles.deal} aria-label="Game setup">
            <h2>The deal · {state.players.length} {state.players.length === 1 ? "player" : "players"}</h2>
            <p>{deal
              ? `${deal.handNumber} cards in each hand, ${deal.publicNumber} face-down at the center. Collected sets stay visible.`
              : "Invite a guest to see the deal."}</p>
            {timerControls}
          </section>
          <section className={styles.actions} aria-label="Lobby actions">
            <p className={styles.reason} role={connectionError ? undefined : "status"}>
              {connectionError || blocker || "Everyone is ready. The host can start."}
            </p>
            {viewer?.isHost ? (
              <button type="button" className={styles.primary} onClick={onStart}
                disabled={disabled || Boolean(blocker)}>Start game</button>
            ) : viewer ? (
              <button type="button" className={styles.primary} onClick={() => onReady(!viewer.isReady)}
                disabled={disabled}>{viewer.isReady ? "Not ready" : "Ready"}</button>
            ) : null}
            {actionError && <p className={styles.error} role="alert">{actionError}</p>}
            {reactionControls}
          </section>
        </div>
        {children}
      </div>
    </main>
  );
}
