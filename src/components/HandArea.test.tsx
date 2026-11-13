// @vitest-environment happy-dom

import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import HandArea from "./HandArea";

vi.mock("@/lib/use-game-toast", () => ({
  useGameToast: () => ({ toastInfo: vi.fn() }),
}));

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

    expect(screen.getByAltText("front").getAttribute("src")).toBe(
      "/img/nana/card_7.png",
    );
  });

  it("keeps the same hidden card face-down for an opponent", () => {
    renderHand(false);

    expect(screen.queryByAltText("front")).toBeNull();
    expect(screen.getByAltText("back")).toBeDefined();
  });
});
