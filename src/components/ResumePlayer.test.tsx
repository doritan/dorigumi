import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });
  beforeEach(() => {
    vi.mocked(getPlaybackProgress).mockReset().mockResolvedValue(saved);
    vi.mocked(savePlaybackProgress).mockReset().mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  });
  it("stops the previous media request before reopening the same stream", async () => {
    const view = render(<ResumePlayer key="first" client={client} record={record} isHls={false}
      videoUrl="https://example.test/video.mp4" title="播放器" onPosition={vi.fn()} />);
    const previous = view.container.querySelector("video")!;
    await waitFor(() => expect(previous).toHaveAttribute("src"));
    const released: boolean[] = [];
    vi.mocked(HTMLMediaElement.prototype.load).mockImplementation(function (this: HTMLMediaElement) {
      released.push(!this.hasAttribute("src"));
    });
    view.rerender(<ResumePlayer key="second" client={client} record={record} isHls={false}
      videoUrl="https://example.test/video.mp4" title="播放器" onPosition={vi.fn()} />);
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
    expect(released).toEqual([true]);
    expect(previous).not.toHaveAttribute("src");
    expect(view.container.querySelector("video")).toHaveAttribute("src", "https://example.test/video.mp4");
    await waitFor(() => expect(view.container.querySelector("video")!.style.visibility).not.toBe("hidden"));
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
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
    fireEvent.seeked(video);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
  });
  it("restores cloud progress, throttles writes and flushes the latest position on unmount", async () => {
    const view = render(<ResumePlayer client={client} record={record} isHls={false} videoUrl="https://example.test/video.mp4" title="播放器" onPosition={vi.fn()} />);
    await waitFor(() => expect(view.container.querySelector("video")).not.toBeNull());
    const video = view.container.querySelector("video")!;
    await waitFor(() => expect(video.style.visibility).not.toBe("hidden"));
    Object.defineProperty(video, "duration", { value: 1400, configurable: true });
    fireEvent.loadedMetadata(video);
    fireEvent.seeked(video);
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
    expect(savePlaybackProgress).not.toHaveBeenCalled();
  });
  it("waits for seek completion before autoplay and ignores transient time updates", async () => {
    const view = render(<ResumePlayer client={client} record={record} isHls={false} videoUrl="https://example.test/video.mp4" title="播放器" onPosition={vi.fn()} />);
    await waitFor(() => expect(view.container.querySelector("video")!.style.visibility).not.toBe("hidden"));
    const video = view.container.querySelector("video")!;
    Object.defineProperty(video, "duration", { value: 1400 });
    vi.useFakeTimers();
    fireEvent.loadedMetadata(video);
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
    video.currentTime = 0;
    fireEvent.timeUpdate(video);
    expect(savePlaybackProgress).not.toHaveBeenCalled();
    fireEvent.canPlay(video);
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(8000); });
    expect(video.currentTime).toBe(124);
    fireEvent.seeked(video);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce();
  });
  it("retains the existing HLS resume behavior for other sources", async () => {
    const view = render(<ResumePlayer client={client} record={{ ...record, source_id: "yhdm" }} isHls={true}
      videoUrl="https://example.test/index.m3u8" title="播放器" onPosition={vi.fn()} />);
    await waitFor(() => expect(view.container.querySelector("video")!.style.visibility).not.toBe("hidden"));
    const video = view.container.querySelector("video")!;
    Object.defineProperty(video, "duration", { value: 1400 });
    fireEvent.loadedMetadata(video);
    expect(video.currentTime).toBe(124);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce();
  });
  it.each([
    { source_id: "dmbus" }, { detail_url: "https://example.test/other-resource" }, { source_episode_url: "https://example.test/line-2" }
  ])("starts from zero when the saved line differs: %j", async (changes) => {
    vi.mocked(getPlaybackProgress).mockResolvedValue({ ...saved, source_episode_url: "https://example.test/line-1", ...changes });
    const view = render(<ResumePlayer client={client} record={{ ...record, source_episode_url: "https://example.test/line-1" }} isHls={false}
      videoUrl="https://example.test/video.mp4" title="播放器" onPosition={vi.fn()} />);
    await waitFor(() => expect(view.container.querySelector("video")!.style.visibility).not.toBe("hidden"));
    const video = view.container.querySelector("video")!;
    Object.defineProperty(video, "duration", { value: 1400 });
    fireEvent.loadedMetadata(video);
    expect(video.currentTime).toBe(0);
  });
  it("writes only an episode visit for an iframe without precise progress", async () => {
    vi.mocked(getPlaybackProgress).mockResolvedValue(null);
    render(<ResumePlayer client={client} record={record} resumeAt={300} isHls={false} iframeUrl="https://example.test/frame" title="播放器" onPosition={vi.fn()} />);
    fireEvent.load(await screen.findByTitle("播放器"));
    expect(savePlaybackProgress).toHaveBeenCalledWith(client, expect.objectContaining({ position_seconds: null, duration_seconds: null }));
  });
  it("preserves another line's exact record when falling back to an iframe", async () => {
    render(<ResumePlayer client={client} record={{ ...record, source_id: "dmbus" }} isHls={false} iframeUrl="https://example.test/frame" title="播放器" onPosition={vi.fn()} />);
    fireEvent.load(await screen.findByTitle("播放器"));
    expect(savePlaybackProgress).not.toHaveBeenCalled();
  });
  it("does not overwrite unread cloud progress with an iframe visit", async () => {
    vi.mocked(getPlaybackProgress).mockRejectedValue(new Error("offline"));
    render(<ResumePlayer client={client} record={record} isHls={false} iframeUrl="https://example.test/frame" title="播放器" onPosition={vi.fn()} />);
    fireEvent.load(await screen.findByTitle("播放器"));
    expect(savePlaybackProgress).not.toHaveBeenCalled();
  });
  it("only restores legacy records on the default line", async () => {
    const view = render(<ResumePlayer client={client} record={{ ...record, source_episode_url: "https://example.test/manual" }} allowLegacyResume={false}
      isHls={false} videoUrl="https://example.test/a.mp4" title="播放器" onPosition={vi.fn()} />);
    await waitFor(() => expect(view.container.querySelector("video")!.style.visibility).not.toBe("hidden"));
    const video = view.container.querySelector("video")!;
    Object.defineProperty(video, "duration", { value: 1400 });
    fireEvent.loadedMetadata(video);
    expect(video.currentTime).toBe(0);
  });
  it("starts finished episodes from zero and saves pause, seek and page-hide positions", async () => {
    vi.mocked(getPlaybackProgress).mockResolvedValue({ ...saved, position_seconds: 1397 });
    const view = render(<ResumePlayer client={client} record={record} isHls={false} videoUrl="https://example.test/a.mp4" title="播放器" onPosition={vi.fn()} />);
    await waitFor(() => expect(view.container.querySelector("video")!.style.visibility).not.toBe("hidden"));
    const video = view.container.querySelector("video")!;
    Object.defineProperty(video, "duration", { value: 1400 });
    fireEvent.loadedMetadata(video);
    expect(video.currentTime).toBe(0);
    for (const [position, trigger] of [[100, () => fireEvent.pause(video)], [200, () => fireEvent.seeked(video)], [300, () => fireEvent(window, new Event("pagehide"))]] as const) {
      video.currentTime = position; trigger();
      expect(savePlaybackProgress).toHaveBeenLastCalledWith(client, expect.objectContaining({ position_seconds: position }));
    }
  });
  it("stops retrying an unsuccessful seek and reports failure without saving zero", async () => {
    const onPlaybackError = vi.fn();
    const view = render(<ResumePlayer client={client} record={record} isHls={false} videoUrl="https://example.test/a.mp4" title="播放器" onPosition={vi.fn()} onPlaybackError={onPlaybackError} />);
    await waitFor(() => expect(view.container.querySelector("video")!.style.visibility).not.toBe("hidden"));
    const video = view.container.querySelector("video")!;
    Object.defineProperty(video, "duration", { value: 1400 });
    Object.defineProperty(video, "currentTime", { get: () => 0, set: () => {}, configurable: true });
    vi.useFakeTimers();
    fireEvent.loadedMetadata(video);
    for (let attempt = 0; attempt < 4; attempt++) fireEvent.canPlay(video);
    expect(onPlaybackError).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(24_000); });
    expect(onPlaybackError).toHaveBeenCalledOnce();
    fireEvent.timeUpdate(video);
    expect(savePlaybackProgress).not.toHaveBeenCalled();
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
