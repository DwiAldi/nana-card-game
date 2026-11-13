"use client";

import { DisplayCard } from "@/types";
import { Box, HStack, Text } from "@chakra-ui/react";
import { motion } from "framer-motion";
import NanaCard from "@/components/NanaCard";

const CollectionArea = ({ cards }: { cards: DisplayCard[] }) => {
  const groupedCards = cards.reduce(
    (acc, card) => {
      if (card.number === undefined) return acc;
      if (!acc[card.number]) {
        acc[card.number] = [];
      }
      acc[card.number].push(card);
      return acc;
    },
    {} as { [key: string]: DisplayCard[] },
  );

  return (
    <HStack
      width={{ base: "auto", lg: "220px" }}
      maxWidth={{ base: "100%", lg: "220px" }}
      height={{ base: "auto", lg: "72px" }}
      minW="0"
      align="flex-start"
      // A full collection is wider than the seat header. On a phone the
      // cards wrap onto extra rows, on a wide screen the strip scrolls
      // sideways: either way no collected card is cut off by the viewport.
      flexWrap={{ base: "wrap", lg: "nowrap" }}
      overflowX={{ base: "visible", lg: "auto" }}
      overflowY={{ base: "visible", lg: "hidden" }}
      gap="0"
    >
      {cards.length > 0 && <Text color="white">Collected:</Text>}
      {Object.keys(groupedCards).map((key) => (
        <Box
          h="72px"
          w="45px"
          key={key}
          flexShrink="0"
          // The collected cards are absolutely positioned so they can fan
          // out; this keeps them inside their own slot instead of escaping
          // the seat header.
          position="relative"
        >
          {groupedCards[key].map((c, i) => (
            <motion.div
              key={c.id}
              animate={{ y: 4 * i }}
              transition={{ duration: 1 }}
              style={{ position: "absolute" }}
            >
              <NanaCard
                onClick={() => {}}
                cardId={c.id}
                number={c.number}
                isRevealed={true}
                interactive={false}
                label={`Collected card ${c.number}`}
                w="45px"
                h="60px"
              />
            </motion.div>
          ))}
        </Box>
      ))}
    </HStack>
  );
};

export default CollectionArea;
