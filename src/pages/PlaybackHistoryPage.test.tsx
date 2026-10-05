import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAuth } from "../contexts/AuthContext";
import { deleteSubjectPlayback, getPlaybackHistoryPage, type PlaybackProgress } from "../lib/playback/progressService";
import { PlaybackHistoryPage } from "./PlaybackHistoryPage";
vi.mock("../contexts/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("../lib/playback/progressService", async (original) => ({ ...await original<typeof import("../lib/playback/progressService")>(), getPlaybackHistoryPage: vi.fn(), deleteSubjectPlayback: vi.fn() }));
const record = (id: number) => ({ user_id: "a", subject_id: id, episode_id: id, episode_sort: 1, title: `番剧 ${id}`, cover: "", source_id: "age", detail_url: "https://example.test/resource", source_label: "AGE", resource_title: "Test", position_seconds: 123, duration_seconds: 1400, source_episode_url: null }) as PlaybackProgress;
const auth = (id: string | null) => ({ status: id ? "authenticated" : "anonymous", user: id ? { id } : null, client: {} }) as ReturnType<typeof useAuth>;
describe("PlaybackHistoryPage", () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue(auth("a"));
    vi.mocked(getPlaybackHistoryPage).mockReset();
    vi.mocked(deleteSubjectPlayback).mockReset();
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });
  afterEach(() => { vi.restoreAllMocks(); });
  it("keeps a cancelled record and removes only the confirmed record, showing the empty state after the last deletion", async () => {
    vi.mocked(getPlaybackHistoryPage).mockResolvedValue([record(1), record(2)]);
    vi.mocked(deleteSubjectPlayback).mockResolvedValue(1);
    render(<MemoryRouter><PlaybackHistoryPage /></MemoryRouter>);
    const button = await screen.findByRole("button", { name: "删除《番剧 1》的观看记录" });
    expect(button.closest("a")).toBeNull();
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    fireEvent.click(button);
    expect(deleteSubjectPlayback).not.toHaveBeenCalled();
    expect(screen.getByText("番剧 1")).toBeInTheDocument();
    fireEvent.click(button);
    await vi.waitFor(() => expect(screen.queryByText("番剧 1")).not.toBeInTheDocument());
    expect(deleteSubjectPlayback).toHaveBeenCalledWith(expect.anything(), "a", 1);
    expect(screen.getByText("番剧 2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "删除《番剧 2》的观看记录" }));
    expect(await screen.findByText("还没有观看记录，选一部喜欢的番开始吧。")).toBeInTheDocument();
  });
  it("disables deletion while pending, retains a failed record and allows a retry", async () => {
    vi.mocked(getPlaybackHistoryPage).mockResolvedValue([record(1)]);
    let reject!: (error: Error) => void;
    vi.mocked(deleteSubjectPlayback).mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; })).mockResolvedValueOnce(1);
    render(<MemoryRouter><PlaybackHistoryPage /></MemoryRouter>);
    const button = await screen.findByRole("button", { name: "删除《番剧 1》的观看记录" });
    fireEvent.click(button);
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(deleteSubjectPlayback).toHaveBeenCalledOnce();
    await act(async () => reject(new Error("temporary")));
    expect(screen.getByRole("alert")).toHaveTextContent("删除观看记录失败，请重试");
    expect(screen.getByText("番剧 1")).toBeInTheDocument();
    expect(button).toBeEnabled();
    fireEvent.click(button);
    await screen.findByText("还没有观看记录，选一部喜欢的番开始吧。");
  });
  it("adjusts pagination after deletion, including retries of a failed older page", async () => {
    vi.mocked(getPlaybackHistoryPage).mockResolvedValueOnce(Array.from({ length: 50 }, (_, i) => record(i + 1)))
      .mockRejectedValueOnce(new Error("temporary")).mockResolvedValueOnce([record(50), record(51)]);
    vi.mocked(deleteSubjectPlayback).mockResolvedValue(1);
    render(<MemoryRouter><PlaybackHistoryPage /></MemoryRouter>);
    await screen.findByText("番剧 50");
    fireEvent.click(screen.getByRole("button", { name: "加载更多" }));
    await screen.findByRole("button", { name: "加载失败，点击重试" });
    fireEvent.click(screen.getByRole("button", { name: "删除《番剧 1》的观看记录" }));
    await vi.waitFor(() => expect(screen.queryByText("番剧 1")).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "加载失败，点击重试" }));
    expect(await screen.findByText("番剧 51")).toBeInTheDocument();
    expect(getPlaybackHistoryPage).toHaveBeenLastCalledWith(expect.anything(), "a", 49);
    expect(screen.getAllByText("番剧 50")).toHaveLength(1);
  });
  it("loads past the homepage limit, deduplicates subjects and retries a failed older page", async () => {
    vi.mocked(getPlaybackHistoryPage).mockResolvedValueOnce(Array.from({ length: 50 }, (_, i) => record(i + 1)))
      .mockRejectedValueOnce(new Error("temporary")).mockResolvedValueOnce([record(1), record(51)]);
    render(<MemoryRouter><PlaybackHistoryPage /></MemoryRouter>);
    expect(await screen.findByText("番剧 50")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "加载更多" }));
    fireEvent.click(await screen.findByRole("button", { name: "加载失败，点击重试" }));
    expect(await screen.findByText("番剧 51")).toBeInTheDocument();
    expect(screen.getAllByText("番剧 1")).toHaveLength(1);
    expect(getPlaybackHistoryPage).toHaveBeenLastCalledWith(expect.anything(), "a", 50);
    expect(screen.queryByRole("button", { name: "加载更多" })).not.toBeInTheDocument();
  });
  it("clears records on account change and ignores a late request after logout", async () => {
    vi.mocked(getPlaybackHistoryPage).mockResolvedValueOnce([record(1)]);
    const view = render(<MemoryRouter><PlaybackHistoryPage /></MemoryRouter>);
    await screen.findByText("番剧 1");
    let resolve!: (rows: PlaybackProgress[]) => void;
    vi.mocked(getPlaybackHistoryPage).mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    vi.mocked(useAuth).mockReturnValue(auth("b"));
    view.rerender(<MemoryRouter><PlaybackHistoryPage /></MemoryRouter>);
    expect(screen.queryByText("番剧 1")).not.toBeInTheDocument();
    vi.mocked(useAuth).mockReturnValue(auth(null));
    view.rerender(<MemoryRouter><PlaybackHistoryPage /></MemoryRouter>);
    await act(async () => resolve([record(2)]));
    expect(screen.queryByText("番剧 2")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "登录后查看观看记录" })).toHaveAttribute("href", "/user");
  });
});
