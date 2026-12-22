import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

describe("colour contrast of every text pair the screens use (WCAG AA)", () => {
  const css = readFileSync("app/globals.css", "utf8");
  const token = (name: string) => {
    const m = css.match(new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`));
    if (!m) throw new Error(`token ${name} missing`);
    return m[1];
  };
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a: string, b: string) => {
    const [x, y] = [lum(token(a)), lum(token(b))].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  // [foreground, background, minimum]. 4.5 for text, 3 for control edges and the progress dots.
  const PAIRS: [string, string, number][] = [
    ["text", "bg", 4.5], ["muted", "bg", 4.5], ["subtle", "bg", 4.5], ["rust", "bg", 4.5],
    ["text", "surface", 4.5], ["muted", "surface", 4.5], ["subtle", "surface", 4.5], ["rust", "surface", 4.5],
    ["text", "surface-2", 4.5], ["muted", "surface-2", 4.5], ["subtle", "surface-2", 4.5],
    ["dim-text", "bg-dim", 4.5], ["dim-muted", "bg-dim", 4.5], ["dim-subtle", "bg-dim", 4.5],
    ["dim-muted", "dim-surface", 4.5],
    ["bg", "text", 4.5], // primary button label, current tab
    ["lit", "lit-text", 4.5], // primary button on the feedback screen
    ["on-yellow", "yellow", 4.5], ["muted", "yellow", 4.5], // "Your one fix" text on yellow
    ["lit-text", "lit", 4.5], ["lit-muted", "lit", 4.5], ["rust", "lit", 4.5], ["lit-text", "lit-surface", 4.5], ["lit-muted", "lit-surface", 4.5],
    ["control", "bg", 3], ["control", "surface", 3], ["dim-control", "dim-surface", 3], // input, checkbox and camera icon edges
    ["text", "yellow", 3], ["yellow", "bg-dim", 3], // record button: its black ring on cream, its yellow on teal
  ];
  test.each(PAIRS)("%s on %s ≥ %s:1", (fg, bg, min) => {
    const r = ratio(fg, bg);
    console.log(`contrast ${fg.padEnd(11)} on ${bg.padEnd(12)} ${token(fg)} / ${token(bg)} = ${r.toFixed(2)}:1 (min ${min})`);
    expect(r).toBeGreaterThanOrEqual(min);
  });
});
