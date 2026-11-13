import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

const source = (path: string) => readFileSync(path, "utf8");

describe("utility control labels", () => {
  test("names rules and source-code controls by their real actions", () => {
    expect(source("src/components/GameRuleButton.tsx")).toContain(
      'aria-label="Open game rules"',
    );
    expect(source("src/app/page.tsx")).toContain(
      'aria-label="Open NANA source code on GitHub"',
    );
  });

  test("groups room utility controls in a named navigation", () => {
    const roomPage = source("src/app/[id]/page.tsx");
    expect(roomPage).toContain('as="nav"');
    expect(roomPage).toContain('aria-label="Game controls"');
    expect(roomPage).toContain('top={{ base: "3.6rem", lg: "16px" }}');
  });

  test("keeps chat in normal flow below the desktop table breakpoint", () => {
    expect(source("src/components/GameMain.tsx")).toContain(
      'position={{ base: "static", lg: "fixed" }}',
    );
  });
});
