import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSubject, getVideoResourceEpisodes, resolveVideoEpisodeSource, searchVideoResources } from "../api/client";
import { createDownloadJob } from "../api/downloads";
import { getPlaybackProgress, savePlaybackProgress } from "../lib/playback/progressService";
import { useAuth } from "../contexts/AuthContext";
import { getSubjectUserState, markEpisodeWatched } from "../lib/following/followingService";
import { WatchPage } from "./WatchPage";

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
  resolveVideoEpisodeSource: vi.fn()
}));

vi.mock("../api/downloads", () => ({ createDownloadJob: vi.fn() }));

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
  afterEach(() => vi.unstubAllEnvs());

  beforeEach(() => {
    vi.mocked(getPlaybackProgress).mockReset().mockResolvedValue(null);
    vi.mocked(savePlaybackProgress).mockReset().mockResolvedValue(undefined);
    vi.mocked(searchVideoResources).mockReset().mockResolvedValue([]);
    getSubjectMock.mockReset();
    getVideoResourceEpisodesMock.mockReset();
    resolveVideoEpisodeSourceMock.mockReset();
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

  it("queues the current AGE line for a season download", async () => {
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
    fireEvent.click(await screen.findByRole("button", { name: "整季下载" }));
    await waitFor(() => expect(createDownloadJobMock).toHaveBeenCalledWith(authClient, expect.objectContaining({
      sourceId: "age",
      episodeUrls: ["https://www.agedm.io/play/42/1/1", "https://www.agedm.io/play/42/1/2"]
    })));
    expect(await screen.findByText("Download manager")).toBeInTheDocument();
  });

  it("explains when AGE download is unavailable without offering a download button", async () => {
    vi.stubEnv("VITE_AGE_DOWNLOAD_ENABLED", "false");
    useAuthMock.mockReturnValue({ status: "authenticated", user: { id: "user-1" }, client: authClient } as ReturnType<typeof useAuth>);
    getSubjectMock.mockResolvedValue(subjectFixture());
    getSubjectUserStateMock.mockResolvedValue({ follow: null, watchedEpisodeIds: new Set(), latestWatchedEpisodeId: null });
    getVideoResourceEpisodesMock.mockResolvedValue([
      { title: "第01集", sort: 1, url: "https://www.agedm.io/play/42/1/1", lineName: "线路 A" }
    ]);
    resolveVideoEpisodeSourceMock.mockResolvedValue({ kind: "iframe", pageUrl: "https://www.agedm.io/play/42/1/1", iframeUrl: "https://player.test" });
    markEpisodeWatchedMock.mockResolvedValue();
    render(<MemoryRouter initialEntries={["/watch/42/1?sourceId=age&detailUrl=https%3A%2F%2Fwww.agedm.io%2Fdetail%2F42"]}>
      <Routes><Route path="/watch/:subjectId/:episodeId" element={<WatchPage />} /></Routes>
    </MemoryRouter>);
    expect(await screen.findByRole("status")).toHaveTextContent("AGE 播放器在本站服务器暂不可达，下载暂不可用");
    expect(screen.queryByRole("button", { name: "下载本集" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "整季下载" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "下载管理" })).toBeInTheDocument();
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

    const secondEpisode = await screen.findByRole("button", { name: /2\s*第二集/ });
    fireEvent.click(secondEpisode);

    expect(await screen.findByTitle("测试番剧 2. 第二集")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Browser back" }));

    expect(await screen.findByText("Subject route")).toBeInTheDocument();
  });
});
