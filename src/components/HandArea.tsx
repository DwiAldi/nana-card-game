"use client";

import React from "react";
import NanaCard from "@/components/NanaCard";
import { Box, HStack } from "@chakra-ui/react";
import { DisplayCard } from "@/types";

const HandArea = ({
  isMe = false,
  cards,
}: {
  isMe: boolean;
  cards: DisplayCard[] | undefined;
}) => {
  return (
    <HStack
      h={{ base: "auto", lg: "136px" }}
      w="-webkit-fill-available"
      minW="0"
      padding="8px"
      gap="4px"
      align="center"
      justify="flex-start"
    >
      {cards?.map((card) => (
        <Box
          key={card.id}
          height={{ base: "auto", lg: "100%" }}
          // From the lg breakpoint up the card fills the row exactly as it
          // did before, so the desktop table is unchanged. Below it the card
          // gets a fixed base width and shrinks to fit the viewport.
          width={{ base: "48px", lg: "100%" }}
          maxWidth="90px"
          // On a phone the card keeps its 3:4 proportion as it shrinks, so a
          // full hand stays inside the viewport instead of overflowing. The
          // desktop card keeps its original fixed height instead.
          aspectRatio={{ base: "3 / 4", lg: "auto" }}
          position="relative"
        >
          <NanaCard
            style={{
              position: "absolute",
              top: !isMe && card.isRevealed ? "-32px" : "0",
            }}
            onClick={() => undefined}
            cardId={card.id}
            number={card.number}
            isRevealed={isMe || card.isRevealed}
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
      <Box height="100%" width={{ base: "0", lg: "50%" }} />
    </HStack>
  );
};

export default HandArea;
