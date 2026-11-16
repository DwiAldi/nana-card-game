import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

test("bounds lobby seat copy when mobile seats use start-aligned columns", () => {
  const css = readFileSync("src/features/lobby/lobby.module.css", "utf8");
  const seatText = css.match(/\.seatText\s*\{([^}]+)\}/)?.[1];

  // min-width alone does not constrain a start-aligned column flex item.
  // The browser matrix also checks actual name bounds at 390px and 195px.
  expect(seatText).toMatch(/max-width:\s*100%/);
  expect(seatText).toMatch(/overflow-wrap:\s*anywhere/);
});
