"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  motion,
  useReducedMotion,
  useSpring,
  type Transition,
} from "framer-motion";
import { Box } from "@chakra-ui/react";
import Image from "next/image";

const spring: Transition = {
  type: "spring",
  stiffness: 300,
  damping: 40,
};

const cardAssetMap = new Map([
  ["1", "card_1.png"],
  ["2", "card_2.png"],
  ["3", "card_3.png"],
  ["4", "card_4.png"],
  ["5", "card_5.png"],
  ["6", "card_6.png"],
  ["7", "card_7.png"],
  ["8", "card_8.png"],
  ["9", "card_9.png"],
  ["10", "card_10.png"],
  ["11", "card_11.png"],
  ["12", "card_12.png"],
]);

const NanaCardBody = ({
  number,
  variant,
}: {
  number?: number;
  variant: "front" | "back";
}) => {
  const imgFileName = number === undefined ? undefined : cardAssetMap.get(String(number));
  return (
    <Box
      w="100%"
      h="100%"
      // bgColor={variant === "front" ? "orange" : "cyan"}
      border="1px solid gray"
      borderRadius="10px"
      overflow="hidden"
      position="relative"
    >
      {variant === "front" && imgFileName ? (
        <Image
          fill
          sizes="90px"
          style={{ objectFit: "fill" }}
          src={`/img/nana/${imgFileName}`}
          alt=""
        />
      ) : (
        <Image
          fill
          sizes="90px"
          style={{ objectFit: "fill" }}
          src="/img/nana/card_back.png"
          alt=""
        />
      )}
    </Box>
  );
};

const NanaCard = ({
  cardId,
  number,
  w,
  h,
  onClick,
  isRevealed,
  interactive = true,
  selected = false,
  disabled = false,
  label,
  // onFlipToFront,
  // onFlipToBack,
  style,
}: {
  cardId: string;
  number?: number;
  w: string;
  h: string;
  style?: React.CSSProperties;
  onClick: (cardId: string) => void;
  isRevealed: boolean;
  interactive?: boolean;
  selected?: boolean;
  disabled?: boolean;
  label: string;
  // onFlipToFront: any;
  // onFlipToBack: any;
}) => {
  const [rotateXaxis, setRotateXaxis] = useState(0);
  const [rotateYaxis, setRotateYaxis] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const showFace = isRevealed && number !== undefined;
  const reducedMotion = useReducedMotion();

  const handleMouseMove = (event: React.MouseEvent<HTMLDivElement>) => {
    const element = ref.current;
    if (!element) return;
    const elementRect = element.getBoundingClientRect();
    const elementWidth = elementRect.width;
    const elementHeight = elementRect.height;
    const elementCenterX = elementWidth / 2;
    const elementCenterY = elementHeight / 2;
    const mouseX = event.clientY - elementRect.y - elementCenterY;
    const mouseY = event.clientX - elementRect.x - elementCenterX;
    const degreeX = (mouseX / elementWidth) * 20; //The number is the rotation factor
    const degreeY = (mouseY / elementHeight) * 20; //The number is the rotation factor
    setRotateXaxis(degreeX);
    setRotateYaxis(degreeY);
  };

  const handleMouseEnd = () => {
    setRotateXaxis(0);
    setRotateYaxis(0);
  };

  const dx = useSpring(0, spring);
  const dy = useSpring(0, spring);

  useEffect(() => {
    dx.set(reducedMotion ? 0 : -rotateXaxis);
    dy.set(reducedMotion ? 0 : rotateYaxis);
  }, [dx, dy, reducedMotion, rotateXaxis, rotateYaxis]);

  const cardTransition: Transition = reducedMotion
    ? { duration: 0.15, ease: "linear" }
    : spring;

  const cardBody = (
    <motion.div
      ref={ref}
      whileHover={reducedMotion || disabled || !interactive ? undefined : { scale: 1.04 }}
      onMouseMove={reducedMotion ? undefined : handleMouseMove}
      onMouseLeave={reducedMotion ? undefined : handleMouseEnd}
      transition={cardTransition}
      style={{
        width: "100%",
        height: "100%",
        rotateX: dx,
        rotateY: dy,
      }}
    >
      <div
        style={{
          perspective: "1200px",
          transformStyle: "preserve-3d",
          width: "100%",
          height: "100%",
        }}
      >
        <motion.div
          animate={{ rotateY: showFace ? -180 : 0 }}
          transition={cardTransition}
          style={{
            width: "100%",
            height: "100%",
            zIndex: showFace ? 0 : 1,
            backfaceVisibility: "hidden",
            position: "absolute",
          }}
        >
          <NanaCardBody variant="back" />
        </motion.div>
        {showFace && (
          <motion.div
            initial={{ rotateY: reducedMotion ? 0 : 180 }}
            animate={{ rotateY: 0 }}
            transition={cardTransition}
            style={{
              width: "100%",
              height: "100%",
              zIndex: 1,
              backfaceVisibility: "hidden",
              position: "absolute",
            }}
          >
            <NanaCardBody number={number} variant="front" />
          </motion.div>
        )}
      </div>
    </motion.div>
  );

  const wrapperStyle: React.CSSProperties = {
    ...style,
    perspective: "1200px",
    transformStyle: "preserve-3d",
    width: w,
    height: h,
    cursor: interactive ? (disabled ? "not-allowed" : "pointer") : "default",
    border: selected ? "3px solid var(--nana-turn-gold)" : 0,
    borderRadius: "12px",
    background: "transparent",
    padding: 0,
  };

  if (interactive) {
    return (
      <motion.button
        type="button"
        layoutId={cardId}
        aria-label={label}
        aria-pressed={selected}
        disabled={disabled}
        onClick={() => onClick(cardId)}
        transition={cardTransition}
        style={wrapperStyle}
      >
        {cardBody}
      </motion.button>
    );
  }

  return (
    <motion.div
      layoutId={cardId}
      role="img"
      aria-label={label}
      transition={cardTransition}
      style={wrapperStyle}
    >
      {cardBody}
    </motion.div>
  );
};

export default NanaCard;
