import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSubject, getVideoResourceEpisodes, resolveVideoEpisodeSource } from "../api/client";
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
  getVideoResourceEpisodes: vi.fn(),
  resolveVideoEpisodeSource: vi.fn()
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
  beforeEach(() => {
    getSubjectMock.mockReset();
    getVideoResourceEpisodesMock.mockReset();
    resolveVideoEpisodeSourceMock.mockReset();
    getSubjectUserStateMock.mockReset();
    markEpisodeWatchedMock.mockReset();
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
    expect(screen.queryByText(/Enlienli 或 E-ACG/)).not.toBeInTheDocument();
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

  it("uses the same-origin proxy URL for HLS video playback", async () => {
    hlsMock.isSupported.mockReturnValue(false);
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
      { title: "Episode 1", sort: 1, url: "https://www.huazidm.com/w/3298#s=1&ep=1", lineName: "Q" }
    ]);
    resolveVideoEpisodeSourceMock.mockResolvedValue({
      kind: "video",
      pageUrl: "https://www.huazidm.com/w/3298#s=1&ep=1",
      videoUrl: "https://m3u8.example.test/hls/index.m3u8"
    });
    markEpisodeWatchedMock.mockResolvedValue();

    const { container } = render(
      <MemoryRouter
        initialEntries={[
          "/watch/42/1?sourceId=huazi&detailUrl=https%3A%2F%2Fwww.huazidm.com%2Fv%2F3298&sourceLabel=%E8%8A%B1%E5%AD%90%E5%8A%A8%E6%BC%AB"
        ]}
      >
        <Routes>
          <Route path="/watch/:subjectId/:episodeId" element={<WatchPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      const video = container.querySelector("video");
      expect(video).not.toBeNull();
      expect(video?.getAttribute("src")).toBe(
        "/api/video-sources/proxy?sourceId=huazi&episodeUrl=https%3A%2F%2Fwww.huazidm.com%2Fw%2F3298%23s%3D1%26ep%3D1"
      );
    });
  });

  it("loads proxied HLS playback through hls.js on desktop browsers", async () => {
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
      { title: "Episode 1", sort: 1, url: "https://www.huazidm.com/w/3298#s=1&ep=1", lineName: "Q" }
    ]);
    resolveVideoEpisodeSourceMock.mockResolvedValue({
      kind: "video",
      pageUrl: "https://www.huazidm.com/w/3298#s=1&ep=1",
      videoUrl: "https://m3u8.example.test/hls/index.m3u8"
    });
    markEpisodeWatchedMock.mockResolvedValue();

    render(
      <MemoryRouter
        initialEntries={[
          "/watch/42/1?sourceId=huazi&detailUrl=https%3A%2F%2Fwww.huazidm.com%2Fv%2F3298&sourceLabel=%E8%8A%B1%E5%AD%90%E5%8A%A8%E6%BC%AB"
        ]}
      >
        <Routes>
          <Route path="/watch/:subjectId/:episodeId" element={<WatchPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(hlsMock.loadSource).toHaveBeenCalledWith(
        "/api/video-sources/proxy?sourceId=huazi&episodeUrl=https%3A%2F%2Fwww.huazidm.com%2Fw%2F3298%23s%3D1%26ep%3D1"
      );
      expect(hlsMock.attachMedia).toHaveBeenCalledWith(expect.any(HTMLVideoElement));
    });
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
