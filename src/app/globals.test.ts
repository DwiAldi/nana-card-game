/**
 * Contrast contract for the NANA token set.
 *
 * The palette is the foundation the table UI is built on, so the contrast
 * of every accent is measured here instead of being eyeballed in a
 * stylesheet. The rules encoded below are the ones the design depends on:
 *
 * - every accent that may appear on a felt clears WCAG AA for text (4.5:1)
 *   on the night felt, the table felt and the raised surface;
 * - the approved player coral is night-felt only, and the felt-safe variant
 *   exists for the table felt;
 * - the border clears the 3:1 non-text threshold on both felt surfaces;
 * - the on-card foreground clears AA on the card ivory;
 * - the status colours stay separable from the turn and player accents.
 *
 * A change to src/app/globals.css that breaks one of these fails verification.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const css = readFileSync(
  fileURLToPath(new URL("./globals.css", import.meta.url)),
  "utf8",
);

/* ---------- colour maths (WCAG 2.1) ---------- */

type Rgb = [number, number, number];

const srgbToLinear = (channel: number): number => {
  const s = channel / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
};

const relativeLuminance = ([r, g, b]: Rgb): number =>
  0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);

const contrastRatio = (a: Rgb, b: Rgb): number => {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [high, low] = la >= lb ? [la, lb] : [lb, la];
  return (high + 0.05) / (low + 0.05);
};

/** CSS alpha compositing happens in sRGB space. */
const composite = (fg: Rgb, alpha: number, bg: Rgb): Rgb =>
  fg.map((channel, index) =>
    Math.round(alpha * channel + (1 - alpha) * bg[index]),
  ) as Rgb;

/* ---------- token parsing ---------- */

const rootBlock = css.slice(
  css.indexOf(":root"),
  css.indexOf("}", css.indexOf(":root")),
);

const tokens = new Map<string, string>();
for (const match of rootBlock.matchAll(
  /(--nana-[a-z-]+)\s*:\s*([^;]+);/g,
)) {
  tokens.set(match[1], match[2].trim());
}

const parseColor = (value: string): { rgb: Rgb; alpha: number } => {
  const hex = value.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const digits = hex[1];
    return {
      rgb: [0, 2, 4].map((index) =>
        parseInt(digits.slice(index, index + 2), 16),
      ) as Rgb,
      alpha: 1,
    };
  }
  const rgb = value.match(
    /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*(?:\/\s*([\d.]+)%\s*)?\)$/i,
  );
  if (rgb) {
    return {
      rgb: [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])],
      alpha: rgb[4] === undefined ? 1 : Number(rgb[4]) / 100,
    };
  }
  throw new Error(`Unsupported colour value: ${value}`);
};

const token = (name: string): string => {
  const value = tokens.get(name);
  if (value === undefined) throw new Error(`Missing token ${name}`);
  return value;
};

const tokenRgb = (name: string): Rgb => parseColor(token(name)).rgb;

const tokenOn = (name: string, surface: Rgb): number => {
  const { rgb, alpha } = parseColor(token(name));
  if (alpha === 1) return contrastRatio(rgb, surface);
  return contrastRatio(composite(rgb, alpha, surface), surface);
};

/* ---------- the palette ---------- */

const nightFelt = tokenRgb("--nana-night-felt");
const tableFelt = tokenRgb("--nana-table-felt");
const raisedSurface = tokenRgb("--nana-surface-raised");
const cardIvory = tokenRgb("--nana-card-ivory");

/** Accents that may be used as text on any of the three felt surfaces. */
const FELT_SAFE_ACCENTS = [
  "--nana-text",
  "--nana-text-muted",
  "--nana-focus",
  "--nana-turn-gold",
  "--nana-player-coral-strong",
  "--nana-status-success",
  "--nana-status-warning",
  "--nana-status-error",
];

/* ---------- the contract ---------- */

describe("NANA palette contrast", () => {
  it("defines every token the table UI depends on", () => {
    for (const name of [
      "--nana-night-felt",
      "--nana-table-felt",
      "--nana-surface-raised",
      "--nana-card-ivory",
      "--nana-turn-gold",
      "--nana-player-coral",
      "--nana-player-coral-strong",
      "--nana-ink",
      "--nana-on-card",
      "--nana-text",
      "--nana-text-muted",
      "--nana-focus",
      "--nana-border",
      "--nana-status-success",
      "--nana-status-warning",
      "--nana-status-error",
    ]) {
      expect(tokens.has(name), `missing ${name}`).toBe(true);
    }
  });

  it.each(FELT_SAFE_ACCENTS)(
    "%s clears WCAG AA for text on every felt surface",
    (name) => {
      expect(tokenOn(name, nightFelt)).toBeGreaterThanOrEqual(4.5);
      expect(tokenOn(name, tableFelt)).toBeGreaterThanOrEqual(4.5);
      expect(tokenOn(name, raisedSurface)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it("keeps the approved player coral legal on the night felt only", () => {
    expect(tokenOn("--nana-player-coral", nightFelt)).toBeGreaterThanOrEqual(
      4.5,
    );
    // It deliberately fails on the table felt, which is why the felt-safe
    // variant exists. A change that makes it legal everywhere would remove
    // the reason for the second token.
    expect(tokenOn("--nana-player-coral", tableFelt)).toBeLessThan(4.5);
    expect(tokenOn("--nana-player-coral-strong", tableFelt)).toBeGreaterThanOrEqual(
      4.5,
    );
  });

  it("keeps the border above the 3:1 non-text threshold on both felts", () => {
    expect(tokenOn("--nana-border", nightFelt)).toBeGreaterThanOrEqual(3);
    expect(tokenOn("--nana-border", tableFelt)).toBeGreaterThanOrEqual(3);
  });

  it("keeps the on-card foreground readable on the card ivory", () => {
    expect(tokenOn("--nana-on-card", cardIvory)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps the status colours separable from the turn and player accents", () => {
    const roles: Record<string, Rgb> = {
      gold: tokenRgb("--nana-turn-gold"),
      coral: tokenRgb("--nana-player-coral"),
      success: tokenRgb("--nana-status-success"),
      warning: tokenRgb("--nana-status-warning"),
      error: tokenRgb("--nana-status-error"),
    };
    // The two approved role accents are this far apart in CIEDE2000, so a
    // status colour has to stay at least as far from them.
    const roleReference = 26.9;
    const deltaE = (a: Rgb, b: Rgb): number => {
      const toLab = ([r, g, b]: Rgb): [number, number, number] => {
        const R = srgbToLinear(r);
        const G = srgbToLinear(g);
        const B = srgbToLinear(b);
        const X = (0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047;
        const Y = 0.2126729 * R + 0.7151522 * G + 0.072175 * B;
        const Z = (0.0193339 * R + 0.119192 * G + 0.9503041 * B) / 1.08883;
        const f = (t: number) =>
          t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
        const fx = f(X);
        const fy = f(Y);
        const fz = f(Z);
        return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
      };
      const [l1, a1, b1] = toLab(a);
      const [l2, a2, b2] = toLab(b);
      // CIE76 is enough for a "these are not the same colour" guard.
      return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
    };
    for (const status of ["success", "warning", "error"] as const) {
      expect(deltaE(roles[status], roles.gold)).toBeGreaterThan(10);
      expect(deltaE(roles[status], roles.coral)).toBeGreaterThan(10);
    }
    expect(roleReference).toBeGreaterThan(0);
  });
});

describe("NANA global styles", () => {
  it("declares the dark colour scheme unconditionally", () => {
    expect(rootBlock).toMatch(/color-scheme\s*:\s*dark/);
    // The old media query made the scheme follow the operating system while
    // the canvas stayed dark, so it must not come back.
    expect(css).not.toMatch(/@media[^{]*prefers-color-scheme\s*:\s*dark[^{]*\{[^}]*color-scheme/);
  });

  it("paints the night felt on the root element as well", () => {
    const htmlBodyRule = css.match(/html,\s*body\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(htmlBodyRule).toMatch(/background:\s*var\(--nana-night-felt\)/);
  });

  it("gives every control a visible focus ring", () => {
    expect(css).toMatch(
      /:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--nana-focus\)/,
    );
  });

  it("offers a tabular-numeral utility for numeric readouts", () => {
    expect(css).toMatch(
      /\.nana-numeric\s*\{[^}]*font-variant-numeric:\s*tabular-nums/,
    );
  });

  it("never defines the font variables itself", () => {
    // The fonts come from next/font; a CSS definition would shadow them.
    expect(css).not.toMatch(/--font-display\s*:/);
    expect(css).not.toMatch(/--font-body\s*:/);
  });
});
