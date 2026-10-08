import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TagSearchDialog } from "./TagSearchDialog";

describe("TagSearchDialog", () => {
  it("traps keyboard focus even when searching without selected tags is disabled", () => {
    render(<TagSearchDialog tags={["科幻", "悬疑"]} onConfirm={vi.fn()} onClose={vi.fn()} />);
    const cancel = screen.getByRole("button", { name: "取消" });
    const first = screen.getByRole("button", { name: "科幻" });
    const confirm = screen.getByRole("button", { name: "搜索标签" });
    expect(cancel).toHaveFocus();
    expect(confirm).toBeDisabled();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(first).toHaveFocus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(cancel).toHaveFocus();
    fireEvent.click(first);
    confirm.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(first).toHaveFocus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(confirm).toHaveFocus();
  });

  it("dismisses on Escape or the backdrop without committing selections", () => {
    const close = vi.fn(), confirm = vi.fn();
    render(<TagSearchDialog tags={["科幻", "悬疑"]} initialTag="科幻" onConfirm={confirm} onClose={close} />);
    const dialog = screen.getByRole("dialog", { name: "选择标签搜索" });
    fireEvent.click(screen.getByRole("button", { name: "悬疑" }));
    fireEvent.click(dialog);
    expect(close).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(close).toHaveBeenCalledTimes(1);
    fireEvent.click(dialog.parentElement!);
    expect(close).toHaveBeenCalledTimes(2);
    expect(confirm).not.toHaveBeenCalled();
  });
});
