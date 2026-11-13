"use client";

import React, { useEffect, useEffectEvent } from "react";
import { Box, Button, Flex, Text } from "@chakra-ui/react";
import { MultiplayerAction, PublicGameState } from "@/types";
import { useGameToast } from "@/lib/use-game-toast";
import Confetti from "react-confetti";
import { useReducedMotion } from "framer-motion";
import { useWindowSize } from "@/lib/use-window-size";
import ChatArea from "@/components/ChatArea";
import BigToast from "@/components/BigToast";
import { useGameSound } from "@/lib/use-game-sound";
import { GameTable } from "@/features/game-table/components/GameTable";

export default function GameMain({
  serverState,
  act,
  actionPending,
}: {
  serverState: PublicGameState;
  act: (action: MultiplayerAction, data?: unknown) => void;
  actionPending: boolean;
}) {
  const playerId = serverState.viewerId;
  const { width, height } = useWindowSize();
  const reducedMotion = useReducedMotion();
  const { toastInfo } = useGameToast();
  const { playWoosh, playWin, playDingDong } = useGameSound();

  const playingPlayer = serverState.players.find((p) => p.isPlaying);
  const isMePlaying = playingPlayer?.id === playerId;
  const gameOver = serverState.gameStage === "stage:game-over";
  const viewer = serverState.players.find((player) => player.id === playerId);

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
      <Flex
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
        {serverState.gameStage === "stage:lobby" && viewer?.isHost && (
          <Button
            size="xs"
            colorPalette="green"
            onClick={() => act("start")}
            disabled={actionPending}
          >
            Start game
          </Button>
        )}
      </Flex>

      <GameTable
        state={serverState}
        actionPending={actionPending}
        onAction={act}
      />

      <Box
        position={{ base: "static", lg: "fixed" }}
        bottom="2"
        left="2"
        zIndex="7"
        w={{ base: "100%", lg: "min(320px, 100%)" }}
      >
        <ChatArea
          messages={serverState.messages}
          act={act}
          disabled={actionPending}
        />
      </Box>

      <Confetti
        width={width}
        height={height}
        recycle={false}
        run={gameOver && !reducedMotion}
        style={{ maxWidth: "100%" }}
      />

      <BigToast message={gameOver ? "Game over" : undefined} />
    </Box>
  );
}
