import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAuth } from "../contexts/AuthContext";
import { deleteSubjectPlayback, getRecentPlayback, type PlaybackProgress } from "../lib/playback/progressService";
import { RecentPlayback } from "./RecentPlayback";

vi.mock("../contexts/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("../lib/playback/progressService", async (importOriginal) => ({
  ...await importOriginal<typeof import("../lib/playback/progressService")>(), getRecentPlayback: vi.fn(), deleteSubjectPlayback: vi.fn()
}));

describe("RecentPlayback", () => {
  beforeEach(() => { vi.mocked(getRecentPlayback).mockReset(); vi.mocked(deleteSubjectPlayback).mockReset(); });
  afterEach(() => { vi.restoreAllMocks(); });
  it("removes a homepage record and hides the section when no records remain", async () => {
    vi.mocked(useAuth).mockReturnValue({ status: "authenticated", user: { id: "user-a" }, client: {} } as ReturnType<typeof useAuth>);
    vi.mocked(getRecentPlayback).mockResolvedValue([{ user_id: "user-a", subject_id: 42, episode_id: 2, episode_sort: 2,
      title: "测试番剧", cover: "", position_seconds: 124, duration_seconds: 1400 } as PlaybackProgress]);
    vi.mocked(deleteSubjectPlayback).mockResolvedValue(2);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<MemoryRouter><RecentPlayback /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "删除《测试番剧》的观看记录" }));
    await vi.waitFor(() => expect(screen.queryByRole("region", { name: "最近观看" })).not.toBeInTheDocument());
    expect(deleteSubjectPlayback).toHaveBeenCalledWith(expect.anything(), "user-a", 42);
  });
  it("ignores an old account's deletion result after switching accounts", async () => {
    vi.mocked(useAuth).mockReturnValue({ status: "authenticated", user: { id: "user-a" }, client: {} } as ReturnType<typeof useAuth>);
    vi.mocked(getRecentPlayback).mockResolvedValueOnce([{ user_id: "user-a", subject_id: 42, episode_id: 2, episode_sort: 2,
      title: "旧账号番剧", cover: "", position_seconds: null, duration_seconds: null } as PlaybackProgress]);
    let finish!: (count: number) => void;
    vi.mocked(deleteSubjectPlayback).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const view = render(<MemoryRouter><RecentPlayback /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "删除《旧账号番剧》的观看记录" }));
    vi.mocked(useAuth).mockReturnValue({ status: "authenticated", user: { id: "user-b" }, client: {} } as ReturnType<typeof useAuth>);
    vi.mocked(getRecentPlayback).mockResolvedValueOnce([{ user_id: "user-b", subject_id: 42, episode_id: 2, episode_sort: 2,
      title: "新账号番剧", cover: "", position_seconds: null, duration_seconds: null } as PlaybackProgress]);
    view.rerender(<MemoryRouter><RecentPlayback /></MemoryRouter>);
    await screen.findByText("新账号番剧");
    await act(async () => finish(1));
    expect(screen.getByText("新账号番剧")).toBeInTheDocument();
  });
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
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "124");
    vi.mocked(useAuth).mockReturnValue({ status: "anonymous", user: null } as ReturnType<typeof useAuth>);
    view.rerender(<MemoryRouter><RecentPlayback /></MemoryRouter>);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
