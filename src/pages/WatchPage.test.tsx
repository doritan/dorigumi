import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSubject, getVideoResourceEpisodes, getVideoEpisodeLines, resolveVideoEpisodeSource, searchVideoResources } from "../api/client";
import { createDownloadJob } from "../api/downloads";
import { resolveNativePlayback } from "../api/nativePlayback";
import { getPlaybackProgress, savePlaybackProgress } from "../lib/playback/progressService";
import { useAuth } from "../contexts/AuthContext";
import { getSubjectUserState, markEpisodeWatched } from "../lib/following/followingService";
import { WatchPage } from "./WatchPage";
import type { VideoEpisodeLine } from "../types/video";

const hlsMock = vi.hoisted(() => ({
  attachMedia: vi.fn(),
  destroy: vi.fn(),
  isSupported: vi.fn(() => true),
  loadSource: vi.fn()
}));

vi.mock("../api/client", () => ({
  getSubject: vi.fn(),
  searchVideoResources: vi.fn(),
  getVideoResourceEpisodes: vi.fn(),
  getVideoEpisodeLines: vi.fn(),
  resolveVideoEpisodeSource: vi.fn()
}));

vi.mock("../api/downloads", () => ({ createDownloadJob: vi.fn() }));
vi.mock("../api/nativePlayback", () => ({ resolveNativePlayback: vi.fn() }));

vi.mock("../lib/playback/sourceEpisodes", async (importOriginal) => ({
  ...await importOriginal<typeof import("../lib/playback/sourceEpisodes")>(),
  loadSourceEpisodes: (sourceId: string, detailUrl: string) => getVideoResourceEpisodes(sourceId, detailUrl)
}));

vi.mock("../lib/playback/progressService", async (importOriginal) => ({
  ...await importOriginal<typeof import("../lib/playback/progressService")>(),
  getPlaybackProgress: vi.fn().mockResolvedValue(null),
  savePlaybackProgress: vi.fn().mockResolvedValue(undefined)
}));

vi.mock("hls.js", () => ({
  default: class MockHls {
    static isSupported = hlsMock.isSupported;

    loadSource = hlsMock.loadSource;
    attachMedia = hlsMock.attachMedia;
    destroy = hlsMock.destroy;
  }
}));

vi.mock("../contexts/AuthContext", () => ({
  useAuth: vi.fn()
}));

vi.mock("../lib/following/followingService", () => ({
  getSubjectUserState: vi.fn(),
  markEpisodeWatched: vi.fn()
}));

const getSubjectMock = vi.mocked(getSubject);
const getVideoResourceEpisodesMock = vi.mocked(getVideoResourceEpisodes);
const resolveVideoEpisodeSourceMock = vi.mocked(resolveVideoEpisodeSource);
const useAuthMock = vi.mocked(useAuth);
const getSubjectUserStateMock = vi.mocked(getSubjectUserState);
const markEpisodeWatchedMock = vi.mocked(markEpisodeWatched);
const authClient = {};
const createDownloadJobMock = vi.mocked(createDownloadJob);

function BrowserBackButton() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(-1)}>
      Browser back
    </button>
  );
}

function subjectFixture() {
  return {
    id: 42,
    title: "测试番剧",
    originalTitle: "Test Anime",
    cover: "",
    score: 8,
    rank: 1,
    heat: 100,
    tags: [],
    episodes: [
      { id: 1, sort: 1, name: "Episode 1", nameCn: "第一集" },
      { id: 2, sort: 2, name: "Episode 2", nameCn: "第二集" }
    ],
    characters: [],
    staff: []
  };
}

describe("WatchPage", () => {
  afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  beforeEach(() => {
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
    vi.mocked(getPlaybackProgress).mockReset().mockResolvedValue(null);
    vi.mocked(savePlaybackProgress).mockReset().mockResolvedValue(undefined);
    vi.mocked(searchVideoResources).mockReset().mockResolvedValue([]);
    getSubjectMock.mockReset();
    getVideoResourceEpisodesMock.mockReset();
    vi.mocked(getVideoEpisodeLines).mockReset().mockResolvedValue([]);
    resolveVideoEpisodeSourceMock.mockReset();
    vi.mocked(resolveNativePlayback).mockReset().mockImplementation((_client, sourceId, url) => resolveVideoEpisodeSource(sourceId, url));
    getSubjectUserStateMock.mockReset();
    markEpisodeWatchedMock.mockReset();
    createDownloadJobMock.mockReset().mockResolvedValue({ id: "job-1" } as Awaited<ReturnType<typeof createDownloadJob>>);
    hlsMock.attachMedia.mockClear();
    hlsMock.destroy.mockClear();
    hlsMock.isSupported.mockReturnValue(true);
    hlsMock.loadSource.mockClear();
    useAuthMock.mockReturnValue({
      status: "anonymous",
      user: null,
      profile: null,
      client: {},
      signIn: vi.fn(),
      register: vi.fn(),
      resetPassword: vi.fn(),
      signOut: vi.fn(),
      refreshProfile: vi.fn()
    } as unknown as ReturnType<typeof useAuth>);
  });

  it("blocks unauthenticated playback before loading subject data", () => {
    render(
      <MemoryRouter initialEntries={["/watch/42/1"]}>
        <Routes>
          <Route path="/watch/:subjectId/:episodeId" element={<WatchPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByText("未登录无法观看")).toBeInTheDocument();
    expect(getSubjectMock).not.toHaveBeenCalled();
  });

  it.each(["age", "dmbus"])("uses native %s playback and saves the actual default episode URL", async (sourceId) => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    useAuthMock.mockReturnValue({ status: "authenticated", user: { id: "user-1" }, client: authClient } as ReturnType<typeof useAuth>);
    getSubjectMock.mockResolvedValue(subjectFixture());
    getSubjectUserStateMock.mockResolvedValue({ follow: null, watchedEpisodeIds: new Set(), latestWatchedEpisodeId: null });
    const episodeUrl = `https://example.test/${sourceId}/1`;
    getVideoResourceEpisodesMock.mockResolvedValue([{ title: "第01集", sort: 1, url: episodeUrl }]);
    vi.mocked(resolveNativePlayback).mockResolvedValue({ kind: "video", pageUrl: episodeUrl, videoUrl: "/api/video-sources/native/stream/test" });
    markEpisodeWatchedMock.mockResolvedValue();
    const view = render(<MemoryRouter initialEntries={[`/watch/42/1?sourceId=${sourceId}&detailUrl=https%3A%2F%2Fexample.test%2Fdetail`]}>
      <Routes><Route path="/watch/:subjectId/:episodeId" element={<WatchPage />} /></Routes>
    </MemoryRouter>);
    await waitFor(() => expect(view.container.querySelector("video")).toHaveAttribute("src", "/api/video-sources/native/stream/test"));
    const video = view.container.querySelector("video")!;
    await waitFor(() => expect(video.style.visibility).not.toBe("hidden"));
    Object.defineProperty(video, "duration", { value: 1400 });
    fireEvent.loadedMetadata(video);
    video.currentTime = 321;
    fireEvent.pause(video);
    expect(savePlaybackProgress).toHaveBeenLastCalledWith(authClient, expect.objectContaining({ source_id: sourceId,
      source_episode_url: episodeUrl, position_seconds: 321 }));
    expect(resolveVideoEpisodeSourceMock).not.toHaveBeenCalled();
  });

  it.each(["age", "dmbus", "sotvla"])("switches %s episode lines and keeps the selection for the next episode", async (sourceId) => {
    useAuthMock.mockReturnValue({ status: "authenticated", user: { id: "user-1" }, client: authClient } as ReturnType<typeof useAuth>);
    getSubjectMock.mockResolvedValue(subjectFixture());
    getSubjectUserStateMock.mockResolvedValue({ follow: null, watchedEpisodeIds: new Set(), latestWatchedEpisodeId: null });
    const urlFor = (line: number, ep: number) => sourceId === "age" ? `https://www.agedm.io/play/42/${line}/${ep}`
      : sourceId === "sotvla" ? `https://www.sotvla.cc/play.php?api_id=1&vod_id=42&src=${line - 1}&ep=${ep - 1}`
      : `https://dmbus.cc/p/468-${line}-${ep}.html`;
    const episodes = [1, 2].flatMap(line => [1, 2].map(ep => ({ title: String(ep), sort: ep,
      url: urlFor(line, ep), lineName: `线路${line}`, sourceOrder: line, lineId: `${sourceId}:${line}` })));
    const iframeFor = (url: string) => `https://player.test/?episodeUrl=${encodeURIComponent(url)}`;
    getVideoResourceEpisodesMock.mockResolvedValue(episodes);
    resolveVideoEpisodeSourceMock.mockImplementation(async (_source, url) => ({ kind: "iframe", pageUrl: url,
      iframeUrl: iframeFor(url) }));
    markEpisodeWatchedMock.mockResolvedValue();
    render(<MemoryRouter initialEntries={[`/watch/42/1?sourceId=${sourceId}&detailUrl=https%3A%2F%2Fexample.test%2Fdetail`]}>
      <Routes><Route path="/watch/:subjectId/:episodeId" element={<WatchPage />} /></Routes>
    </MemoryRouter>);
    const lines = await screen.findByRole("group", { name: "当前集播放线路" });
    expect(within(lines).getByRole("button", { name: "线路1" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(lines).getByRole("button", { name: "线路2" }));
    await waitFor(() => expect(screen.getByTitle("测试番剧 1. 第一集")).toHaveAttribute("src", iframeFor(episodes[2].url)));
    expect(within(lines).getByRole("button", { name: "线路2" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.load(screen.getByTitle("测试番剧 1. 第一集"));
    await waitFor(() => expect(savePlaybackProgress).toHaveBeenLastCalledWith(authClient,
      expect.objectContaining({ source_episode_url: episodes[2].url })));
    fireEvent.click(within(screen.getByRole("region", { name: "集数列表" })).getAllByRole("button", { name: "2 第二集" })[0]);
    await waitFor(() => expect(screen.getByTitle("测试番剧 2. 第二集")).toHaveAttribute("src", iframeFor(episodes[3].url)));
    expect(getVideoEpisodeLines).not.toHaveBeenCalled();
  });

  it("loads only the current YHDM episode's lines and keeps the provider when the next episode reorders them", async () => {
    useAuthMock.mockReturnValue({ status: "authenticated", user: { id: "user-1" }, client: authClient } as ReturnType<typeof useAuth>);
    getSubjectMock.mockResolvedValue(subjectFixture());
    getSubjectUserStateMock.mockResolvedValue({ follow: null, watchedEpisodeIds: new Set(), latestWatchedEpisodeId: null });
    const episodeUrl = (ep: number) => `https://yhdm.one/vod-play/42/ep${ep}.html`;
    const lineUrl = (ep: number, id: string) => `${episodeUrl(ep)}?dorigumiLine=${encodeURIComponent(id)}`;
    getVideoResourceEpisodesMock.mockResolvedValue([1, 2].map(ep => ({ title: `第${ep}集`, sort: ep, url: episodeUrl(ep) })));
    vi.mocked(getVideoEpisodeLines).mockImplementation(async (_source, url) => {
      const ep = url === episodeUrl(1) ? 1 : 2;
      const providers = ep === 1 ? ["ikzy:1", "hnzy:1", "hnzy:2"] : ["hnzy:1", "ikzy:1", "hnzy:2"];
      return providers.map((lineId, index) => ({ lineId, lineName: lineId.startsWith("ik") ? "IK" : "HN",
        sourceOrder: index + 1, url: lineUrl(ep, lineId) }));
    });
    resolveVideoEpisodeSourceMock.mockImplementation(async (_source, url) => ({ kind: "iframe", pageUrl: url,
      iframeUrl: `https://player.test/?episodeUrl=${encodeURIComponent(url)}` }));
    markEpisodeWatchedMock.mockResolvedValue();
    render(<MemoryRouter initialEntries={["/watch/42/1?sourceId=yhdm&detailUrl=https%3A%2F%2Fyhdm.one%2Fvod%2F42.html"]}>
      <Routes><Route path="/watch/:subjectId/:episodeId" element={<WatchPage />} /></Routes>
    </MemoryRouter>);
    const lines = await screen.findByRole("group", { name: "当前集播放线路" });
    fireEvent.click(within(lines).getByRole("button", { name: "HN · 线路2" }));
    await waitFor(() => expect(resolveVideoEpisodeSource).toHaveBeenLastCalledWith("yhdm", lineUrl(1, "hnzy:1")));
    expect(getVideoEpisodeLines).toHaveBeenCalledTimes(1);
    fireEvent.load(await screen.findByTitle("测试番剧 1. 第一集"));
    await waitFor(() => expect(savePlaybackProgress).toHaveBeenLastCalledWith(authClient,
      expect.objectContaining({ source_episode_url: lineUrl(1, "hnzy:1") })));
    fireEvent.click(within(screen.getByRole("region", { name: "集数列表" })).getAllByRole("button", { name: "2 第二集" })[0]);
    await waitFor(() => expect(resolveVideoEpisodeSource).toHaveBeenLastCalledWith("yhdm", lineUrl(2, "hnzy:1")));
    expect(screen.getByRole("button", { name: "HN · 线路1" })).toHaveAttribute("aria-pressed", "true");
    expect(vi.mocked(getVideoEpisodeLines).mock.calls.map(([, url]) => url)).toEqual([episodeUrl(1), episodeUrl(2)]);
  });

  it("preserves a saved YHDM provider when its line list fails and refreshes the list on request", async () => {
    useAuthMock.mockReturnValue({ status: "authenticated", user: { id: "user-1" }, client: authClient } as ReturnType<typeof useAuth>);
    getSubjectMock.mockResolvedValue(subjectFixture());
    getSubjectUserStateMock.mockResolvedValue({ follow: null, watchedEpisodeIds: new Set(), latestWatchedEpisodeId: null });
    const base = "https://yhdm.one/vod-play/42/ep1.html";
    const selected = `${base}?dorigumiLine=hnzy%3A1`;
    getVideoResourceEpisodesMock.mockResolvedValue([{ title: "第1集", sort: 1, url: base }]);
    vi.mocked(getVideoEpisodeLines).mockRejectedValueOnce(new Error("unavailable")).mockResolvedValue([
      { url: selected, lineId: "hnzy:1", lineName: "HN", sourceOrder: 1 },
      { url: `${base}?dorigumiLine=ikzy%3A1`, lineId: "ikzy:1", lineName: "IK", sourceOrder: 2 },
    ]);
    resolveVideoEpisodeSourceMock.mockResolvedValue({ kind: "iframe", pageUrl: selected, iframeUrl: "https://player.test/" });
    markEpisodeWatchedMock.mockResolvedValue();
    const params = new URLSearchParams({ sourceId: "yhdm", detailUrl: "https://yhdm.one/vod/42.html", sourceEpisodeUrl: selected });
    render(<MemoryRouter initialEntries={[`/watch/42/1?${params}`]}><Routes>
      <Route path="/watch/:subjectId/:episodeId" element={<WatchPage />} /></Routes></MemoryRouter>);
    await screen.findByTitle("测试番剧 1. 第一集");
    expect(resolveVideoEpisodeSource).toHaveBeenLastCalledWith("yhdm", selected);
    expect(screen.getByText(/线路列表暂时无法加载/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "更多操作" }));
    fireEvent.click(screen.getByRole("button", { name: "刷新播放器" }));
    const lines = await screen.findByRole("group", { name: "当前集播放线路" });
    expect(within(lines).getByRole("button", { name: "HN" })).toHaveAttribute("aria-pressed", "true");
    expect(getVideoEpisodeLines).toHaveBeenCalledTimes(2);
  });

  it("cancels the previous episode's line request and ignores its late result", async () => {
    useAuthMock.mockReturnValue({ status: "authenticated", user: { id: "user-1" }, client: authClient } as ReturnType<typeof useAuth>);
    getSubjectMock.mockResolvedValue(subjectFixture());
    getSubjectUserStateMock.mockResolvedValue({ follow: null, watchedEpisodeIds: new Set(), latestWatchedEpisodeId: null });
    const base = (ep: number) => `https://yhdm.one/vod-play/42/ep${ep}.html`;
    const lines = (ep: number) => ["ikzy:1", "hnzy:1"].map((lineId, index) => ({ lineId, lineName: index ? "HN" : "IK",
      sourceOrder: index + 1, url: `${base(ep)}?dorigumiLine=${encodeURIComponent(lineId)}` }));
    let finish!: (value: VideoEpisodeLine[]) => void;
    vi.mocked(getVideoEpisodeLines).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValue(lines(2));
    getVideoResourceEpisodesMock.mockResolvedValue([1, 2].map(ep => ({ title: `第${ep}集`, sort: ep, url: base(ep) })));
    resolveVideoEpisodeSourceMock.mockImplementation(async (_source, url) => ({ kind: "iframe", pageUrl: url, iframeUrl: "https://player.test/second" }));
    markEpisodeWatchedMock.mockResolvedValue();
    render(<MemoryRouter initialEntries={["/watch/42/1?sourceId=yhdm&detailUrl=https%3A%2F%2Fyhdm.one%2Fvod%2F42.html"]}>
      <Routes><Route path="/watch/:subjectId/:episodeId" element={<WatchPage />} /></Routes>
    </MemoryRouter>);
    await waitFor(() => expect(getVideoEpisodeLines).toHaveBeenCalledTimes(1));
    fireEvent.click(within(screen.getByRole("region", { name: "集数列表" })).getAllByRole("button", { name: "2 第二集" })[0]);
    await screen.findByTitle("测试番剧 2. 第二集");
    expect(vi.mocked(getVideoEpisodeLines).mock.calls[0][2]?.aborted).toBe(true);
    finish(lines(1));
    await waitFor(() => expect(resolveVideoEpisodeSource).toHaveBeenLastCalledWith("yhdm", lines(2)[0].url));
    expect(vi.mocked(resolveVideoEpisodeSource).mock.calls.every(([, url]) => url.includes("/ep2.html"))).toBe(true);
  });

  it("shows expired authentication without silently opening an iframe", async () => {
    useAuthMock.mockReturnValue({ status: "authenticated", user: { id: "user-1" }, client: authClient } as ReturnType<typeof useAuth>);
    getSubjectMock.mockResolvedValue(subjectFixture());
    getSubjectUserStateMock.mockResolvedValue({ follow: null, watchedEpisodeIds: new Set(), latestWatchedEpisodeId: null });
    getVideoResourceEpisodesMock.mockResolvedValue([{ title: "第01集", sort: 1, url: "https://dmbus.cc/p/859-1-1.html" }]);
    vi.mocked(resolveNativePlayback).mockRejectedValue(new Error("登录状态已失效，请重新登录"));
    render(<MemoryRouter initialEntries={["/watch/42/1?sourceId=dmbus&detailUrl=https%3A%2F%2Fdmbus.cc%2Fv%2F859.html"]}>
      <Routes><Route path="/watch/:subjectId/:episodeId" element={<WatchPage />} /></Routes>
    </MemoryRouter>);
    expect(await screen.findByRole("alert")).toHaveTextContent("登录状态已失效");
    expect(resolveVideoEpisodeSourceMock).not.toHaveBeenCalled();
  });

  it("re-resolves a failed stream once at the observed playhead, then falls back to iframe", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    useAuthMock.mockReturnValue({ status: "authenticated", user: { id: "user-1" }, client: authClient } as ReturnType<typeof useAuth>);
    getSubjectMock.mockResolvedValue(subjectFixture());
    getSubjectUserStateMock.mockResolvedValue({ follow: null, watchedEpisodeIds: new Set(), latestWatchedEpisodeId: null });
    const episodeUrl = "https://dmbus.cc/p/859-1-1.html";
    getVideoResourceEpisodesMock.mockResolvedValue([{ title: "第01集", sort: 1, url: episodeUrl }]);
    vi.mocked(resolveNativePlayback).mockResolvedValue({ kind: "video", pageUrl: episodeUrl, videoUrl: "/api/video-sources/native/stream/test" });
    resolveVideoEpisodeSourceMock.mockResolvedValue({ kind: "iframe", pageUrl: episodeUrl, iframeUrl: "https://player.test/" });
    markEpisodeWatchedMock.mockResolvedValue();
    const view = render(<MemoryRouter initialEntries={["/watch/42/1?sourceId=dmbus&detailUrl=https%3A%2F%2Fdmbus.cc%2Fv%2F859.html"]}>
      <Routes><Route path="/watch/:subjectId/:episodeId" element={<WatchPage />} /></Routes>
    </MemoryRouter>);
    await waitFor(() => expect(view.container.querySelector("video")?.style.visibility).toBe(""));
    const first = view.container.querySelector("video")!;
    Object.defineProperty(first, "duration", { value: 1400 });
    fireEvent.loadedMetadata(first);
    first.currentTime = 321;
    fireEvent.timeUpdate(first);
    vi.mocked(getPlaybackProgress).mockResolvedValue(vi.mocked(savePlaybackProgress).mock.calls.at(-1)![1]);
    fireEvent.error(first);
    await waitFor(() => expect(resolveNativePlayback).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(view.container.querySelector("video")).not.toBe(first));
    const second = view.container.querySelector("video")!;
    await waitFor(() => expect(second.style.visibility).not.toBe("hidden"));
    Object.defineProperty(second, "duration", { value: 1400 });
    fireEvent.loadedMetadata(second);
    expect(second.currentTime).toBe(321);
    fireEvent.error(second);
    expect(await screen.findByTitle("测试番剧 1. 第一集")).toHaveAttribute("src", "https://player.test/");
    expect(screen.getByText("此线路仅记录集数，暂不支持按时间续播。")).toBeInTheDocument();
    expect(resolveNativePlayback).toHaveBeenCalledTimes(2);
    fireEvent.load(screen.getByTitle("测试番剧 1. 第一集"));
    expect(savePlaybackProgress).toHaveBeenLastCalledWith(authClient, expect.objectContaining({ position_seconds: 321 }));
  });

  it("does not fall back to episode one and supports an explicit resource choice", async () => {
    useAuthMock.mockReturnValue({ status: "authenticated", user: { id: "user-1" }, client: authClient } as ReturnType<typeof useAuth>);
    getSubjectMock.mockResolvedValue(subjectFixture());
    getSubjectUserStateMock.mockResolvedValue({ follow: null, watchedEpisodeIds: new Set(), latestWatchedEpisodeId: null });
    getVideoResourceEpisodesMock.mockResolvedValue([{ title: "正片", sort: 1, url: "https://example.test/manual" }]);
    resolveVideoEpisodeSourceMock.mockResolvedValue({ kind: "iframe", pageUrl: "https://example.test/manual", iframeUrl: "https://example.test/frame" });
    markEpisodeWatchedMock.mockResolvedValue();
    render(<MemoryRouter initialEntries={["/watch/42/2?sourceId=age&detailUrl=https%3A%2F%2Fexample.test%2Fmanual"]}>
      <Routes><Route path="/watch/:subjectId/:episodeId" element={<WatchPage />} /></Routes>
    </MemoryRouter>);
    expect(await screen.findByText(/当前视频源没有匹配到这一集/)).toBeInTheDocument();
    expect(resolveVideoEpisodeSourceMock).not.toHaveBeenCalled();
    expect(markEpisodeWatchedMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "正片" }));
    expect(await screen.findByTitle("测试番剧 2. 第二集")).toBeInTheDocument();
    expect(resolveVideoEpisodeSourceMock).toHaveBeenCalledWith("age", "https://example.test/manual");
    // The existing parse-success watched marker remains unchanged.
    expect(markEpisodeWatchedMock).toHaveBeenCalledWith(authClient, "user-1", 42, expect.objectContaining({ id: 2 }));
  });

  it("matches continuous Bangumi numbers to season resources and keeps the selected line when advancing", async () => {
    useAuthMock.mockReturnValue({ status: "authenticated", user: { id: "user-1" }, client: authClient } as ReturnType<typeof useAuth>);
    getSubjectMock.mockResolvedValue({ ...subjectFixture(), episodes: [
      { id: 1, sort: 25, ep: 1, name: "Episode 25", nameCn: "第一集" },
      { id: 2, sort: 26, ep: 2, name: "Episode 26", nameCn: "第二集" }
    ] });
    getSubjectUserStateMock.mockResolvedValue({ follow: null, watchedEpisodeIds: new Set(), latestWatchedEpisodeId: null });
    const episodes = [1, 2].flatMap(line => [1, 2].map(ep => ({
      title: `第${ep}集`, sort: ep, url: `https://example.test/${line}/${ep}`,
      lineId: `line:${line}`, lineName: `线路${line}`, sourceOrder: line
    })));
    getVideoResourceEpisodesMock.mockResolvedValue(episodes);
    resolveVideoEpisodeSourceMock.mockImplementation(async (_source, url) => ({ kind: "iframe", pageUrl: url, iframeUrl: url }));
    markEpisodeWatchedMock.mockResolvedValue();
    render(<MemoryRouter initialEntries={["/watch/42/1?sourceId=age&detailUrl=https%3A%2F%2Fexample.test%2Fseason3"]}>
      <Routes><Route path="/watch/:subjectId/:episodeId" element={<WatchPage />} /></Routes>
    </MemoryRouter>);
    await waitFor(() => expect(screen.getByTitle("测试番剧 25. 第一集")).toHaveAttribute("src", episodes[0].url));
    fireEvent.click(screen.getByRole("button", { name: "线路2" }));
    await waitFor(() => expect(screen.getByTitle("测试番剧 25. 第一集")).toHaveAttribute("src", episodes[2].url));
    fireEvent.click(within(screen.getByRole("region", { name: "集数列表" })).getAllByRole("button", { name: "26 第二集" })[0]);
    await waitFor(() => expect(screen.getByTitle("测试番剧 26. 第二集")).toHaveAttribute("src", episodes[3].url));
    expect(markEpisodeWatchedMock).toHaveBeenLastCalledWith(authClient, "user-1", 42,
      expect.objectContaining({ id: 2, sort: 26 }));
  });

  it("downloads the seasonal DMBUS episode while playing a continuously numbered source", async () => {
    useAuthMock.mockReturnValue({ status: "authenticated", user: { id: "user-1" }, client: authClient } as ReturnType<typeof useAuth>);
    getSubjectMock.mockResolvedValue({ ...subjectFixture(), episodes: [
      { id: 1, sort: 25, name: "Episode 25", nameCn: "第一集" },
      { id: 2, sort: 26, name: "Episode 26", nameCn: "第二集" }
    ] });
    getSubjectUserStateMock.mockResolvedValue({ follow: null, watchedEpisodeIds: new Set(), latestWatchedEpisodeId: null });
    getVideoResourceEpisodesMock.mockImplementation(async source => source === "age" ? [
      { title: "第25集", sort: 25, url: "https://example.test/age/25" },
      { title: "第26集", sort: 26, url: "https://example.test/age/26" }
    ] : [
      { title: "第1集", sort: 1, url: "https://example.test/dmbus/1" },
      { title: "第2集", sort: 2, url: "https://example.test/dmbus/2" }
    ]);
    vi.mocked(searchVideoResources).mockResolvedValue([{
      sourceId: "dmbus", sourceLabel: "动漫巴士", status: "ready", results: [{
        id: "season3", sourceId: "dmbus", sourceLabel: "动漫巴士", title: "测试番剧", detailUrl: "https://example.test/dmbus/season3"
      }]
    }]);
    resolveVideoEpisodeSourceMock.mockImplementation(async (_source, url) => ({ kind: "iframe", pageUrl: url, iframeUrl: url }));
    markEpisodeWatchedMock.mockResolvedValue();
    render(<MemoryRouter initialEntries={["/watch/42/2?sourceId=age&detailUrl=https%3A%2F%2Fexample.test%2Fcontinuous"]}>
      <Routes><Route path="/watch/:subjectId/:episodeId" element={<WatchPage />} /><Route path="/downloads" element={<p>Download manager</p>} /></Routes>
    </MemoryRouter>);
    expect(await screen.findByTitle("测试番剧 26. 第二集")).toHaveAttribute("src", "https://example.test/age/26");
    fireEvent.click(screen.getByRole("button", { name: "更多操作" }));
    fireEvent.click(screen.getByRole("button", { name: "下载本集 · 动漫巴士" }));
    await waitFor(() => expect(createDownloadJobMock).toHaveBeenCalledWith(authClient, expect.objectContaining({
      sourceId: "dmbus", episodeUrls: ["https://example.test/dmbus/2"]
    })));
  });

  it("opens the AGE picker for a reminder without a saved source and plays the exact requested episode", async () => {
    useAuthMock.mockReturnValue({ status: "authenticated", user: { id: "user-1" }, client: authClient } as ReturnType<typeof useAuth>);
    getSubjectMock.mockResolvedValue(subjectFixture());
    getSubjectUserStateMock.mockResolvedValue({ follow: null, watchedEpisodeIds: new Set(), latestWatchedEpisodeId: null });
    getVideoResourceEpisodesMock.mockResolvedValue([{ title: "第02集", sort: 2, url: "https://example.test/age/2" }]);
    resolveVideoEpisodeSourceMock.mockResolvedValue({ kind: "iframe", pageUrl: "https://example.test/age/2", iframeUrl: "https://example.test/frame" });
    markEpisodeWatchedMock.mockResolvedValue();
    vi.mocked(searchVideoResources).mockImplementation(async (_title, _original, sourceId = "age") => [{ sourceId,
      sourceLabel: sourceId, status: "ready", results: [{ id: "first-watch", sourceId, sourceLabel: sourceId,
        title: `${sourceId} 首次观看资源`, detailUrl: `https://example.test/${sourceId}/first-watch` }] }]);
    render(<MemoryRouter initialEntries={["/watch/42/2"]}>
      <Routes><Route path="/watch/:subjectId/:episodeId" element={<WatchPage />} /></Routes>
    </MemoryRouter>);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /AGE 动漫/ })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(await screen.findByRole("button", { name: /age 首次观看资源/ }));
    expect(await screen.findByTitle("测试番剧 2. 第二集")).toBeInTheDocument();
    expect(resolveVideoEpisodeSourceMock).toHaveBeenCalledWith("age", "https://example.test/age/2");
  });

  it("switches source in place, preserves episode two and shows source update progress", async () => {
    useAuthMock.mockReturnValue({ status: "authenticated", user: { id: "user-1" }, client: authClient } as ReturnType<typeof useAuth>);
    getSubjectMock.mockResolvedValue(subjectFixture());
    getSubjectUserStateMock.mockResolvedValue({ follow: null, watchedEpisodeIds: new Set(), latestWatchedEpisodeId: null });
    getVideoResourceEpisodesMock.mockImplementation(async (source) => [{ title: "第02集", sort: 2, url: `https://example.test/${source}/2` }]);
    resolveVideoEpisodeSourceMock.mockImplementation(async (_source, url) => ({ kind: "iframe", pageUrl: url, iframeUrl: url }));
    markEpisodeWatchedMock.mockResolvedValue();
    vi.mocked(searchVideoResources).mockImplementation(async (_title, _original, sourceId = "age") => [{ sourceId,
      sourceLabel: sourceId, status: "ready", results: [{ id: "switch-test", sourceId, sourceLabel: sourceId,
        title: `${sourceId} 测试资源`, detailUrl: `https://example.test/${sourceId}/switch-test` }] }]);
    render(<MemoryRouter initialEntries={["/watch/42/2?sourceId=age&detailUrl=https%3A%2F%2Fexample.test%2Fage"]}>
      <Routes><Route path="/watch/:subjectId/:episodeId" element={<WatchPage />} /></Routes>
    </MemoryRouter>);
    await screen.findByTitle("测试番剧 2. 第二集");
    fireEvent.click(screen.getByRole("button", { name: "切换视频源" }));
    fireEvent.click(screen.getByRole("tab", { name: /动漫巴士/ }));
    const resource = await screen.findByRole("button", { name: /dmbus 测试资源.*更新至第 2 集/ });
    fireEvent.click(resource);
    await waitFor(() => expect(screen.getByTitle("测试番剧 2. 第二集")).toHaveAttribute("src", "https://example.test/dmbus/2"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows a detail back button and iframe playback without source-switch guidance", async () => {
    useAuthMock.mockReturnValue({
      status: "authenticated",
      user: { id: "user-1" },
      profile: null,
      client: authClient,
      signIn: vi.fn(),
      register: vi.fn(),
      resetPassword: vi.fn(),
      signOut: vi.fn(),
      refreshProfile: vi.fn()
    } as unknown as ReturnType<typeof useAuth>);
    getSubjectMock.mockResolvedValue(subjectFixture());
    getSubjectUserStateMock.mockResolvedValue({
      follow: null,
      watchedEpisodeIds: new Set(),
      latestWatchedEpisodeId: null
    });
    getVideoResourceEpisodesMock.mockResolvedValue([
      { title: "第01集", sort: 1, url: "https://www.agedm.io/play/42/1/1", lineName: "西瓜" }
    ]);
    resolveVideoEpisodeSourceMock.mockResolvedValue({
      kind: "iframe",
      pageUrl: "https://www.agedm.io/play/42/1/1",
      iframeUrl: "https://jx.example.test/?url=age_payload"
    });
    markEpisodeWatchedMock.mockResolvedValue();

    render(
      <MemoryRouter
        initialEntries={[
          "/watch/42/1?sourceId=age&detailUrl=https%3A%2F%2Fwww.agedm.io%2Fdetail%2F42&sourceLabel=AGE%20%E5%8A%A8%E6%BC%AB"
        ]}
      >
        <Routes>
          <Route path="/subject/:id" element={<p>Subject route</p>} />
          <Route path="/watch/:subjectId/:episodeId" element={<WatchPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByRole("button", { name: "返回详情" })).toBeInTheDocument();
    const iframe = await screen.findByTitle("测试番剧 1. 第一集");
    expect(iframe).toHaveAttribute("referrerpolicy", "no-referrer");
    expect(screen.queryByText(/请勿错误调用/)).not.toBeInTheDocument();
  });

  it("keeps an explicit current-source download option when AGE downloads are enabled", async () => {
    useAuthMock.mockReturnValue({ status: "authenticated", user: { id: "user-1" }, client: authClient } as ReturnType<typeof useAuth>);
    getSubjectMock.mockResolvedValue(subjectFixture());
    getSubjectUserStateMock.mockResolvedValue({ follow: null, watchedEpisodeIds: new Set(), latestWatchedEpisodeId: null });
    getVideoResourceEpisodesMock.mockResolvedValue([
      { title: "第01集", sort: 1, url: "https://www.agedm.io/play/42/1/1", lineName: "线路 A" },
      { title: "第02集", sort: 2, url: "https://www.agedm.io/play/42/1/2", lineName: "线路 A" },
      { title: "第01集", sort: 1, url: "https://www.agedm.io/play/42/2/1", lineName: "线路 B" }
    ]);
    resolveVideoEpisodeSourceMock.mockResolvedValue({ kind: "iframe", pageUrl: "https://www.agedm.io/play/42/1/1", iframeUrl: "https://player.test" });
    markEpisodeWatchedMock.mockResolvedValue();
    render(<MemoryRouter initialEntries={["/watch/42/1?sourceId=age&detailUrl=https%3A%2F%2Fwww.agedm.io%2Fdetail%2F42"]}>
      <Routes>
        <Route path="/watch/:subjectId/:episodeId" element={<WatchPage />} />
        <Route path="/downloads" element={<p>Download manager</p>} />
      </Routes>
    </MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "更多操作" }));
    fireEvent.click(screen.getByRole("button", { name: "使用当前源整季下载" }));
    await waitFor(() => expect(createDownloadJobMock).toHaveBeenCalledWith(authClient, expect.objectContaining({
      sourceId: "age",
      episodeUrls: ["https://www.agedm.io/play/42/1/1", "https://www.agedm.io/play/42/1/2"]
    })));
    expect(await screen.findByText("Download manager")).toBeInTheDocument();
  });

  it("downloads from the matching DMBUS resource by default while watching AGE", async () => {
    vi.stubEnv("VITE_AGE_DOWNLOAD_ENABLED", "false");
    useAuthMock.mockReturnValue({ status: "authenticated", user: { id: "user-1" }, client: authClient } as ReturnType<typeof useAuth>);
    getSubjectMock.mockResolvedValue(subjectFixture());
    getSubjectUserStateMock.mockResolvedValue({ follow: null, watchedEpisodeIds: new Set(), latestWatchedEpisodeId: null });
    getVideoResourceEpisodesMock.mockImplementation(async (source) => source === "age" ? [
      { title: "第01集", sort: 1, url: "https://www.agedm.io/play/42/1/1", lineName: "线路 A" }
    ] : [
      { title: "1", sort: 1, url: "https://dmbus.cc/p/42-1-1.html", lineName: "线路 A", sourceOrder: 1 },
      { title: "2", sort: 2, url: "https://dmbus.cc/p/42-1-2.html", lineName: "线路 A", sourceOrder: 1 },
      { title: "1", sort: 1, url: "https://dmbus.cc/p/42-2-1.html", lineName: "线路 B", sourceOrder: 2 }
    ]);
    vi.mocked(searchVideoResources).mockResolvedValue([{
      sourceId: "dmbus", sourceLabel: "动漫巴士", status: "ready", results: [{
        id: "42", sourceId: "dmbus", sourceLabel: "动漫巴士", title: "测试番剧",
        detailUrl: "https://dmbus.cc/v/42.html"
      }]
    }]);
    resolveVideoEpisodeSourceMock.mockResolvedValue({ kind: "iframe", pageUrl: "https://www.agedm.io/play/42/1/1", iframeUrl: "https://player.test" });
    markEpisodeWatchedMock.mockResolvedValue();
    render(<MemoryRouter initialEntries={["/watch/42/1?sourceId=age&detailUrl=https%3A%2F%2Fwww.agedm.io%2Fdetail%2F42"]}>
      <Routes><Route path="/watch/:subjectId/:episodeId" element={<WatchPage />} /></Routes>
    </MemoryRouter>);
    expect(await screen.findByTitle("测试番剧 1. 第一集")).toBeInTheDocument();
    expect(screen.queryByText(/AGE 播放器在本站服务器暂不可达/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "更多操作" }));
    expect(screen.getByRole("button", { name: "下载本集 · 动漫巴士" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "使用当前源下载本集" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "整季下载 · 动漫巴士" }));
    await waitFor(() => expect(createDownloadJobMock).toHaveBeenCalledWith(authClient, expect.objectContaining({
      sourceId: "dmbus", detailUrl: "https://dmbus.cc/v/42.html",
      episodeUrls: ["https://dmbus.cc/p/42-1-1.html", "https://dmbus.cc/p/42-1-2.html"]
    })));
    expect(searchVideoResources).toHaveBeenCalledWith("测试番剧", "Test Anime", "dmbus");
  });

  it("uses the selected DMBUS resource directly when playback is already on DMBUS", async () => {
    useAuthMock.mockReturnValue({ status: "authenticated", user: { id: "user-1" }, client: authClient } as ReturnType<typeof useAuth>);
    getSubjectMock.mockResolvedValue(subjectFixture());
    getSubjectUserStateMock.mockResolvedValue({ follow: null, watchedEpisodeIds: new Set(), latestWatchedEpisodeId: null });
    getVideoResourceEpisodesMock.mockResolvedValue([
      { title: "1", sort: 1, url: "https://dmbus.cc/p/42-1-1.html", lineName: "线路 A", sourceOrder: 1 }
    ]);
    resolveVideoEpisodeSourceMock.mockResolvedValue({ kind: "video", pageUrl: "https://dmbus.cc/p/42-1-1.html", videoUrl: "https://example.test/video.mp4" });
    markEpisodeWatchedMock.mockResolvedValue();
    render(<MemoryRouter initialEntries={["/watch/42/1?sourceId=dmbus&detailUrl=https%3A%2F%2Fdmbus.cc%2Fv%2F42.html"]}>
      <Routes><Route path="/watch/:subjectId/:episodeId" element={<WatchPage />} /><Route path="/downloads" element={<p>Download manager</p>} /></Routes>
    </MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "更多操作" }));
    fireEvent.click(screen.getByRole("button", { name: "下载本集 · 动漫巴士" }));
    await waitFor(() => expect(createDownloadJobMock).toHaveBeenCalledWith(authClient, expect.objectContaining({
      sourceId: "dmbus", detailUrl: "https://dmbus.cc/v/42.html",
      episodeUrls: ["https://dmbus.cc/p/42-1-1.html"]
    })));
    expect(searchVideoResources).not.toHaveBeenCalled();
  });

  it("asks for a DMBUS resource when search results cannot be matched safely", async () => {
    vi.stubEnv("VITE_AGE_DOWNLOAD_ENABLED", "false");
    useAuthMock.mockReturnValue({ status: "authenticated", user: { id: "user-1" }, client: authClient } as ReturnType<typeof useAuth>);
    getSubjectMock.mockResolvedValue(subjectFixture());
    getSubjectUserStateMock.mockResolvedValue({ follow: null, watchedEpisodeIds: new Set(), latestWatchedEpisodeId: null });
    getVideoResourceEpisodesMock.mockResolvedValue([
      { title: "1", sort: 1, url: "https://dmbus.cc/p/43-1-1.html", lineName: "线路 A", sourceOrder: 1 }
    ]);
    resolveVideoEpisodeSourceMock.mockResolvedValue({ kind: "iframe", pageUrl: "https://example.test/age/1", iframeUrl: "https://player.test" });
    markEpisodeWatchedMock.mockResolvedValue();
    vi.mocked(searchVideoResources).mockResolvedValue([{
      sourceId: "dmbus", sourceLabel: "动漫巴士", status: "ready", results: [
        { id: "43", sourceId: "dmbus", sourceLabel: "动漫巴士", title: "测试番剧 第一季", detailUrl: "https://dmbus.cc/v/43.html" },
        { id: "44", sourceId: "dmbus", sourceLabel: "动漫巴士", title: "测试番剧 剧场版", detailUrl: "https://dmbus.cc/v/44.html" }
      ]
    }]);
    render(<MemoryRouter initialEntries={["/watch/42/1?sourceId=age&detailUrl=https%3A%2F%2Fwww.agedm.io%2Fdetail%2F42"]}>
      <Routes><Route path="/watch/:subjectId/:episodeId" element={<WatchPage />} /><Route path="/downloads" element={<p>Download manager</p>} /></Routes>
    </MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "更多操作" }));
    fireEvent.click(screen.getByRole("button", { name: "下载本集 · 动漫巴士" }));
    expect(await screen.findByRole("dialog", { name: "选择动漫巴士下载资源" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /动漫巴士/ })).toHaveAttribute("aria-selected", "true");
    expect(createDownloadJobMock).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: /测试番剧 第一季/ }));
    await waitFor(() => expect(createDownloadJobMock).toHaveBeenCalledWith(authClient, expect.objectContaining({
      sourceId: "dmbus", detailUrl: "https://dmbus.cc/v/43.html",
      episodeUrls: ["https://dmbus.cc/p/43-1-1.html"]
    })));
  });

  it("does not queue another source when DMBUS has no matching resource", async () => {
    vi.stubEnv("VITE_AGE_DOWNLOAD_ENABLED", "false");
    useAuthMock.mockReturnValue({ status: "authenticated", user: { id: "user-1" }, client: authClient } as ReturnType<typeof useAuth>);
    getSubjectMock.mockResolvedValue(subjectFixture());
    getSubjectUserStateMock.mockResolvedValue({ follow: null, watchedEpisodeIds: new Set(), latestWatchedEpisodeId: null });
    getVideoResourceEpisodesMock.mockResolvedValue([
      { title: "第01集", sort: 1, url: "https://www.agedm.io/play/42/1/1" }
    ]);
    resolveVideoEpisodeSourceMock.mockResolvedValue({ kind: "iframe", pageUrl: "https://www.agedm.io/play/42/1/1", iframeUrl: "https://player.test" });
    markEpisodeWatchedMock.mockResolvedValue();
    vi.mocked(searchVideoResources).mockResolvedValue([{
      sourceId: "dmbus", sourceLabel: "动漫巴士", status: "empty", results: []
    }]);
    render(<MemoryRouter initialEntries={["/watch/42/1?sourceId=age&detailUrl=https%3A%2F%2Fwww.agedm.io%2Fdetail%2F42"]}>
      <Routes><Route path="/watch/:subjectId/:episodeId" element={<WatchPage />} /></Routes>
    </MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "更多操作" }));
    fireEvent.click(screen.getByRole("button", { name: "下载本集 · 动漫巴士" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("动漫巴士暂未找到可下载资源");
    expect(createDownloadJobMock).not.toHaveBeenCalled();
  });

  it("refreshes the current playback source on demand", async () => {
    useAuthMock.mockReturnValue({
      status: "authenticated",
      user: { id: "user-1" },
      profile: null,
      client: authClient,
      signIn: vi.fn(),
      register: vi.fn(),
      resetPassword: vi.fn(),
      signOut: vi.fn(),
      refreshProfile: vi.fn()
    } as unknown as ReturnType<typeof useAuth>);
    getSubjectMock.mockResolvedValue(subjectFixture());
    getSubjectUserStateMock.mockResolvedValue({
      follow: null,
      watchedEpisodeIds: new Set(),
      latestWatchedEpisodeId: null
    });
    getVideoResourceEpisodesMock.mockResolvedValue([
      { title: "第01集", sort: 1, url: "https://www.agedm.io/play/42/1/1", lineName: "西瓜" }
    ]);
    resolveVideoEpisodeSourceMock
      .mockResolvedValueOnce({
        kind: "iframe",
        pageUrl: "https://www.agedm.io/play/42/1/1",
        iframeUrl: "https://jx.example.test/?url=age_payload"
      })
      .mockResolvedValueOnce({
        kind: "iframe",
        pageUrl: "https://www.agedm.io/play/42/1/1",
        iframeUrl: "https://jx.example.test/?url=age_payload_retry"
      });
    markEpisodeWatchedMock.mockResolvedValue();

    render(
      <MemoryRouter
        initialEntries={[
          "/watch/42/1?sourceId=age&detailUrl=https%3A%2F%2Fwww.agedm.io%2Fdetail%2F42&sourceLabel=AGE%20%E5%8A%A8%E6%BC%AB"
        ]}
      >
        <Routes>
          <Route path="/watch/:subjectId/:episodeId" element={<WatchPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByTitle("测试番剧 1. 第一集")).toHaveAttribute(
      "src",
      "https://jx.example.test/?url=age_payload"
    );

    fireEvent.click(screen.getByRole("button", { name: "更多操作" }));
    fireEvent.click(screen.getByRole("button", { name: "刷新播放器" }));

    await waitFor(() => expect(resolveVideoEpisodeSourceMock).toHaveBeenCalledTimes(2));
    expect(resolveVideoEpisodeSourceMock).toHaveBeenLastCalledWith("age", "https://www.agedm.io/play/42/1/1");
    expect(await screen.findByTitle("测试番剧 1. 第一集")).toHaveAttribute(
      "src",
      "https://jx.example.test/?url=age_payload_retry"
    );
  });

  it("plays HLS through the proxy URL created during resolution", async () => {
    useAuthMock.mockReturnValue({ status: "authenticated", user: { id: "user-1" }, client: authClient } as ReturnType<typeof useAuth>);
    getSubjectMock.mockResolvedValue(subjectFixture());
    getSubjectUserStateMock.mockResolvedValue({ follow: null, watchedEpisodeIds: new Set(), latestWatchedEpisodeId: null });
    getVideoResourceEpisodesMock.mockResolvedValue([
      { title: "第01集", sort: 1, url: "https://yhdm.one/vod-play/42/ep1.html" }
    ]);
    resolveVideoEpisodeSourceMock.mockResolvedValue({
      kind: "video", pageUrl: "https://yhdm.one/vod-play/42/ep1.html",
      videoUrl: "https://cdn.example.test/first.m3u8",
      proxyUrl: "/api/video-sources/proxy?sourceId=yhdm&sessionId=test&resourceUrl=first"
    });
    markEpisodeWatchedMock.mockResolvedValue();
    render(<MemoryRouter initialEntries={["/watch/42/1?sourceId=yhdm&detailUrl=https%3A%2F%2Fyhdm.one%2Fvod%2F42.html"]}>
      <Routes><Route path="/watch/:subjectId/:episodeId" element={<WatchPage />} /></Routes>
    </MemoryRouter>);
    await waitFor(() => expect(hlsMock.loadSource).toHaveBeenCalledWith(
      "/api/video-sources/proxy?sourceId=yhdm&sessionId=test&resourceUrl=first"
    ));
  });

  it("replaces the current history entry when switching episodes from the watch page", async () => {
    useAuthMock.mockReturnValue({
      status: "authenticated",
      user: { id: "user-1" },
      profile: null,
      client: authClient,
      signIn: vi.fn(),
      register: vi.fn(),
      resetPassword: vi.fn(),
      signOut: vi.fn(),
      refreshProfile: vi.fn()
    } as unknown as ReturnType<typeof useAuth>);
    getSubjectMock.mockResolvedValue(subjectFixture());
    getSubjectUserStateMock.mockResolvedValue({
      follow: null,
      watchedEpisodeIds: new Set(),
      latestWatchedEpisodeId: null
    });
    getVideoResourceEpisodesMock.mockResolvedValue([
      { title: "第01集", sort: 1, url: "https://www.agedm.io/play/42/1/1", lineName: "西瓜" },
      { title: "第02集", sort: 2, url: "https://www.agedm.io/play/42/1/2", lineName: "西瓜" }
    ]);
    resolveVideoEpisodeSourceMock.mockResolvedValue({
      kind: "iframe",
      pageUrl: "https://www.agedm.io/play/42/1/1",
      iframeUrl: "https://jx.example.test/?url=age_payload"
    });
    markEpisodeWatchedMock.mockResolvedValue();

    render(
      <MemoryRouter
        initialEntries={[
          "/subject/42",
          "/watch/42/1?sourceId=age&detailUrl=https%3A%2F%2Fwww.agedm.io%2Fdetail%2F42&sourceLabel=AGE%20%E5%8A%A8%E6%BC%AB"
        ]}
        initialIndex={1}
      >
        <Routes>
          <Route path="/subject/:id" element={<p>Subject route</p>} />
          <Route
            path="/watch/:subjectId/:episodeId"
            element={
              <>
                <BrowserBackButton />
                <WatchPage />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    );

    const episodeGrid = await screen.findByLabelText("全部集数");
    const episodeRail = screen.getByLabelText("快速选集");
    expect(screen.getByText("共 2 集")).toBeInTheDocument();
    expect(episodeRail.querySelectorAll("button")).toHaveLength(2);
    expect(episodeGrid).toHaveTextContent("第二集");
    expect(episodeGrid.querySelectorAll("button")).toHaveLength(2);
    expect(episodeGrid.closest(".watch-detail")?.previousElementSibling).toHaveClass("watch-viewer");
    expect(screen.queryByRole("button", { name: /共 2 集/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "切换视频源" })).toBeVisible();

    const secondEpisode = within(episodeGrid).getByRole("button", { name: /2\s*第二集/ });
    fireEvent.click(secondEpisode);

    expect(await screen.findByTitle("测试番剧 2. 第二集")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Browser back" }));

    expect(await screen.findByText("Subject route")).toBeInTheDocument();
  });
});
