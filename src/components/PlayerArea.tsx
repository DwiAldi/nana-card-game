"use client";

import React, { useEffect, useEffectEvent } from "react";
import {
  VStack,
  HStack,
  Button,
  Center,
  Text,
} from "@chakra-ui/react";
import PlayerInfo from "@/components/PlayerInfo";
import HandArea from "@/components/HandArea";
import CollectionArea from "@/components/CollectionArea";
import { MultiplayerAction, PublicPlayer } from "@/types";
import { useGameSound } from "@/lib/use-game-sound";

const PlayerArea = ({
  isMe = false,
  player,
  act,
  disabled = false,
}: {
  isMe?: boolean;
  player: PublicPlayer | undefined;
  act: (action: MultiplayerAction, data?: unknown) => void;
  disabled?: boolean;
}) => {
  const { playWoosh, playSuccess } = useGameSound();
  // Every card in the viewer's own hand is visible in their private
  // projection. Only opponent/table reveals should drive the reveal sound.
  const revealedCount = isMe ? 0 : player?.hand.filter((card) => card.isRevealed).length;
  const collectionCount = player?.collection?.length;
  const playRevealSound = useEffectEvent(playWoosh);
  const playCollectionSound = useEffectEvent(playSuccess);

  useEffect(() => {
    if (revealedCount && revealedCount > 0) playRevealSound();
  }, [revealedCount]);

  useEffect(() => {
    if (collectionCount && collectionCount > 0) playCollectionSound();
  }, [collectionCount]);

  if (!player) {
    return (
      <Center
        css={{
          // width: "576px",
          width: "100%",
          height: "256px",
          backgroundColor: "transparent",
          padding: "8px",
          borderRadius: "8px",
        }}
      >
        <Text color="white" fontSize="xl">
          Waiting for a player
        </Text>
      </Center>
    );
  }

  return (
    <VStack
      css={{
        // width: "576px",
        width: "100%",
        height: "256px",
        backgroundColor: "transparent",
        padding: "8px",
        borderRadius: "8px",
      }}
    >
      <Center
        css={{
          width: "-webkit-fill-available",
          // The seat header holds a 200px identity block and a 220px
          // collection strip. It wraps onto two rows whenever the seat is
          // narrower than the two blocks together, so the row never pushes
          // the seat wider than its column.
          height: { base: "auto", lg: "78px" },
          paddingX: "12px",
          flexWrap: "wrap",
          gap: "8px",
          justifyContent: "flex-start",
          maxWidth: "100%",
        }}
      >
        <PlayerInfo seatNumber={player.seat} player={player}></PlayerInfo>
        <CollectionArea cards={player.collection} />
      </Center>

      {player.hand && player.hand.length > 0 && (
        <HStack w="-webkit-fill-available" gap="4px" maxWidth="100%">
          <Button
            colorPalette="gray"
            size="sm"
            whiteSpace="normal"
            width={{ base: "28px", lg: "32px" }}
            height={{ base: "72px", lg: "90px" }}
            writingMode="vertical-rl"
            onClick={() =>
              act("reveal-player", {
                targetPlayerId: player?.id,
                minMax: "min",
              })
            }
            disabled={disabled}
          >
            Lowest
          </Button>
          <HandArea isMe={isMe} cards={player.hand}></HandArea>
          <Button
            colorPalette="gray"
            size="sm"
            whiteSpace="normal"
            width={{ base: "28px", lg: "32px" }}
            height={{ base: "72px", lg: "90px" }}
            writingMode="vertical-rl"
            onClick={() =>
              act("reveal-player", {
                targetPlayerId: player?.id,
                minMax: "max",
              })
            }
            disabled={disabled}
          >
            Highest
          </Button>
        </HStack>
      )}
    </VStack>
  );
};

export default PlayerArea;
