import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getPlaybackProgress, savePlaybackProgress, type PlaybackProgress } from "../lib/playback/progressService";
import type { AppSupabaseClient } from "../lib/supabase/client";
import { ResumePlayer } from "./ResumePlayer";

vi.mock("../lib/playback/progressService", async (importOriginal) => ({
  ...await importOriginal<typeof import("../lib/playback/progressService")>(),
  getPlaybackProgress: vi.fn(), savePlaybackProgress: vi.fn()
}));
vi.mock("hls.js", () => ({ default: { isSupported: () => false } }));
const record = { user_id: "user-a", subject_id: 42, episode_id: 1, episode_sort: 1, title: "测试番剧", cover: "",
  source_id: "age", detail_url: "https://example.test/detail/42", source_label: "AGE", resource_title: "资源", source_episode_url: null };
const saved: PlaybackProgress = { ...record, position_seconds: 124, duration_seconds: 1400, updated_at: "2026-09-10T00:00:00Z" };
const client = {} as AppSupabaseClient;

describe("ResumePlayer", () => {
  beforeEach(() => {
    vi.mocked(getPlaybackProgress).mockReset().mockResolvedValue(saved);
    vi.mocked(savePlaybackProgress).mockReset().mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  });
  it("starts loading video before the cloud progress request finishes", async () => {
    let finish!: (value: PlaybackProgress) => void;
    vi.mocked(getPlaybackProgress).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const view = render(<ResumePlayer client={client} record={record} isHls={false} videoUrl="https://example.test/video.mp4" title="播放器" onPosition={vi.fn()} />);
    const video = view.container.querySelector("video")!;
    await waitFor(() => expect(video).toHaveAttribute("src", "https://example.test/video.mp4"));
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
    Object.defineProperty(video, "duration", { value: 1400, configurable: true });
    fireEvent.loadedMetadata(video);
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
    await act(async () => finish(saved));
    expect(video.currentTime).toBe(124);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
  });
  it("restores cloud progress, throttles writes and flushes the latest position on unmount", async () => {
    const view = render(<ResumePlayer client={client} record={record} isHls={false} videoUrl="https://example.test/video.mp4" title="播放器" onPosition={vi.fn()} />);
    await waitFor(() => expect(view.container.querySelector("video")).not.toBeNull());
    const video = view.container.querySelector("video")!;
    await waitFor(() => expect(video.style.visibility).not.toBe("hidden"));
    Object.defineProperty(video, "duration", { value: 1400, configurable: true });
    fireEvent.loadedMetadata(video);
    expect(video.currentTime).toBe(124);
    expect(savePlaybackProgress).not.toHaveBeenCalled();
    video.currentTime = 130;
    fireEvent.timeUpdate(video);
    await waitFor(() => expect(savePlaybackProgress).toHaveBeenCalledTimes(1));
    video.currentTime = 135;
    fireEvent.timeUpdate(video);
    expect(savePlaybackProgress).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(savePlaybackProgress).toHaveBeenLastCalledWith(client, expect.objectContaining({ episode_id: 1, position_seconds: 135, source_id: "age" }));
  });
  it("uses the current playhead when changing sources and clears it for another episode", async () => {
    const view = render(<ResumePlayer key="one" client={client} record={record} resumeAt={300} isHls={false} videoUrl="https://example.test/a.mp4" title="播放器" onPosition={vi.fn()} />);
    await waitFor(() => expect(view.container.querySelector("video")).not.toBeNull());
    let video = view.container.querySelector("video")!;
    Object.defineProperty(video, "duration", { value: 1400 });
    fireEvent.loadedMetadata(video);
    expect(video.currentTime).toBe(300);
    vi.mocked(getPlaybackProgress).mockResolvedValue(null);
    view.rerender(<ResumePlayer key="two" client={client} record={{ ...record, episode_id: 2 }} isHls={false} videoUrl="https://example.test/b.mp4" title="播放器" onPosition={vi.fn()} />);
    await waitFor(() => expect(view.container.querySelector("video")).not.toBeNull());
    video = view.container.querySelector("video")!;
    Object.defineProperty(video, "duration", { value: 1400 });
    fireEvent.loadedMetadata(video);
    expect(video.currentTime).toBe(0);
  });
  it("records iframe visits without fabricating a new playback position", async () => {
    render(<ResumePlayer client={client} record={record} isHls={false} iframeUrl="https://example.test/frame" title="播放器" onPosition={vi.fn()} />);
    fireEvent.load(await screen.findByTitle("播放器"));
    expect(savePlaybackProgress).toHaveBeenCalledWith(client, expect.objectContaining({ position_seconds: 124 }));
    expect(screen.queryByText(/暂不支持精确断点续播/)).not.toBeInTheDocument();
  });
  it("ignores a late progress response after navigating away", async () => {
    let finish!: (value: PlaybackProgress) => void;
    vi.mocked(getPlaybackProgress).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const view = render(<ResumePlayer client={client} record={record} isHls={false} videoUrl="https://example.test/a.mp4" title="播放器" onPosition={vi.fn()} />);
    view.unmount();
    await act(async () => finish(saved));
    expect(savePlaybackProgress).not.toHaveBeenCalled();
  });
});
