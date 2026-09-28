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
  it("uses an opaque top bar and the floating navigation dock", () => {
    expect(cssRule(":root")).toContain("--bg: #05080a");
    expect(cssRule(".top-bar")).toContain("background: var(--bg)");
    expect(cssRule(".top-bar")).toContain("backdrop-filter: none");
    expect(cssRule(".top-bar")).not.toContain("background: linear-gradient");
    expect(cssRule(".bottom-nav")).toContain("background: rgba(14, 19, 23, 0.8)");
    expect(cssRule(".bottom-nav")).toContain("border-radius: var(--radius-large)");
  });

  it("uses vertical rectangular character images", () => {
    const rule = cssRule(".character-grid img");

    expect(rule).toContain("aspect-ratio: 3 / 4");
    expect(rule).toContain("object-position: 50% 0%");
    expect(rule).not.toMatch(/height\s*:\s*92px/);
  });

  it("keeps the top navigation visible above subject overlays", () => {
    expect(cssRule(".top-bar")).toContain("z-index: 50");
    expect(cssRule(".subject-overlay")).toContain("top: calc(64px + env(safe-area-inset-top))");
    expect(cssRule(".subject-overlay")).not.toContain("inset: 0");
  });

  it("keeps the profile avatar crop area square", () => {
    const buttonRule = cssRules(".icon-button");
    const avatarRule = cssRule(".profile-avatar");

    expect(buttonRule).toContain("padding: 0");
    expect(buttonRule).toContain("aspect-ratio: 1 / 1");
    expect(buttonRule).toContain("flex: 0 0 44px");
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

    expect(rule).toContain("background: rgba(40, 214, 208, 0.16)");
    expect(rule).toContain("color: var(--brand-strong)");
  });

  it("styles subject airing metadata and staff rows", () => {
    expect(cssRule(".section-heading-row")).toContain("display: flex");
    expect(cssRule(".airing-panel")).toContain("display: flex");
    expect(cssRule(".staff-grid article")).toContain("display: flex");
  });

  it("keeps the subject cover compact on phones", () => {
    expect(cssRule(".subject-cover")).toContain("width: min(176px, 56vw)");
  });

  it("anchors multi-select episode controls at the viewport bottom", () => {
    const bulkRule = cssRule(".episode-bulk-bar");

    expect(cssRule(".episode-grid button.selected")).toContain("box-shadow");
    expect(bulkRule).toContain("position: fixed");
    expect(bulkRule).toContain("bottom: calc(12px + env(safe-area-inset-bottom))");
    expect(cssRule(".app-shell:has(.subject-page.selecting-episodes) .bottom-nav")).toContain("display: none");
    expect(cssRule(".subject-page.selecting-episodes")).toContain("padding-bottom");
  });

  it("keeps the mobile episode multi-select bar compact and on one row", () => {
    expect(css).toContain("@media (max-width: 480px)");
    expect(cssRules(".episode-bulk-bar")).toContain("flex-wrap: nowrap");
    expect(cssRules(".episode-bulk-bar")).toContain("padding: 6px");
    expect(cssRules(".episode-bulk-bar span")).toContain("white-space: nowrap");
    expect(cssRules(".episode-bulk-bar button")).toContain("font-size: 13px");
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

  it("provides press feedback and accessible motion alternatives", () => {
    expect(cssRule(".anime-card:active")).toContain("transform: scale(0.985)");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain("@media (prefers-reduced-transparency: reduce)");
    expect(css).toContain("@media (prefers-contrast: more)");
  });

  it("avoids repaint-heavy effects in the desktop recommendation scroll path", () => {
    const hoverRule = cssRule(".anime-card:hover");
    const coverImageRule = cssRule(".anime-card__cover img");

    expect(cssRule("body")).not.toContain("background-attachment: fixed");
    expect(hoverRule).toContain("background: rgba(255, 255, 255, 0.052)");
    expect(hoverRule).not.toContain("transform");
    expect(coverImageRule).not.toContain("transition: transform");
    expect(css).toContain("@media (min-width: 1040px) and (hover: hover) and (pointer: fine)");
    expect(cssRules(".top-bar")).toContain("backdrop-filter: none");
    expect(cssRules(".bottom-nav")).toContain("backdrop-filter: none");
  });

  it("keeps narrow phones free of horizontal page overflow", () => {
    expect(cssRules("body")).toContain("min-width: 0");
    expect(css).toContain("@media (max-width: 360px)");
    expect(cssRule(".bottom-nav")).toContain("width: min(520px, calc(100% - 28px))");
    expect(cssRule(".logo-button")).toContain("width: min(162px, calc(100% - 224px))");
  });

  it("contains the recent playback scroller within the page column", () => {
    expect(cssRule(".page-stack")).toContain("grid-template-columns: minmax(0, 1fr)");
    expect(cssRule(".recent-playback-list")).toContain("overflow-x: auto");
  });

  it("keeps the logo centered in the mobile top bar", () => {
    const logoRules = cssRules(".logo-button");

    expect(cssRule(".logo-button")).toContain("left: 50%");
    expect(cssRule(".logo-button")).toContain("transform: translateX(-50%)");
    expect(logoRules).not.toContain("left: max(14px, env(safe-area-inset-left))");
  });

  it("keeps the centered logo anchored during press feedback", () => {
    expect(cssRule(".logo-button:active")).toContain("transform: translateX(-50%) scale(0.94)");
    expect(cssRule(".icon-button:active")).toContain("transform: scale(0.94)");
  });

  it("uses proportional content widths across tablet and desktop layouts", () => {
    expect(cssRule(".search-panel")).toContain("width: min(720px, 100%)");
    expect(cssRule(".account-page")).toContain("margin-inline: auto");
    expect(css).toContain("@media (min-width: 900px)");
    expect(cssRules(".anime-grid")).toContain("grid-template-columns: repeat(5, minmax(0, 1fr))");
    expect(cssRules(".watch-layout")).toContain("grid-template-columns: minmax(0, 1.7fr) minmax(300px, 0.85fr)");
    expect(cssRule(".watch-episode-rail")).toContain("overflow-x: auto");
    expect(cssRule(".watch-episode-grid")).toContain("grid-template-columns: repeat(auto-fill, minmax(96px, 1fr))");
    expect(css).toContain("@media (min-width: 1100px)");
  });

  it("keeps primary touch targets at least 44 pixels tall", () => {
    expect(cssRules(".icon-button")).toContain("height: 44px");
    expect(cssRule(".secondary-action")).toContain("min-height: 44px");
    expect(cssRule(".episode-grid button")).toContain("min-height: 44px");
    expect(cssRule(".watch-more-trigger")).toContain("min-height: 44px");
    expect(cssRules(".watch-refresh-button")).toContain("min-height: 46px");
  });

  it("preserves the video player ratio and wraps long playback titles", () => {
    const playerRule = cssRule(".watch-player-panel");

    expect(playerRule).toContain("width: 100%");
    expect(cssRules(".watch-iframe")).toContain("aspect-ratio: 16 / 9");
    expect(playerRule).not.toContain("min-height");
    expect(cssRule(".watch-heading h1")).toContain("overflow-wrap: anywhere");
    expect(cssRule(".watch-episode-grid")).toContain("display: grid");
  });
});
