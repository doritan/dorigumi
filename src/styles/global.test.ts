import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(process.cwd(), "src/styles/global.css"), "utf8");

function cssRule(selector: string): string {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`${escapedSelector}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";
}

function cssRules(selector: string): string {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return [...css.matchAll(new RegExp(`${escapedSelector}\\s*\\{([^}]*)\\}`, "g"))]
    .map((match) => match[1])
    .join("\n");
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

  it("keeps the profile avatar crop area square", () => {
    const buttonRule = cssRules(".icon-button");
    const avatarRule = cssRule(".profile-avatar");

    expect(buttonRule).toContain("padding: 0");
    expect(buttonRule).toContain("aspect-ratio: 1 / 1");
    expect(buttonRule).toContain("flex: 0 0 42px");
    expect(buttonRule).toContain("overflow: hidden");
    expect(avatarRule).toContain("width: 100%");
    expect(avatarRule).toContain("height: 100%");
    expect(avatarRule).toContain("object-fit: cover");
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

  it("styles subject airing metadata and staff rows", () => {
    expect(cssRule(".section-heading-row")).toContain("display: flex");
    expect(cssRule(".airing-panel")).toContain("display: flex");
    expect(cssRule(".staff-grid article")).toContain("display: flex");
  });

  it("styles multi-select episode controls clear of the bottom navigation", () => {
    const bulkRule = cssRule(".episode-bulk-bar");

    expect(cssRule(".episode-grid button.selected")).toContain("box-shadow");
    expect(bulkRule).toContain("position: fixed");
    expect(bulkRule).toContain("bottom: calc(82px + env(safe-area-inset-bottom))");
    expect(cssRule(".subject-page.selecting-episodes")).toContain("padding-bottom");
  });

  it("lets source picker names wrap instead of clipping labels", () => {
    const sheetRule = cssRule(".source-picker-sheet");
    const tabsRule = cssRule(".source-tabs");
    const tabButtonRule = cssRule(".source-tabs button");
    const labelRule = cssRule(".source-tab-label span");

    expect(sheetRule).toContain("width: min(960px, calc(100% - 28px))");
    expect(tabsRule).toContain("flex-wrap: wrap");
    expect(tabsRule).not.toContain("overflow-x: auto");
    expect(tabButtonRule).toContain("white-space: normal");
    expect(labelRule).toContain("overflow-wrap: anywhere");
    expect(labelRule).not.toContain("text-overflow: ellipsis");
  });
});
