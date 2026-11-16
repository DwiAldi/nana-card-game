import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

test("reduces picker columns before 44px choices can overlap in narrow containers", () => {
  const css = readFileSync("src/features/reactions/reactions.module.css", "utf8");
  expect(css.match(/\.picker\s*\{([^}]+)\}/)?.[1]).toMatch(/container-type:\s*inline-size/);
  expect(css).toMatch(/@container\s*\(max-width:\s*11rem\)\s*\{\s*\.choices\s*\{\s*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  expect(css).toMatch(/@container\s*\(max-width:\s*7rem\)\s*\{\s*\.choices\s*\{\s*grid-template-columns:\s*1fr/);
});
