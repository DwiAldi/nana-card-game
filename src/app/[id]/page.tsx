"use client";

import { Box } from "@chakra-ui/react";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import GameMain from "@/components/GameMain";
import GameRuleButton from "@/components/GameRuleButton";
import FullScreenButton from "@/components/FullScreenButton";
import VolumeButton from "@/components/VolumeButton";
import { toaster } from "@/components/ui/toaster";
import { gameApi, GameApiError } from "@/lib/client-api";
import type { MinMax } from "@/lib/game-helper";
import type { MultiplayerAction, PublicGameState } from "@/types";
import { timerRevisionOf, type RevealTimerSeconds } from "@/lib/reveal-timer";
import { RoomLobby } from "@/features/lobby/RoomLobby";
import { acceptConfirmedState } from "@/lib/client-game-state";
import { recoveryOf } from "@/lib/room-recovery";
import { RoomRecovery, RecoveryClock } from "@/features/room-recovery/RoomRecovery";
import { RecoveryAnnouncements } from "@/features/room-recovery/RecoveryAnnouncements";
import { ReactionPicker } from "@/features/reactions/ReactionPicker";
import { ReactionAnnouncements } from "@/features/reactions/ReactionAnnouncements";
import type { ReactionKind } from "@/lib/reactions";
import { RevealTimerSettings } from "@/features/reveal-timer/RevealTimerSettings";
import { TimerAnnouncements } from "@/features/reveal-timer/TimerAnnouncements";

const GameRoomSession = ({ id }: { id: string }) => {
  const router = useRouter();
  const [serverState, setServerState] = useState<PublicGameState>();
  const [actionPending, setActionPending] = useState(false);
  const [pollError, setPollError] = useState("");
  const [actionError, setActionError] = useState("");
  const [recoveryError, setRecoveryError] = useState("");
  const [terminalError, setTerminalError] = useState("");
  const [reactionPending, setReactionPending] = useState(false);
  const [reactionError, setReactionError] = useState("");
  const [timerError, setTimerError] = useState("");
  const [reactionCooldown, setReactionCooldown] = useState<number>();
  const reactionInFlight = useRef(false);
  const cooldownDeadline = useRef(0);
  const actionEpoch = useRef(0);
  const pollLifecycle = useRef<{ active: boolean; stop: () => void }>({ active: false, stop: () => {} });

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const lifecycle = { active: true, stop: () => {
      lifecycle.active = false;
      if (timer) clearTimeout(timer);
    } };
    pollLifecycle.current = lifecycle;

    const poll = async () => {
      const epoch = actionEpoch.current;
      try {
        const state = await gameApi.poll(id);
        if (!lifecycle.active) return;
        if (epoch === actionEpoch.current) {
          setServerState(current => acceptConfirmedState(current, state));
          setPollError("");
        }
        timer = setTimeout(poll, 1000);
      } catch (error) {
        if (!lifecycle.active) return;
        if (epoch !== actionEpoch.current) { timer = setTimeout(poll, 1000); return; }
        if (error instanceof GameApiError && [401, 403, 404].includes(error.status)) {
          lifecycle.stop();
          setTerminalError(error.message);
          return;
        }
        setPollError("Connection interrupted. Retrying room updates…");
        if (error instanceof GameApiError && error.status === 429) {
          timer = setTimeout(poll, Math.max(1, error.retryAfterSeconds ?? 1) * 1000);
          return;
        }
        timer = setTimeout(poll, 3000);
      }
    };

    void poll();
    return lifecycle.stop;
  }, [id]);

  const act = useCallback(async (action: MultiplayerAction, data?: unknown) => {
    if (actionPending || pollError || terminalError || !serverState || !pollLifecycle.current.active) return;
    const viewer = serverState.players.find(player => player.id === serverState.viewerId);
    if (!viewer || recoveryOf(viewer).excluded ||
        (recoveryOf(viewer).controller === "bot" && action !== "chat" && action !== "request-control")) return;
    // Capture the displayed confirmed snapshot before any await, never fresh poll authority.
    const expected = { roundNumber: serverState.roundNumber ?? 1, controlRevision: recoveryOf(viewer).controlRevision,
      timerRevision: timerRevisionOf(serverState), ...(serverState.revealChoice ? { choiceId: serverState.revealChoice.id } : {}) };
    const lifecycle = pollLifecycle.current;
    actionEpoch.current += 1;
    setActionPending(true);
    setActionError("");
    setRecoveryError("");
    if (action === "set-reveal-timer") setTimerError("");
    try {
      const payload = (data ?? {}) as { cardId: string; targetPlayerId: string; minMax: MinMax; isReady: boolean; message: string; seconds: RevealTimerSeconds };
      let next: PublicGameState;
      switch (action) {
        case "set-reveal-timer": next = await gameApi.setRevealTimer(id, payload.seconds, expected); break;
        case "start": next = await gameApi.start(id, expected); break;
        case "ready": next = await gameApi.ready(id, payload.isReady, expected); break;
        case "rematch-ready": next = await gameApi.rematchReady(id, payload.isReady, expected); break;
        case "rematch-start": next = await gameApi.startRematch(id, expected); break;
        case "reveal-public": next = await gameApi.revealPublic(id, payload.cardId, expected); break;
        case "reveal-player": next = await gameApi.revealPlayer(id, payload.targetPlayerId, payload.minMax, expected); break;
        case "request-control": next = await gameApi.requestControl(id, expected); break;
        case "substitute-bot":
        case "remove-seat": {
          const target = serverState.players.find(player => player.id === payload.targetPlayerId);
          if (!target) return;
          const method = action === "substitute-bot" ? gameApi.substituteBot : gameApi.removeSeat;
          next = await method(id, target.id, recoveryOf(target).controlRevision, expected);
          break;
        }
        case "chat": next = await gameApi.chat(id, payload.message); break;
        default: { const unreachable: never = action; throw new Error(`Unknown action: ${unreachable}`); }
      }
      if (!lifecycle.active) return;
      setServerState(current => acceptConfirmedState(current, next));
    } catch (error) {
      if (!lifecycle.active) return;
      const message = error instanceof Error ? error.message : "The request failed";
      if (error instanceof GameApiError && (error.code === "ROOM_SEAT_UNAVAILABLE" || [401, 404].includes(error.status))) {
        lifecycle.stop();
        setTerminalError(message);
        return;
      }
      if (action === "set-reveal-timer") setTimerError(message);
      else if (["substitute-bot", "remove-seat", "request-control"].includes(action)) setRecoveryError(message);
      else if (serverState?.gameStage === "stage:lobby" || serverState?.gameStage === "stage:game-over") setActionError(message);
      else toaster.create({ title: "Action failed", description: message, type: "error",
        duration: 3000, closable: true });
    } finally {
      actionEpoch.current += 1;
      setActionPending(false);
    }
  }, [actionPending, id, pollError, terminalError, serverState]);

  const sendReaction = useCallback(async (kind: ReactionKind) => {
    if (reactionInFlight.current || performance.now() < cooldownDeadline.current || pollError || terminalError || !serverState || !pollLifecycle.current.active) return;
    const viewer = serverState.players.find(player => player.id === serverState.viewerId);
    if (!viewer || !viewer.isConnected || recoveryOf(viewer).excluded || recoveryOf(viewer).controller !== "human") return;
    // The picker uses the shared room clock's monotonic floor for local expiry.
    // A newer snapshot's raw estimate can be lower; do not re-gate it here.
    // The server atomically enforces the authoritative seat cooldown.
    const expected = { roundNumber: serverState.roundNumber ?? 1, controlRevision: recoveryOf(viewer).controlRevision };
    const lifecycle = pollLifecycle.current;
    reactionInFlight.current = true;
    setReactionPending(true); setReactionError("");
    try {
      const next = await gameApi.react(id, kind, expected);
      if (!lifecycle.active) return;
      setServerState(current => acceptConfirmedState(current, next));
    } catch (error) {
      if (!lifecycle.active) return;
      const message = error instanceof Error ? error.message : "The reaction could not be sent";
      if (error instanceof GameApiError && (error.code === "ROOM_SEAT_UNAVAILABLE" || [401, 404].includes(error.status))) {
        lifecycle.stop(); setTerminalError(message); return;
      }
      if (error instanceof GameApiError && error.status === 429) {
        const seconds = error.retryAfterSeconds;
        const requested = Math.max(1, typeof seconds === "number" && Number.isFinite(seconds) ? seconds : 1) * 1000;
        const monotonicNow = performance.now();
        const duration = Number.isFinite(requested) && requested <= Number.MAX_SAFE_INTEGER - monotonicNow ? requested : 1000;
        cooldownDeadline.current = monotonicNow + duration;
        setReactionCooldown(cooldownDeadline.current);
      }
      setReactionError(message);
    } finally {
      reactionInFlight.current = false;
      if (lifecycle.active) setReactionPending(false);
    }
  }, [id, pollError, terminalError, serverState]);

  const recovery = serverState && <RoomRecovery state={serverState} onAction={act} actionPending={actionPending} connectionError={pollError} actionError={recoveryError} />;
  const timerControls = serverState && <RevealTimerSettings state={serverState} pending={actionPending} error={timerError} connectionError={pollError} onSave={seconds => void act("set-reveal-timer", { seconds })} />;
  const reactionControls = serverState && <ReactionPicker state={serverState} pending={reactionPending} onReaction={sendReaction} connectionError={pollError} error={reactionError} cooldownUntil={reactionCooldown} />;
  const content = (
    <>
      {serverState && !terminalError && <RecoveryAnnouncements state={serverState} connectionError={pollError} />}
      {serverState && !terminalError && <ReactionAnnouncements state={serverState} connectionError={pollError} />}
      {serverState && !terminalError && <TimerAnnouncements state={serverState} connectionError={pollError} />}
      {terminalError ? (
        <main style={{ minHeight: "100dvh", display: "grid", placeContent: "center", padding: "1rem", textAlign: "center" }}>
          <h1>Room unavailable</h1>
          <p>{terminalError}</p>
          <button type="button" onClick={() => router.push("/")}>Back home</button>
        </main>
      ) : serverState?.gameStage === "stage:lobby" ? (
        <RoomLobby state={serverState} onReady={(isReady) => void act("ready", { isReady })}
          onStart={() => void act("start")} actionPending={actionPending}
          connectionError={pollError} actionError={actionError} reactionControls={reactionControls} timerControls={timerControls}>{recovery}</RoomLobby>
      ) : serverState ? (
        <GameMain serverState={serverState} act={act} actionPending={actionPending} connectionError={pollError} actionError={actionError} reactionControls={reactionControls} timerControls={timerControls}>{recovery}</GameMain>
      ) : (
        <main style={{ minHeight: "100dvh", display: "grid", placeContent: "center" }} role="status">
          {pollError || "Loading room…"}
        </main>
      )}
      {serverState && serverState.gameStage === "stage:in-game" && !terminalError && <Box
        as="nav"
        aria-label="Game controls"
        position="fixed"
        top={{ base: "3.6rem", lg: "16px" }}
        left="16px"
        display="flex"
        // On a phone the buttons sit in a single row so the stack stays
        // short and never covers the seat controls underneath it.
        flexDirection={{ base: "row", lg: "column" }}
        gap="8px"
        zIndex="8"
      >
        <FullScreenButton />
        <VolumeButton />
        <GameRuleButton />
      </Box>}
    </>
  );
  return serverState && !terminalError ? <RecoveryClock state={serverState} cooldownUntil={reactionCooldown}>{content}</RecoveryClock> : content;
};

const GameRoomPage = () => {
  const { id } = useParams<{ id: string }>();
  return <GameRoomSession key={id} id={id} />;
};

export default GameRoomPage;
