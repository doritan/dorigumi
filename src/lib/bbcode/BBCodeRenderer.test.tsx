import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { BBCodeRenderer, safeColor } from "./BBCodeRenderer";

describe("BBCodeRenderer", () => {
  it("renders text without raw HTML injection", () => {
    render(<BBCodeRenderer bbcode="[b]<script>alert(1)</script>[/b]" />);
    expect(screen.getByText("<script>alert(1)</script>")).toBeInTheDocument();
    expect(document.querySelector("script")).toBeNull();
  });

  it("renders links safely", () => {
    render(<BBCodeRenderer bbcode="[url=https://bgm.tv]Bangumi[/url]" />);
    const link = screen.getByRole("link", { name: "Bangumi" });
    expect(link).toHaveAttribute("href", "https://bgm.tv");
    expect(link).toHaveAttribute("rel", "noreferrer noopener");
  });

  it("renders unsafe link protocols as plain text", () => {
    render(<BBCodeRenderer bbcode="[url=javascript:alert(1)]Bad link[/url]" />);
    expect(screen.getByText("Bad link").closest("a")).toBeNull();
  });

  it("renders masked content as a visible Chinese reveal control", () => {
    render(<BBCodeRenderer bbcode="[mask]hidden[/mask]" />);
    expect(screen.getByRole("button", { name: "点击显示" })).toBeVisible();

    const css = readFileSync(resolve(process.cwd(), "src/styles/global.css"), "utf8");
    const maskRule = css.match(/\.bb-mask\s*\{[^}]+\}/)?.[0] ?? "";
    expect(maskRule).not.toContain("color: transparent");
  });

  it("reveals masked text after click", async () => {
    const user = userEvent.setup();
    render(<BBCodeRenderer bbcode="[mask]隐藏内容[/mask]" />);

    await user.click(screen.getByRole("button", { name: "点击显示" }));

    expect(screen.getByText("隐藏内容")).toBeInTheDocument();
  });

  it("rejects unknown named colors", () => {
    expect(safeColor("red")).toBe("red");
    expect(safeColor("notacolor")).toBeUndefined();
    expect(safeColor("hsl(120, 50%, 50%)")).toBe("hsl(120, 50%, 50%)");
  });
});
