// @vitest-environment happy-dom

import NanaCard from "@/components/NanaCard";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, test, vi } from "vitest";

const renderCard = (card: ReactNode) =>
  render(<ChakraProvider value={defaultSystem}>{card}</ChakraProvider>);

describe("NanaCard", () => {
  test("renders an actionable card as a named native button", () => {
    const onClick = vi.fn();

    renderCard(
      <NanaCard
        cardId="public-7"
        number={7}
        isRevealed
        w="90px"
        h="120px"
        interactive
        selected
        label="Select public card 7"
        onClick={onClick}
      />,
    );

    const card = screen.getByRole("button", { name: "Select public card 7" });
    expect(card.getAttribute("aria-pressed")).toBe("true");

    card.click();
    expect(onClick).toHaveBeenCalledWith("public-7");
  });

  test("disables an actionable card with native semantics", () => {
    renderCard(
      <NanaCard
        cardId="public-hidden"
        isRevealed={false}
        w="90px"
        h="120px"
        interactive
        disabled
        label="Reveal public card"
        onClick={() => undefined}
      />,
    );

    expect(
      (screen.getByRole("button", { name: "Reveal public card" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  test("keeps display-only cards out of the tab order", () => {
    renderCard(
      <NanaCard
        cardId="opponent-hidden"
        isRevealed={false}
        w="90px"
        h="120px"
        interactive={false}
        label="Hidden opponent card"
        onClick={() => undefined}
      />,
    );

    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("img", { name: "Hidden opponent card" })).toBeDefined();
  });
});
