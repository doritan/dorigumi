import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuth } from "../contexts/AuthContext";
import { TodayBroadcast } from "./TodayBroadcast";

vi.mock("../contexts/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("./FollowingUpdates", () => ({ FollowingUpdates: () => <p>今日追番内容</p> }));
describe("TodayBroadcast", () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue({ status: "authenticated", user: { id: "a" } } as ReturnType<typeof useAuth>);
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  });
  it("loads on demand, closes on Escape and restores scroll and focus", async () => {
    render(<MemoryRouter><TodayBroadcast /></MemoryRouter>);
    expect(screen.queryByText("今日追番内容")).not.toBeInTheDocument();
    const button = screen.getByRole("button", { name: "今日预计播出" });
    button.focus(); fireEvent.click(button);
    const dialog = screen.getByRole("dialog", { name: "今日预计播出" });
    expect(screen.getByText("今日追番内容")).toBeInTheDocument();
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent(dialog, new Event("cancel", { bubbles: true }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(document.body.style.overflow).not.toBe("hidden");
    expect(button).toHaveFocus();
  });
  it("offers login for visitors and closes with its close button", () => {
    vi.mocked(useAuth).mockReturnValue({ status: "anonymous", user: null } as ReturnType<typeof useAuth>);
    render(<MemoryRouter><TodayBroadcast /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "今日预计播出" }));
    expect(screen.getByRole("link", { name: "去登录" })).toHaveAttribute("href", "/user");
    expect(screen.queryByText("今日追番内容")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "关闭今日预计播出" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
