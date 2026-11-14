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
import { RoomLobby } from "@/features/lobby/RoomLobby";
import { acceptConfirmedState } from "@/lib/client-game-state";

const GameRoomPage = () => {
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const [serverState, setServerState] = useState<PublicGameState>();
  const [actionPending, setActionPending] = useState(false);
  const [pollError, setPollError] = useState("");
  const [actionError, setActionError] = useState("");
  const [terminalError, setTerminalError] = useState("");
  const actionEpoch = useRef(0);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const poll = async () => {
      const epoch = actionEpoch.current;
      try {
        const state = await gameApi.poll(id);
        if (!active) return;
        if (epoch === actionEpoch.current) {
          setServerState(current => acceptConfirmedState(current, state));
          setPollError("");
        }
        timer = setTimeout(poll, 1000);
      } catch (error) {
        if (!active) return;
        if (epoch !== actionEpoch.current) { timer = setTimeout(poll, 1000); return; }
        if (error instanceof GameApiError && [401, 403, 404].includes(error.status)) {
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
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [id]);

  const act = useCallback(async (action: MultiplayerAction, data?: unknown) => {
    if (actionPending || pollError || terminalError) return;
    actionEpoch.current += 1;
    setActionPending(true);
    setActionError("");
    try {
      const payload = (data ?? {}) as Record<string, string>;
      const next = action === "rematch-ready"
        ? await gameApi.rematchReady(id, (data as { roundNumber: number }).roundNumber, (data as { isReady: boolean }).isReady)
        : action === "rematch-start"
          ? await gameApi.startRematch(id, (data as { roundNumber: number }).roundNumber)
        : action === "start"
        ? await gameApi.start(id)
        : action === "ready"
          ? await gameApi.ready(id, (data as { isReady: boolean }).isReady)
        : action === "reveal-public"
          ? await gameApi.revealPublic(id, payload.cardId)
          : action === "reveal-player"
            ? await gameApi.revealPlayer(id, payload.targetPlayerId, payload.minMax as MinMax)
            : await gameApi.chat(id, payload.message);
      setServerState(current => acceptConfirmedState(current, next));
    } catch (error) {
      const message = error instanceof Error ? error.message : "The request failed";
      if (serverState?.gameStage === "stage:lobby" || serverState?.gameStage === "stage:game-over") setActionError(message);
      else toaster.create({ title: "Action failed", description: message, type: "error",
        duration: 3000, closable: true });
    } finally {
      actionEpoch.current += 1;
      setActionPending(false);
    }
  }, [actionPending, id, pollError, terminalError, serverState?.gameStage]);

  return (
    <>
      {terminalError ? (
        <main style={{ minHeight: "100dvh", display: "grid", placeContent: "center", padding: "1rem", textAlign: "center" }}>
          <h1>Room unavailable</h1>
          <p>{terminalError}</p>
          <button type="button" onClick={() => router.push("/")}>Back home</button>
        </main>
      ) : serverState?.gameStage === "stage:lobby" ? (
        <RoomLobby state={serverState} onReady={(isReady) => void act("ready", { isReady })}
          onStart={() => void act("start")} actionPending={actionPending}
          connectionError={pollError} actionError={actionError} />
      ) : serverState ? (
        <GameMain serverState={serverState} act={act} actionPending={actionPending} connectionError={pollError} actionError={actionError} />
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
};

export default GameRoomPage;
