"use client";

import React, { useEffect, useEffectEvent } from "react";
import { Box, VStack, HStack, Button, Center, Text } from "@chakra-ui/react";
import { Player } from "@/types";
import { useGameSound } from "@/lib/use-game-sound";
import { useTranslation } from "@/i18n/index";
import NanaCard from "@/components/NanaCard";
import CollectionArea from "@/components/CollectionArea";
import PlayerInfo from "@/components/PlayerInfo";

interface LocalPlayerAreaProps {
  player: Player;
  isMe?: boolean;
  onRevealCard: (playerId: string, minMax: "min" | "max") => void;
  isMyTurn: boolean;
  compact?: boolean;
}

const LocalPlayerArea = ({
  player,
  isMe = false,
  onRevealCard,
  isMyTurn,
  compact = false,
}: LocalPlayerAreaProps) => {
  const { playWoosh, playSuccess } = useGameSound();
  const { t } = useTranslation();
  const revealedCount =
    player?.hand?.filter((card) => card.isRevealed).length || 0;
  const collectionCount = player?.collection?.length || 0;

  const playRevealSound = useEffectEvent(playWoosh);
  const playCollectionSound = useEffectEvent(playSuccess);

  useEffect(() => {
    if (revealedCount > 0) {
      playRevealSound();
    }
  }, [revealedCount]);

  useEffect(() => {
    if (collectionCount > 0) {
      playCollectionSound();
    }
  }, [collectionCount]);

  if (!player) {
    return null;
  }

  const cardWidth = compact ? "70px" : "90px";
  const cardHeight = compact ? "93px" : "120px";
  const buttonHeight = compact ? "70px" : "90px";

  return (
    <VStack
      // On a phone the seat fills the width of the column it sits in; from
      // the lg breakpoint up it keeps the original panel sizes.
      w={{ base: "100%", lg: compact ? "auto" : "100%" }}
      minW={{ base: "0", lg: compact ? "280px" : "auto" }}
      maxW={{ base: "100%", lg: compact ? "350px" : "100%" }}
      bg="blackAlpha.300"
      p="8px"
      borderRadius="12px"
      border={player.isPlaying ? "2px solid" : "none"}
      borderColor={player.isPlaying ? "green.400" : "transparent"}
    >
      {/* Player info and collection */}
      <HStack
        w="100%"
        justify="space-between"
        px="4px"
        // The collection strip drops below the identity block when the seat
        // is too narrow for both.
        flexWrap="wrap"
        gap="8px"
        align="center"
      >
        <PlayerInfo seatNumber={player.seat} player={player} />
        <CollectionArea cards={player.collection || []} />
      </HStack>

      {/* Hand area with min/max buttons */}
      {player.hand && player.hand.length > 0 && (
        <HStack w="100%" justify="center" gap="4px" maxW="100%">
          <Button
            colorPalette="gray"
            size="sm"
            h={{ base: "64px", lg: buttonHeight }}
            w={{ base: "26px", lg: "32px" }}
            writingMode="vertical-rl"
            onClick={() => onRevealCard(player.id, "min")}
            disabled={!isMyTurn}
            opacity={isMyTurn ? 1 : 0.6}
          >
            {t("SELECT_MIN")}
          </Button>

          <HStack
            flex={1}
            minW="0"
            h={{ base: "auto", lg: compact ? "100px" : "136px" }}
            p="8px"
            // Room for the revealed card of the viewer, which peeks above
            // its slot.
            pt={{ base: "24px", lg: "8px" }}
            justify="center"
            align="flex-start"
            gap="4px"
            // On a phone the hand wraps onto several rows so every card
            // stays inside the viewport.
            flexWrap={{ base: "wrap", lg: "nowrap" }}
            overflow={{ base: "visible", lg: "hidden" }}
          >
            {player.hand.map((card) => (
              <Box
                key={card.id}
                position="relative"
                h={{ base: "auto", lg: cardHeight }}
                w={{ base: "48px", lg: "100%" }}
                maxW={cardWidth}
                // The card keeps its 3:4 proportion while it shrinks on a
                // phone.
                aspectRatio={{ base: "3 / 4", lg: "auto" }}
                flexShrink="0"
                // From the lg breakpoint up the card keeps its original fixed
                // size and overlaps its slot, exactly as before.
                css={{ "& > div": { minWidth: { base: "0px", lg: cardWidth } } }}
              >
                <NanaCard
                  style={{
                    position: "absolute",
                    top: isMe && card.isRevealed ? "-24px" : "0",
                  }}
                  onClick={() => {}}
                  cardId={card.id}
                  number={card.number}
                  isRevealed={isMe ? true : card.isRevealed}
                  interactive={false}
                  label={
                    isMe || card.isRevealed
                      ? `Card ${card.number}`
                      : "Hidden player card"
                  }
                  w="100%"
                  h="100%"
                />
              </Box>
            ))}
          </HStack>

          <Button
            colorPalette="gray"
            size="sm"
            h={{ base: "64px", lg: buttonHeight }}
            w={{ base: "26px", lg: "32px" }}
            writingMode="vertical-rl"
            onClick={() => onRevealCard(player.id, "max")}
            disabled={!isMyTurn}
            opacity={isMyTurn ? 1 : 0.6}
          >
            {t("SELECT_MAX")}
          </Button>
        </HStack>
      )}

      {/* Show message if no cards */}
      {(!player.hand || player.hand.length === 0) && (
        <Center h="100px">
          <Text color="gray.400">{t("NO_HAND_CARDS")}</Text>
        </Center>
      )}
    </VStack>
  );
};

export default LocalPlayerArea;
