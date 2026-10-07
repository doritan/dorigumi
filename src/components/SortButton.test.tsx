import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SortButton } from "./SortButton";

describe("SortButton", () => {
  it("opens a mobile-friendly sort panel and closes after selection", () => {
    const onChange = vi.fn();

    render(<SortButton value="heat" onChange={onChange} />);

    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "排序 热度 从高到低" }));

    const panel = screen.getByRole("dialog", { name: "排序方式" });
    expect(panel).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "热度 从高到低" })).toHaveAttribute("aria-selected", "true");

    fireEvent.click(screen.getByRole("option", { name: "评分" }));

    expect(onChange).toHaveBeenCalledWith("score", "desc");
    expect(screen.queryByRole("dialog", { name: "排序方式" })).not.toBeInTheDocument();
  });

  it("reverses the selected option, shows its direction, and resets a new option to descending", () => {
    const onChange = vi.fn();
    const view = render(<SortButton value="score" order="desc" onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "排序 评分 从高到低" }));
    fireEvent.click(screen.getByRole("option", { name: "评分 从高到低" }));
    expect(onChange).toHaveBeenLastCalledWith("score", "asc");
    view.rerender(<SortButton value="score" order="asc" onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "排序 评分 从低到高" }));
    fireEvent.click(screen.getByRole("option", { name: "评分 从低到高" }));
    expect(onChange).toHaveBeenLastCalledWith("score", "desc");
    fireEvent.click(screen.getByRole("button", { name: "排序 评分 从低到高" }));
    fireEvent.click(screen.getByRole("option", { name: "热度" }));
    expect(onChange).toHaveBeenLastCalledWith("heat", "desc");
  });
});
