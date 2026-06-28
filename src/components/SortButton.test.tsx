import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SortButton } from "./SortButton";

describe("SortButton", () => {
  it("opens a mobile-friendly sort panel and closes after selection", () => {
    const onChange = vi.fn();

    render(<SortButton value="heat" onChange={onChange} />);

    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "排序 热度" }));

    const panel = screen.getByRole("dialog", { name: "排序方式" });
    expect(panel).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "热度" })).toHaveAttribute("aria-selected", "true");

    fireEvent.click(screen.getByRole("option", { name: "评分" }));

    expect(onChange).toHaveBeenCalledWith("score");
    expect(screen.queryByRole("dialog", { name: "排序方式" })).not.toBeInTheDocument();
  });
});
