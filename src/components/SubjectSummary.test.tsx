import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SubjectSummary } from "./SubjectSummary";

let textHeight = 200;
let resize: () => void;

beforeEach(() => {
  textHeight = 200;
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(() => textHeight);
  vi.spyOn(window, "getComputedStyle").mockReturnValue({
    lineHeight: "28px",
    getPropertyValue: () => "4"
  } as unknown as CSSStyleDeclaration);
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { resize = callback; }
    observe() {}
    disconnect() {}
  });
  vi.stubGlobal("requestAnimationFrame", vi.fn());
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("SubjectSummary", () => {
  it("expands the full summary and allows it to be collapsed again", () => {
    render(<SubjectSummary summary="完整简介内容" />);
    const text = screen.getByText("完整简介内容");
    const button = screen.getByRole("button", { name: "展开简介" });
    expect(button).toHaveAttribute("aria-controls", text.id);
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(text).toHaveClass("summary-collapsed");
    fireEvent.click(button);
    expect(screen.getByRole("button", { name: "收起简介" })).toHaveAttribute("aria-expanded", "true");
    expect(text).not.toHaveClass("summary-collapsed");
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(text).toHaveClass("summary-collapsed");
  });

  it("only offers expansion when text exceeds the visible line limit, including after resize", () => {
    textHeight = 112;
    render(<SubjectSummary summary="短简介" />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    textHeight = 140;
    act(() => resize());
    expect(screen.getByRole("button", { name: "展开简介" })).toBeInTheDocument();
    textHeight = 84;
    act(() => resize());
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("starts collapsed when navigating to another subject", () => {
    const view = render(<SubjectSummary key={1} summary="第一部的简介" />);
    fireEvent.click(screen.getByRole("button", { name: "展开简介" }));
    view.rerender(<SubjectSummary key={2} summary="第二部的简介" />);
    expect(screen.getByRole("button", { name: "展开简介" })).toHaveAttribute("aria-expanded", "false");
  });
});
