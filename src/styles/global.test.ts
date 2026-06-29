import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(process.cwd(), "src/styles/global.css"), "utf8");

function cssRule(selector: string): string {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`${escapedSelector}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";
}

describe("global styles", () => {
  it("matches the page chrome background to the logo black", () => {
    expect(cssRule(":root")).toContain("--bg: #000000");
    expect(cssRule(".top-bar")).toContain("background: rgba(0, 0, 0, 0.92)");
    expect(cssRule(".bottom-nav")).toContain("background: rgba(0, 0, 0, 0.94)");
  });

  it("uses vertical rectangular character images", () => {
    const rule = cssRule(".character-grid img");

    expect(rule).toContain("aspect-ratio: 3 / 4");
    expect(rule).toContain("object-position: 50% 0%");
    expect(rule).not.toMatch(/height\s*:\s*92px/);
  });

  it("keeps the top navigation visible above subject overlays", () => {
    expect(cssRule(".top-bar")).toContain("z-index: 50");
    expect(cssRule(".subject-overlay")).toContain("top: calc(74px + env(safe-area-inset-top))");
    expect(cssRule(".subject-overlay")).not.toContain("inset: 0");
  });

  it("defines account tabs as a flex row", () => {
    expect(cssRule(".account-tabs")).toContain("display: flex");
  });

  it("keeps subject sheets anchored to the viewport", () => {
    expect(cssRule(".bottom-sheet")).toContain("position: fixed");
    expect(cssRule(".sheet-backdrop")).toContain("position: fixed");
  });

  it("styles watched episode buttons as selected", () => {
    const rule = cssRule(".episode-grid button.watched");

    expect(rule).toContain("background: var(--brand)");
    expect(rule).toContain("color: #001113");
  });
});
