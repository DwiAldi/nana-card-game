"use client";

import React, { useEffect, useEffectEvent, useRef } from "react";
import { Box, Button, Flex, Text } from "@chakra-ui/react";
import { MultiplayerAction, PublicGameState } from "@/types";
import { useGameToast } from "@/lib/use-game-toast";
import ChatArea from "@/components/ChatArea";
import { useGameSound } from "@/lib/use-game-sound";
import { GameTable } from "@/features/game-table/components/GameTable";
import { ResultRoom } from "@/features/results/ResultRoom";

export default function GameMain({
  serverState,
  act,
  actionPending,
  connectionError,
  actionError,
  children,
  reactionControls,
  timerControls,
}: {
  serverState: PublicGameState;
  act: (action: MultiplayerAction, data?: unknown) => void;
  actionPending: boolean;
  connectionError?: string;
  actionError?: string;
  children?: React.ReactNode;
  reactionControls?: React.ReactNode;
  timerControls?: React.ReactNode;
}) {
  const playerId = serverState.viewerId;
  const { toastInfo } = useGameToast();
  const { playWoosh, playWin, playDingDong } = useGameSound();

  const playingPlayer = serverState.players.find((p) => p.isPlaying);
  const isMePlaying = playingPlayer?.id === playerId;
  const gameOver = serverState.gameStage === "stage:game-over";
  const previousStage = useRef(serverState.gameStage);
  const interactionBlocked = actionPending || Boolean(connectionError);
  useEffect(() => {
    if (previousStage.current === "stage:game-over" && serverState.gameStage === "stage:in-game") {
      document.querySelector<HTMLElement>('main[aria-label="NANA game table"]')?.focus();
    }
    previousStage.current = serverState.gameStage;
  }, [serverState.gameStage]);

  const announceCurrentPlayer = useEffectEvent(() => {
    if (isMePlaying) {
      playDingDong();
    }
  });

  const announceGameStage = useEffectEvent(() => {
    if (serverState.gameStage === "stage:game-over") {
      playWin();
    }
    if (serverState.gameStage === "stage:in-game") {
      playWoosh();
    }
  });

  useEffect(() => {
    announceCurrentPlayer();
  }, [playingPlayer?.id]);

  useEffect(() => {
    announceGameStage();
  }, [serverState.gameStage]);

  return (
    <Box minH="100dvh" w="100%" position="relative">
      {!gameOver && <Flex
        as="section"
        aria-label="Room controls"
        position="fixed"
        top={{ base: "3.6rem", md: "0.75rem" }}
        right={{ base: "0.5rem", md: "0.75rem" }}
        zIndex="6"
        maxW={{ base: "calc(100% - 1rem)", md: "24rem" }}
        padding="0.4rem"
        gap="0.45rem"
        align="center"
        bg="var(--nana-surface-raised)"
        border="2px solid var(--nana-border)"
        borderRadius="999px"
        boxShadow="0 0.5rem 1.4rem rgb(0 0 0 / 24%)"
      >
        <Text color="var(--nana-text-muted)" fontSize="sm" whiteSpace="nowrap">
          Room <strong className="nana-numeric">{serverState.gameId}</strong>
        </Text>
        <Button
          size="xs"
          variant="solid"
          colorPalette="yellow"
          aria-label="Copy invite link"
          onClick={() => {
            const joinUrl = `${window.location.origin}?join=${serverState.gameId}`;
            void navigator.clipboard.writeText(joinUrl);
            toastInfo("Invite link copied to clipboard");
          }}
        >
          Invite
        </Button>
      </Flex>}

      {gameOver ? <ResultRoom state={serverState} onAction={act} actionPending={actionPending} connectionError={connectionError} actionError={actionError} reactionControls={reactionControls} timerControls={timerControls} /> : <GameTable
        state={serverState}
        actionPending={interactionBlocked}
        onAction={act}
        reactionControls={reactionControls}
      />}

      {children}
      <Box
        position="static"
        w="100%"
        padding="1rem"
      >
        <ChatArea
          messages={serverState.messages}
          act={act}
          disabled={interactionBlocked}
        />
      </Box>

    </Box>
  );
}
