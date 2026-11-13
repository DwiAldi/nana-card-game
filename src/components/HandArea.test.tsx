// @vitest-environment happy-dom

import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import HandArea from "./HandArea";

const renderHand = (isMe: boolean) =>
  render(
    <ChakraProvider value={defaultSystem}>
      <HandArea
        isMe={isMe}
        cards={[{ id: "known-seven", isRevealed: false, number: 7 }]}
      />
    </ChakraProvider>,
  );

describe("HandArea", () => {
  it("shows a viewer-owned known card face-up without marking it publicly revealed", () => {
    renderHand(true);

    const card = screen.getByRole("img", { name: "Card 7" });
    expect(card.querySelector('img[src="/img/nana/card_7.png"]')).not.toBeNull();
  });

  it("keeps the same hidden card face-down for an opponent", () => {
    renderHand(false);

    const card = screen.getByRole("img", { name: "Hidden player card" });
    expect(card.querySelector('img[src="/img/nana/card_7.png"]')).toBeNull();
    expect(card.querySelector('img[src="/img/nana/card_back.png"]')).not.toBeNull();
  });
});
