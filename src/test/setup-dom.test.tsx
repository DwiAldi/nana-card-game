// @vitest-environment happy-dom

import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";

test("renders a native button", () => {
  render(<button>Ready</button>);

  expect(screen.getByRole("button", { name: "Ready" })).toBeDefined();
});
