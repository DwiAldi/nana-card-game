import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

test.each(["home/home.module.css", "lobby/lobby.module.css"])(
  "%s uses the same felt surface as the game table",
  (path) => {
    const css = readFileSync(`src/features/${path}`, "utf8");
    const table = readFileSync("src/features/game-table/components/game-table.module.css", "utf8");
    const background = (source: string) => source.match(/background:\s*([^;]+);/)?.[1];
    expect(background(css)).toBe(background(table));
    expect(background(css)).toContain('var(--nana-night-felt) url("/img/table/nana-felt.webp")');
  },
);
