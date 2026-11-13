"use client";

import React, { useEffect, useEffectEvent } from "react";
import {
  Box,
  Button,
  Flex,
  HStack,
  Tag,
  Text,
  VStack,
} from "@chakra-ui/react";
import { MultiplayerAction, PublicGameState } from "@/types";
import PlayerArea from "@/components/PlayerArea";
import PublicArea from "@/components/PublicArea";
import { calculateDisplayPlayerIndices } from "@/lib/game-helper";
import { useGameToast } from "@/lib/use-game-toast";
import Confetti from "react-confetti";
import { useWindowSize } from "@/lib/use-window-size";
import ChatArea from "@/components/ChatArea";
import BigToast from "@/components/BigToast";
import { useGameSound } from "@/lib/use-game-sound";

export default function GameMain({
  serverState,
  act,
  actionPending,
}: {
  serverState: PublicGameState;
  act: (action: MultiplayerAction, data?: unknown) => void;
  actionPending: boolean;
}) {
  // hooks
  const playerId = serverState.viewerId;
  const { width, height } = useWindowSize();

  const { toastInfo } = useGameToast();
  const { playWoosh, playWin, playDingDong } = useGameSound();

  // calculations
  const playingPlayer = serverState.players.find((p) => p.isPlaying);
  const isMePlaying = playingPlayer?.id === playerId;
  const gameBgColor = isMePlaying ? "green.700" : "gray.700";
  const displayPlayerIndices = calculateDisplayPlayerIndices(
    playerId,
    serverState.players,
  );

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

  const bigToastMessage =
    serverState.gameStage === "stage:game-over"
      ? "Game over"
      : playingPlayer
        ? isMePlaying
          ? "Your turn"
          : `${playingPlayer.name}'s turn`
        : undefined;

  // effects
  useEffect(() => {
    announceCurrentPlayer();
  }, [playingPlayer?.id]);

  useEffect(() => {
    announceGameStage();
  }, [serverState.gameStage]);

  // render
  return (
    <Flex
      // 100% instead of 100vw: the viewport width includes the vertical
      // scrollbar, which would make the table wider than the space it has.
      w="100%"
      minH="100vh"
      h={{ base: "auto", lg: "100vh" }}
      bgColor={gameBgColor}
      position="relative"
      // Below the lg breakpoint the three player columns stack into one
      // scrolling column, so a phone lays out at its own width instead of
      // being squeezed into a three-column desktop grid.
      direction={{ base: "column", lg: "row" }}
      align="center"
      justify="space-evenly"
      gap={{ base: "16px", lg: "0" }}
      // On a phone the table starts below the fixed control buttons in the
      // top left corner, so no seat control sits underneath them.
      pt={{ base: "64px", lg: 0 }}
    >
      <VStack
        position="fixed"
        top="16px"
        right="16px"
      >
        <HStack>
          <Text color="white">Game ID:</Text>
          <Tag.Root
            colorPalette="gray"
            cursor="pointer"
            onClick={() => {
              const joinUrl = `${window.location.origin}?join=${serverState.gameId}`;
              navigator.clipboard.writeText(joinUrl);
              toastInfo("Invite link copied to clipboard");
            }}
          >
            <Tag.Label>{serverState.gameId}</Tag.Label>
          </Tag.Root>
        </HStack>
        {serverState.gameStage === "stage:lobby" &&
          serverState.players.find((player) => player.id === playerId)?.isHost && <Button
          colorPalette="blue"
          onClick={() => act("start")}
          disabled={actionPending}
        >
          Start game
        </Button>}
      </VStack>

      <VStack
        w={{ base: "100%", lg: "auto" }}
        flex={{ base: "0 0 auto", lg: 3 }}
        h={{ base: "auto", lg: "100vh" }}
        gap="16px"
        justifyContent="center"
      >
        <PlayerArea
          player={serverState.players[displayPlayerIndices[2]]}
          act={act}
          disabled={actionPending}
        ></PlayerArea>
        <PlayerArea
          player={serverState.players[displayPlayerIndices[1]]}
          act={act}
          disabled={actionPending}
        ></PlayerArea>
      </VStack>

      <VStack
        w={{ base: "100%", lg: "auto" }}
        flex={{ base: "0 0 auto", lg: 4 }}
        h={{ base: "auto", lg: "100vh" }}
        justifyContent="center"
      >
        <PlayerArea
          player={serverState.players[displayPlayerIndices[3]]}
          act={act}
          disabled={actionPending}
        ></PlayerArea>

        <VStack
          // w="576px"
          w="100%"
          h="400px"
          padding="24px"
          bgColor={gameBgColor}
          borderRadius="16px"
          justifyContent="center"
        >
          <Text color="white">Public area</Text>
          {serverState?.publicCards && (
            <PublicArea cards={serverState?.publicCards} act={act}></PublicArea>
          )}
        </VStack>

        <PlayerArea
          isMe={true}
          player={serverState.players[displayPlayerIndices[0]]}
          act={act}
          disabled={actionPending}
        ></PlayerArea>
      </VStack>

      <VStack
        w={{ base: "100%", lg: "auto" }}
        flex={{ base: "0 0 auto", lg: 3 }}
        h={{ base: "auto", lg: "100vh" }}
        gap="16px"
        justifyContent="center"
      >
        <PlayerArea
          player={serverState.players[displayPlayerIndices[4]]}
          act={act}
          disabled={actionPending}
        ></PlayerArea>
        <PlayerArea
          player={serverState.players[displayPlayerIndices[5]]}
          act={act}
          disabled={actionPending}
        ></PlayerArea>
      </VStack>

      <Box
        // On a phone the chat joins the scrolling column instead of floating
        // over the table, so it can never cover a seat control.
        position={{ base: "static", lg: "fixed" }}
        bottom="2"
        left="2"
        w={{ base: "100%", lg: "auto" }}
      >
        {/*<Text color="white">*/}
        {/*  Server state: {serverState.gameStage} - {serverState.gameSubStage} -{" "}*/}
        {/*  {serverState.timestamp}*/}
        {/*</Text>*/}
        <ChatArea messages={serverState.messages} act={act} disabled={actionPending}></ChatArea>
      </Box>

      <Confetti
        width={width}
        height={height}
        recycle={false}
        run={serverState?.gameStage === "stage:game-over"}
        // The canvas is sized from the window, which includes the vertical
        // scrollbar. Capping it at the table width keeps it from pushing the
        // layout wider than the space it has.
        style={{ maxWidth: "100%" }}
        // onConfettiComplete={() => setRoundStage("")}
      />

      <BigToast message={bigToastMessage}></BigToast>
    </Flex>
  );
}
