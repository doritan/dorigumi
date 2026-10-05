import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { useAuth } from "../contexts/AuthContext";
import { getRecentPlayback } from "../lib/playback/progressService";
import { RecentPlayback } from "./RecentPlayback";

vi.mock("../contexts/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("../lib/playback/progressService", async (importOriginal) => ({
  ...await importOriginal<typeof import("../lib/playback/progressService")>(), getRecentPlayback: vi.fn()
}));

describe("RecentPlayback", () => {
  it("links to the saved resource and immediately hides another user's records on sign out", async () => {
    vi.mocked(useAuth).mockReturnValue({ status: "authenticated", user: { id: "user-a" }, client: {} } as ReturnType<typeof useAuth>);
    vi.mocked(getRecentPlayback).mockResolvedValue([{ user_id: "user-a", subject_id: 42, episode_id: 2, episode_sort: 2,
      title: "测试番剧", cover: "", source_id: "age", detail_url: "https://example.test/42", source_label: "AGE",
      resource_title: "资源", source_episode_url: null, position_seconds: 124, duration_seconds: 1400, updated_at: "2026-09-10T00:00:00Z" }]);
    const view = render(<MemoryRouter><RecentPlayback /></MemoryRouter>);
    const link = await screen.findByRole("link", { name: /测试番剧/ });
    expect(link).toHaveTextContent("第 2 集 · 2:04");
    expect(link.getAttribute("href")).toContain("/watch/42/2?sourceId=age");
    expect(screen.getByRole("link", { name: /查看全部/ })).toHaveAttribute("href", "/history");
    expect(screen.queryByRole("button", { name: /删除/ })).not.toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "124");
    vi.mocked(useAuth).mockReturnValue({ status: "anonymous", user: null } as ReturnType<typeof useAuth>);
    view.rerender(<MemoryRouter><RecentPlayback /></MemoryRouter>);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
