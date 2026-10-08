import "@testing-library/jest-dom/vitest";
import type Hls from "hls.js";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadHls } from "../lib/playback/hls";
import { getPlaybackProgress } from "../lib/playback/progressService";
import type { AppSupabaseClient } from "../lib/supabase/client";
import { ResumePlayer } from "./ResumePlayer";

vi.mock("../lib/playback/hls", () => ({ loadHls: vi.fn() }));
vi.mock("../lib/playback/progressService", async original => ({
  ...await original<typeof import("../lib/playback/progressService")>(),
  getPlaybackProgress: vi.fn(), savePlaybackProgress: vi.fn().mockResolvedValue(undefined)
}));
const instances: FakeHls[] = [];
class FakeHls {
  static isSupported = () => true;
  loadSource = vi.fn();
  attachMedia = vi.fn();
  destroy = vi.fn();
  constructor() { instances.push(this); }
}
const constructor = FakeHls as unknown as typeof Hls;
const record = { user_id: "a", subject_id: 42, episode_id: 1, episode_sort: 1, title: "测试", cover: "",
  source_id: "yhdm", detail_url: "https://fixture.test/detail", source_label: "fixture", resource_title: "测试", source_episode_url: null };
const props = { client: {} as AppSupabaseClient, record, isHls: true, title: "播放器", videoUrl: "https://fixture.test/one.m3u8", onPosition: vi.fn() };
beforeEach(() => {
  instances.length = 0;
  vi.mocked(loadHls).mockReset().mockResolvedValue(constructor);
  vi.mocked(getPlaybackProgress).mockReset().mockResolvedValue({ ...record, position_seconds: 124, duration_seconds: 1400, updated_at: "2026-09-21" });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, "canPlayType").mockReturnValue("");
});
afterEach(() => vi.restoreAllMocks());

it.each(["native-hls", "mp4", "iframe"])("does not load the HLS module for %s", async kind => {
  if (kind === "native-hls") vi.mocked(HTMLMediaElement.prototype.canPlayType).mockReturnValue("maybe");
  const view = render(<ResumePlayer {...props} isHls={kind !== "mp4"} iframeUrl={kind === "iframe" ? "https://fixture.test/frame" : undefined} />);
  await act(async () => {});
  expect(loadHls).not.toHaveBeenCalled();
  if (kind !== "iframe") expect(view.container.querySelector("video")).toHaveAttribute("src", props.videoUrl);
});

it("attaches the dynamically loaded HLS engine, restores progress and destroys it on unmount", async () => {
  const view = render(<ResumePlayer {...props} />);
  await waitFor(() => expect(instances).toHaveLength(1));
  const video = view.container.querySelector("video")!;
  expect(instances[0].loadSource).toHaveBeenCalledWith(props.videoUrl);
  expect(instances[0].attachMedia).toHaveBeenCalledWith(video);
  Object.defineProperty(video, "duration", { value: 1400 });
  fireEvent.loadedMetadata(video);
  expect(video.currentTime).toBe(124);
  expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce();
  view.unmount();
  expect(instances[0].destroy).toHaveBeenCalledOnce();
  expect(video).not.toHaveAttribute("src");
});

it("ignores a module that finishes loading after the playback session is unmounted", async () => {
  let finish!: (value: typeof Hls) => void;
  vi.mocked(loadHls).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const view = render(<ResumePlayer {...props} />);
  expect(loadHls).toHaveBeenCalledOnce();
  view.unmount();
  await act(async () => finish(constructor));
  expect(instances).toHaveLength(0);
});

it("only attaches the current source when older async initialization finishes late", async () => {
  let finish!: (value: typeof Hls) => void;
  vi.mocked(loadHls).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const view = render(<ResumePlayer {...props} />);
  view.rerender(<ResumePlayer {...props} videoUrl="https://fixture.test/two.m3u8" />);
  await waitFor(() => expect(instances).toHaveLength(1));
  await act(async () => finish(constructor));
  expect(instances).toHaveLength(1);
  expect(instances[0].loadSource).toHaveBeenCalledWith("https://fixture.test/two.m3u8");
});

it("reports module failure through the existing playback error callback without late side effects", async () => {
  vi.mocked(loadHls).mockRejectedValue(new Error("chunk unavailable"));
  const onPlaybackError = vi.fn();
  const view = render(<ResumePlayer {...props} onPlaybackError={onPlaybackError} />);
  await waitFor(() => expect(onPlaybackError).toHaveBeenCalledOnce());
  expect(instances).toHaveLength(0);
  view.unmount();
});

it("shows the existing failure message when the source has no playback error callback", async () => {
  vi.mocked(loadHls).mockRejectedValue(new Error("chunk unavailable"));
  const view = render(<ResumePlayer {...props} />);
  await waitFor(() => expect(view.getByRole("status")).toHaveTextContent("播放地址解析失败，请稍后重试。"));
  expect(instances).toHaveLength(0);
});

it("ignores module failure after unmount", async () => {
  let reject!: (error: Error) => void;
  vi.mocked(loadHls).mockReturnValue(new Promise((_resolve, fail) => { reject = fail; }));
  const onPlaybackError = vi.fn();
  const view = render(<ResumePlayer {...props} onPlaybackError={onPlaybackError} />);
  view.unmount();
  await act(async () => reject(new Error("late failure")));
  expect(onPlaybackError).not.toHaveBeenCalled();
});

it("uses the original URL when the loaded engine is unsupported", async () => {
  vi.mocked(loadHls).mockResolvedValue({ isSupported: () => false } as typeof Hls);
  const view = render(<ResumePlayer {...props} />);
  await waitFor(() => expect(view.container.querySelector("video")).toHaveAttribute("src", props.videoUrl));
  expect(instances).toHaveLength(0);
});
