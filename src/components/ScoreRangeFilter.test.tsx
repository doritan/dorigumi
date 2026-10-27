import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScoreRangeFilter } from "./ScoreRangeFilter";

beforeEach(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));
afterEach(() => vi.unstubAllGlobals());

describe("ScoreRangeFilter", () => {
  it("offers two labelled thumbs with precision input collapsed by default", () => {
    render(<ScoreRangeFilter min={null} max={null} onApply={vi.fn()} />);
    expect(screen.getByRole("slider", { name: "拖动评分下界" })).toHaveAttribute("aria-valuenow", "0");
    expect(screen.getByRole("slider", { name: "拖动评分上界" })).toHaveAttribute("aria-valuenow", "10");
    expect(screen.getByRole("button", { name: "精确输入评分" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByLabelText("评分下界")).not.toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "精确输入评分" }));
    expect(screen.getByLabelText("评分下界")).toBeVisible();
    expect(screen.getByLabelText("评分上界")).toBeVisible();
  });

  it("updates drafts in 0.1 steps and preserves an unset opposite bound until apply", () => {
    const onApply = vi.fn();
    render(<ScoreRangeFilter min={null} max="8.5" onApply={onApply} />);
    const upper = screen.getByRole("slider", { name: "拖动评分上界" });
    upper.focus();
    fireEvent.keyDown(upper, { key: "ArrowLeft" });
    expect(upper).toHaveAttribute("aria-valuenow", "8.4");
    expect(screen.getByRole("button", { name: "精确输入评分" })).toHaveTextContent("8.4 分及以下");
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "应用区间" }));
    expect(onApply).toHaveBeenCalledWith({ maxScore: 8.4 });
  });

  it("keeps thumb roles and bounds when they meet and lets the range expand again", () => {
    render(<ScoreRangeFilter min="7.5" max="8.5" onApply={vi.fn()} />);
    const lower = screen.getByRole("slider", { name: "拖动评分下界" });
    const upper = screen.getByRole("slider", { name: "拖动评分上界" });
    lower.focus();
    fireEvent.keyDown(lower, { key: "End" });
    expect(lower).toHaveAttribute("aria-valuenow", "8.5");
    expect(upper).toHaveAttribute("aria-valuemin", "8.5");
    fireEvent.keyDown(lower, { key: "ArrowLeft" });
    expect(lower).toHaveAttribute("aria-valuenow", "8.4");
    upper.focus();
    fireEvent.keyDown(upper, { key: "Home" });
    expect(upper).toHaveAttribute("aria-valuenow", "8.4");
    expect(lower).toHaveAttribute("aria-valuemax", "8.4");
    fireEvent.keyDown(upper, { key: "ArrowRight" });
    expect(upper).toHaveAttribute("aria-valuenow", "8.5");
    expect(lower).toHaveAttribute("aria-valuenow", "8.4");
  });

  it("synchronizes precise and same-score inputs with the slider", () => {
    const onApply = vi.fn();
    render(<ScoreRangeFilter min={null} max={null} onApply={onApply} />);
    fireEvent.click(screen.getByRole("button", { name: "精确输入评分" }));
    fireEvent.change(screen.getByLabelText("评分下界"), { target: { value: "8.2" } });
    fireEvent.change(screen.getByLabelText("评分上界"), { target: { value: "8.2" } });
    expect(screen.getAllByRole("slider").every((thumb) => thumb.getAttribute("aria-valuenow") === "8.2")).toBe(true);
    fireEvent.submit(screen.getByRole("form", { name: "评分区间" }));
    expect(onApply).toHaveBeenCalledWith({ minScore: 8.2, maxScore: 8.2 });
  });

  it("restores shared ranges and clears slider drafts when applied bounds change", () => {
    const view = render(<ScoreRangeFilter min="7.5" max="8.5" onApply={vi.fn()} />);
    view.rerender(<ScoreRangeFilter min={null} max={null} onApply={vi.fn()} />);
    expect(screen.getByRole("slider", { name: "拖动评分下界" })).toHaveAttribute("aria-valuenow", "0");
    expect(screen.getByRole("slider", { name: "拖动评分上界" })).toHaveAttribute("aria-valuenow", "10");
    expect(screen.getByRole("button", { name: "精确输入评分" })).toHaveTextContent("不限评分");
    expect(screen.getByLabelText("评分下界")).toHaveValue(null);
    expect(screen.getByLabelText("评分上界")).toHaveValue(null);
  });

  it("preserves precise values from existing links without rounding the displayed range", () => {
    const onApply = vi.fn();
    render(<ScoreRangeFilter min="7.55" max="8.25" onApply={onApply} />);
    expect(screen.getByRole("button", { name: "精确输入评分" })).toHaveTextContent("7.55～8.25 分");
    expect(screen.getByRole("slider", { name: "拖动评分下界" })).toHaveAttribute("aria-valuetext", "7.55 分");
    fireEvent.click(screen.getByRole("button", { name: "应用区间" }));
    expect(onApply).toHaveBeenCalledWith({ minScore: 7.55, maxScore: 8.25 });
  });

  it("reveals precision controls for an invalid shared range without applying it", () => {
    const onApply = vi.fn();
    render(<ScoreRangeFilter min="9" max="7" onApply={onApply} />);
    expect(screen.getByLabelText("评分下界")).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent("评分下界不能高于上界");
    expect(onApply).not.toHaveBeenCalled();
  });
});
