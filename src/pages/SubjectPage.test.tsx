import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSubject, getVideoResourceEpisodes, searchVideoResources } from "../api/client";
import { useAuth } from "../contexts/AuthContext";
import {
  cancelFollowedSubject,
  getSubjectUserState,
  markEpisodeWatched,
  markEpisodesWatched,
  saveFollowedSubject,
  unmarkEpisodeWatched,
  unmarkEpisodesWatched
} from "../lib/following/followingService";
import { SubjectPage } from "./SubjectPage";
import { getLastSubjectPlayback } from "../lib/playback/progressService";

vi.mock("../lib/playback/progressService", () => ({ getLastSubjectPlayback: vi.fn().mockResolvedValue(null) }));

vi.mock("../api/client", () => ({
  getSubject: vi.fn(),
  getVideoResourceEpisodes: vi.fn().mockResolvedValue([]),
  searchVideoResources: vi.fn()
}));

vi.mock("../contexts/AuthContext", () => ({
  useAuth: vi.fn()
}));

vi.mock("../lib/following/followingService", () => ({
  cancelFollowedSubject: vi.fn(),
  getSubjectUserState: vi.fn(),
  markEpisodeWatched: vi.fn(),
  markEpisodesWatched: vi.fn(),
  saveFollowedSubject: vi.fn(),
  unmarkEpisodeWatched: vi.fn(),
  unmarkEpisodesWatched: vi.fn()
}));

const getSubjectMock = vi.mocked(getSubject);
const searchVideoResourcesMock = vi.mocked(searchVideoResources);
const useAuthMock = vi.mocked(useAuth);
const getSubjectUserStateMock = vi.mocked(getSubjectUserState);
const saveFollowedSubjectMock = vi.mocked(saveFollowedSubject);
const cancelFollowedSubjectMock = vi.mocked(cancelFollowedSubject);
const markEpisodeWatchedMock = vi.mocked(markEpisodeWatched);
const markEpisodesWatchedMock = vi.mocked(markEpisodesWatched);
const unmarkEpisodeWatchedMock = vi.mocked(unmarkEpisodeWatched);
const unmarkEpisodesWatchedMock = vi.mocked(unmarkEpisodesWatched);
const authClient = {};

function subjectFixture() {
  return {
    id: 42,
    title: "测试番剧",
    originalTitle: "Test Anime",
    cover: "",
    score: 8.2,
    rank: 12,
    heat: 300,
    summary: "简介",
    tags: [],
    totalEpisodes: 12,
    episodes: [
      { id: 1, sort: 1, name: "Episode 1", nameCn: "第一集" },
      { id: 2, sort: 2, name: "Episode 2", nameCn: "第二集" }
    ],
    characters: [],
    staff: []
  };
}

describe("SubjectPage", () => {
  it("confirms tag search, preserves cancellation, and navigates to exact tag results", async () => {
    const tag = "科幻 & 冒险";
    getSubjectMock.mockResolvedValue({ ...subjectFixture(), tags: [tag] });
    function SearchDestination() {
      const location = useLocation();
      const params = new URLSearchParams(location.search);
      return <p>{`${params.get("tag")}|${params.get("sort")}|${params.get("order")}`}</p>;
    }
    render(<MemoryRouter initialEntries={["/subject/42"]}><Routes>
      <Route path="/subject/:id" element={<SubjectPage />} />
      <Route path="/search" element={<SearchDestination />} />
    </Routes></MemoryRouter>);
    const tagButton = await screen.findByRole("button", { name: `搜索标签 ${tag}` });
    tagButton.focus();
    fireEvent.click(tagButton);
    expect(screen.getByRole("dialog", { name: "选择标签搜索" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(screen.queryByRole("dialog", { name: "选择标签搜索" })).not.toBeInTheDocument();
    expect(tagButton).toHaveFocus();
    fireEvent.click(tagButton);
    fireEvent.click(screen.getByRole("button", { name: "搜索标签" }));
    expect(await screen.findByText(`${tag}|heat|desc`)).toBeInTheDocument();
  });

  it("selects multiple detail tags before navigating and resets cancelled selections", async () => {
    getSubjectMock.mockResolvedValue({ ...subjectFixture(), tags: ["科幻", "悬疑", "漫画改 & 原创"] });
    function SearchDestination() {
      const params = new URLSearchParams(useLocation().search);
      return <p>{`${params.getAll("tag").join("|")}|${params.get("sort")}|${params.get("order")}`}</p>;
    }
    render(<MemoryRouter initialEntries={["/subject/42"]}><Routes>
      <Route path="/subject/:id" element={<SubjectPage />} />
      <Route path="/search" element={<SearchDestination />} />
    </Routes></MemoryRouter>);
    const multi = await screen.findByRole("button", { name: "多选标签" });
    multi.focus();
    fireEvent.click(multi);
    let dialog = within(screen.getByRole("dialog", { name: "选择标签搜索" }));
    expect(dialog.getByRole("button", { name: "搜索标签" })).toBeDisabled();
    fireEvent.click(dialog.getByRole("button", { name: "科幻" }));
    fireEvent.click(dialog.getByRole("button", { name: "悬疑" }));
    expect(dialog.getByText("已选 2 个标签")).toBeInTheDocument();
    expect(screen.getByText("测试番剧")).toBeInTheDocument();
    fireEvent.click(dialog.getByRole("button", { name: "科幻" }));
    expect(dialog.getByRole("button", { name: "科幻" })).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(dialog.getByRole("button", { name: "取消" }));
    expect(multi).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "搜索标签 科幻" }));
    dialog = within(screen.getByRole("dialog", { name: "选择标签搜索" }));
    expect(dialog.getByRole("button", { name: "科幻" })).toHaveAttribute("aria-pressed", "true");
    expect(dialog.getByRole("button", { name: "悬疑" })).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(dialog.getByRole("button", { name: "悬疑" }));
    fireEvent.click(dialog.getByRole("button", { name: "漫画改 & 原创" }));
    fireEvent.click(dialog.getByRole("button", { name: "搜索标签" }));
    expect(await screen.findByText("科幻|悬疑|漫画改 & 原创|heat|desc")).toBeInTheDocument();
  });
  it("keeps details visible during an episode outage and retries successfully", async () => {
    getSubjectMock.mockResolvedValueOnce({ ...subjectFixture(), episodes: [], episodesUnavailable: true })
      .mockResolvedValueOnce(subjectFixture());
    render(<MemoryRouter initialEntries={["/subject/42"]}><Routes><Route path="/subject/:id" element={<SubjectPage />} /></Routes></MemoryRouter>);
    expect(await screen.findByText("测试番剧")).toBeInTheDocument();
    expect(screen.getByText("集数暂时无法加载，番剧资料仍可浏览。")).toBeInTheDocument();
    expect(screen.queryByText("加载失败，请重试")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "重新加载集数" }));
    expect(await screen.findByRole("button", { name: "1. 第一集" })).toBeInTheDocument();
    expect(getSubjectMock).toHaveBeenCalledTimes(2);
  });
  it("remembers the last source and labels the resource previously used", async () => {
    getSubjectMock.mockResolvedValue(subjectFixture());
    vi.mocked(getLastSubjectPlayback).mockResolvedValueOnce({ user_id: "user-1", subject_id: 42, episode_id: 2, episode_sort: 2,
      title: "测试番剧", cover: "", source_id: "sotvla", detail_url: "https://example.test/remembered", source_label: "SOTVLA",
      resource_title: "上次资源", source_episode_url: null, position_seconds: 124, duration_seconds: 1400, updated_at: "2026-09-10T00:00:00Z" });
    searchVideoResourcesMock.mockImplementation(async (_title, _original, sourceId = "age") => [{ sourceId, sourceLabel: sourceId, status: "ready",
      results: [{ id: "remembered", sourceId, sourceLabel: sourceId, title: "上次资源", detailUrl: "https://example.test/remembered" }] }]);
    const view = await act(async () => render(<MemoryRouter initialEntries={["/subject/42"]}><Routes><Route path="/subject/:id" element={<SubjectPage />} /></Routes></MemoryRouter>));
    await waitFor(() => expect(getLastSubjectPlayback).toHaveBeenCalled());
    await waitFor(() => expect(view.container.querySelector("button.play-action")).not.toBeNull());
    fireEvent.click(view.container.querySelector("button.play-action")!);
    expect(await screen.findByRole("tab", { name: /SOTVLA/ })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByText("上次使用")).toBeInTheDocument();
    expect(screen.getByText("将从第 2 集开始播放")).toBeInTheDocument();
  });
  beforeEach(() => {
    getSubjectMock.mockReset();
    vi.mocked(getVideoResourceEpisodes).mockReset().mockResolvedValue([]);
    searchVideoResourcesMock.mockReset();
    getSubjectUserStateMock.mockReset();
    saveFollowedSubjectMock.mockReset();
    cancelFollowedSubjectMock.mockReset();
    markEpisodeWatchedMock.mockReset();
    markEpisodesWatchedMock.mockReset();
    unmarkEpisodeWatchedMock.mockReset();
    unmarkEpisodesWatchedMock.mockReset();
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
    getSubjectUserStateMock.mockResolvedValue({ follow: null, watchedEpisodeIds: new Set(), latestWatchedEpisodeId: null });
    searchVideoResourcesMock.mockImplementation(async (_title, _originalTitle, sourceId = "age") => [
      {
        sourceId,
        sourceLabel: sourceId,
        status: "ready",
        results: [
          {
            id: `${sourceId}-resource`,
            sourceId,
            sourceLabel: sourceId,
            title: "测试资源",
            detailUrl: `https://${sourceId}.example.test/detail/42`
          }
        ]
      }
    ]);
    saveFollowedSubjectMock.mockResolvedValue();
    cancelFollowedSubjectMock.mockResolvedValue();
    markEpisodeWatchedMock.mockResolvedValue();
    markEpisodesWatchedMock.mockResolvedValue();
    unmarkEpisodeWatchedMock.mockResolvedValue();
    unmarkEpisodesWatchedMock.mockResolvedValue();
  });

  it("shows the total episode count above episode buttons", async () => {
    getSubjectMock.mockResolvedValue(subjectFixture());

    render(
      <MemoryRouter initialEntries={["/subject/42"]}>
        <Routes>
          <Route path="/subject/:id" element={<SubjectPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("测试番剧")).toBeInTheDocument();
    expect(screen.getByText("目前共有 12 集")).toBeInTheDocument();
    expect(screen.getByText("更新集数未知")).toBeInTheDocument();
  });

  it("recognizes season-local availability when selecting a continuous Bangumi episode", async () => {
    getSubjectMock.mockResolvedValue({ ...subjectFixture(), episodes: [
      { id: 1, sort: 25, ep: 1, name: "Episode 25", nameCn: "第一集" },
      { id: 2, sort: 26, ep: 2, name: "Episode 26", nameCn: "第二集" }
    ] });
    vi.mocked(getVideoResourceEpisodes).mockResolvedValue([
      { title: "第1集", sort: 1, url: "https://example.test/season3/1" },
      { title: "第2集", sort: 2, url: "https://example.test/season3/2" }
    ]);
    searchVideoResourcesMock.mockImplementation(async (_title, _original, sourceId = "age") => [{
      sourceId, sourceLabel: sourceId, status: "ready", results: [{
        id: "season3", sourceId, sourceLabel: sourceId, title: "第三季资源", detailUrl: `https://example.test/${sourceId}/season3`
      }]
    }]);
    render(<MemoryRouter initialEntries={["/subject/42"]}>
      <Routes><Route path="/subject/:id" element={<SubjectPage />} /></Routes>
    </MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "25. 第一集" }));
    fireEvent.click(screen.getByRole("button", { name: "开始观看" }));
    const resource = await screen.findByRole("button", { name: /第三季资源/ });
    expect(await within(resource).findByText("更新至第 2 集")).toBeInTheDocument();
    expect(screen.queryByText(/该源暂无第 25 集/)).not.toBeInTheDocument();
  });

  it.each(["airing", "completed"] as const)("shows aired progress in the hero for a %s subject", async (status) => {
    getSubjectMock.mockResolvedValue({
      ...subjectFixture(),
      airing: { status },
      episodes: [
        { id: 8, sort: 8, name: "Aired", airdate: "2000-01-01" },
        { id: 9, sort: 9, name: "Future", airdate: "2999-01-01" },
        { id: 10, sort: 10, name: "Undated" }
      ]
    });

    render(
      <MemoryRouter initialEntries={["/subject/42"]}>
        <Routes>
          <Route path="/subject/:id" element={<SubjectPage />} />
        </Routes>
      </MemoryRouter>
    );

    const badge = await screen.findByText("更新至第 8 集");
    expect(badge.closest(".subject-hero")).toBeInTheDocument();
    expect(screen.getByText("目前共有 12 集")).toBeInTheDocument();
    expect(screen.queryByText("更新至第 12 集")).not.toBeInTheDocument();
  });

  it("shows an upcoming label when the subject has not started", async () => {
    getSubjectMock.mockResolvedValue({ ...subjectFixture(), airing: { status: "upcoming" } });
    render(
      <MemoryRouter initialEntries={["/subject/42"]}>
        <Routes>
          <Route path="/subject/:id" element={<SubjectPage />} />
        </Routes>
      </MemoryRouter>
    );
    expect(await screen.findByText("尚未开播")).toBeInTheDocument();
    expect(screen.queryByText("更新集数未知")).not.toBeInTheDocument();
  });

  it("returns to the previous page from the subject page button", async () => {
    getSubjectMock.mockResolvedValue({ ...subjectFixture(), episodes: [], totalEpisodes: 0 });

    render(
      <MemoryRouter
        initialEntries={[
          "/schedule?weekday=2",
          {
            pathname: "/subject/42",
            state: {
              backgroundLocation: {
                pathname: "/schedule",
                search: "?weekday=2",
                hash: "",
                state: null,
                key: "schedule"
              }
            }
          }
        ]}
        initialIndex={1}
      >
        <Routes>
          <Route path="/schedule" element={<p>时间表状态仍在</p>} />
          <Route path="/subject/:id" element={<SubjectPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("测试番剧")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "返回" }));

    expect(screen.getByText("时间表状态仍在")).toBeInTheDocument();
  });

  it("requests a following refresh before returning to the following page", async () => {
    getSubjectMock.mockResolvedValue({ ...subjectFixture(), episodes: [], totalEpisodes: 0 });
    const refreshListener = vi.fn();
    window.addEventListener("dorigumi:following-refresh", refreshListener);

    try {
      render(
        <MemoryRouter
          initialEntries={[
            "/following",
            {
              pathname: "/subject/42",
              state: {
                backgroundLocation: {
                  pathname: "/following",
                  search: "",
                  hash: "",
                  state: null,
                  key: "following"
                }
              }
            }
          ]}
          initialIndex={1}
        >
          <Routes>
            <Route path="/following" element={<p>追番状态仍在</p>} />
            <Route path="/subject/:id" element={<SubjectPage />} />
          </Routes>
        </MemoryRouter>
      );

      expect(await screen.findByText("测试番剧")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "返回" }));

      expect(refreshListener).toHaveBeenCalledTimes(1);
      expect(screen.getByText("追番状态仍在")).toBeInTheDocument();
    } finally {
      window.removeEventListener("dorigumi:following-refresh", refreshListener);
    }
  });

  it("opens watched episode actions before navigating to playback", async () => {
    getSubjectMock.mockResolvedValue(subjectFixture());
    getSubjectUserStateMock.mockResolvedValue({ follow: null, watchedEpisodeIds: new Set([1]), latestWatchedEpisodeId: 1 });

    render(
      <MemoryRouter initialEntries={["/subject/42"]}>
        <Routes>
          <Route path="/subject/:id" element={<SubjectPage />} />
          <Route path="/watch/:subjectId/:episodeId" element={<p>Playback route</p>} />
        </Routes>
      </MemoryRouter>
    );

    const episodeButton = await screen.findByRole("button", { name: /1\./ });
    await waitFor(() => expect(episodeButton).toHaveClass("watched"));

    fireEvent.click(episodeButton);

    expect(screen.queryByText("Playback route")).not.toBeInTheDocument();
    expect(screen.getByText("第 1 集")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "取消看过" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "开始观看" }));

    await waitFor(() => expect(searchVideoResourcesMock).toHaveBeenCalledWith("测试番剧", "Test Anime", "age"));
    expect(searchVideoResourcesMock).toHaveBeenCalledWith("测试番剧", "Test Anime", "dmbus");
    expect(searchVideoResourcesMock).toHaveBeenCalledWith("测试番剧", "Test Anime", "yhdm");
    expect(searchVideoResourcesMock).toHaveBeenCalledWith("测试番剧", "Test Anime", "sotvla");
    fireEvent.click(await screen.findByRole("button", { name: /测试资源/ }));

    expect(screen.getByText("Playback route")).toBeInTheDocument();
  });

  it("labels SOTVLA as recommended for TV dramas in the source picker", async () => {
    getSubjectMock.mockResolvedValue(subjectFixture());
    searchVideoResourcesMock.mockImplementation(async (_title, _originalTitle, sourceId = "age") =>
      sourceId === "sotvla"
        ? [
            {
              sourceId: "sotvla",
              sourceLabel: "SOTVLA",
              status: "ready",
              results: [
                {
                  id: "sotvla-resource",
                  sourceId: "sotvla",
                  sourceLabel: "SOTVLA",
                  title: "SOTVLA Result",
                  detailUrl: "https://www.sotvla.cc/detail.php?api_id=1&vod_id=66253"
                }
              ]
            }
          ]
        : [{ sourceId, sourceLabel: sourceId, status: "empty", results: [] }]
    );

    const { container } = await act(async () => render(
      <MemoryRouter initialEntries={["/subject/42"]}>
        <Routes>
          <Route path="/subject/:id" element={<SubjectPage />} />
        </Routes>
      </MemoryRouter>
    ));

    await waitFor(() => expect(container.querySelector("button.play-action")).not.toBeNull());

    fireEvent.click(container.querySelector("button.play-action") as HTMLButtonElement);

    fireEvent.click(screen.getByRole("tab", { name: /SOTVLA/ }));
    expect(await screen.findByText("SOTVLA Result")).toBeInTheDocument();
    expect(screen.getAllByText("\u7535\u89c6\u5267\u63a8\u8350").length).toBeGreaterThan(0);
    expect(screen.getAllByText("\u7535\u89c6\u5267\u63a8\u8350\u8be5\u7f51\u7ad9").length).toBeGreaterThan(0);
  });

  it("opens follow status actions from the follow button", async () => {
    getSubjectMock.mockResolvedValue(subjectFixture());

    render(
      <MemoryRouter initialEntries={["/subject/42"]}>
        <Routes>
          <Route path="/subject/:id" element={<SubjectPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => expect(getSubjectUserStateMock).toHaveBeenCalledWith(authClient, "user-1", 42));
    fireEvent.click(await screen.findByRole("button", { name: "追番" }));

    expect(screen.getByText("设置追番状态")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "想看" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "在看" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "看过" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "取消追番" })).not.toBeInTheDocument();
  });

  it("saves wish status from the follow status sheet", async () => {
    getSubjectMock.mockResolvedValue(subjectFixture());

    await act(async () => render(
      <MemoryRouter initialEntries={["/subject/42"]}>
        <Routes>
          <Route path="/subject/:id" element={<SubjectPage />} />
        </Routes>
      </MemoryRouter>
    ));

    fireEvent.click(await screen.findByRole("button", { name: "追番" }));
    fireEvent.click(screen.getByRole("button", { name: "想看" }));

    await waitFor(() =>
      expect(saveFollowedSubjectMock).toHaveBeenCalledWith(authClient, "user-1", subjectFixture(), "wish")
    );
    expect(await screen.findByRole("button", { name: "追番状态：想看" })).toBeInTheDocument();
  });

  it("updates the detail status immediately and restores it if saving fails", async () => {
    getSubjectMock.mockResolvedValue(subjectFixture());
    let rejectSave!: (reason: Error) => void;
    saveFollowedSubjectMock.mockReturnValue(new Promise<void>((_resolve, reject) => { rejectSave = reject; }));

    await act(async () => render(
      <MemoryRouter initialEntries={["/subject/42"]}>
        <Routes><Route path="/subject/:id" element={<SubjectPage />} /></Routes>
      </MemoryRouter>
    ));

    fireEvent.click(await screen.findByRole("button", { name: "追番" }));
    fireEvent.click(screen.getByRole("button", { name: "想看" }));
    expect(screen.getByRole("button", { name: "追番状态：想看" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "设置追番状态" })).not.toBeInTheDocument();

    await act(async () => rejectSave(new Error("network unavailable")));
    expect(screen.getByRole("button", { name: "追番" })).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "设置追番状态" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("已恢复原状态，请重试");
  });

  it("shows the preferred Chinese summary without also showing the original summary", async () => {
    getSubjectMock.mockResolvedValue({
      ...subjectFixture(),
      summary: "中文简介",
      summaryOriginal: "Original summary"
    });

    render(
      <MemoryRouter initialEntries={["/subject/42"]}>
        <Routes>
          <Route path="/subject/:id" element={<SubjectPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("中文简介")).toBeInTheDocument();
    expect(screen.queryByText("Original summary")).not.toBeInTheDocument();
  });

  it("falls back to original summary when no preferred summary exists", async () => {
    getSubjectMock.mockResolvedValue({
      ...subjectFixture(),
      summary: undefined,
      summaryOriginal: "Original summary"
    });

    render(
      <MemoryRouter initialEntries={["/subject/42"]}>
        <Routes>
          <Route path="/subject/:id" element={<SubjectPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("Original summary")).toBeInTheDocument();
  });

  it("shows airing information near the subject title", async () => {
    getSubjectMock.mockResolvedValue({
      ...subjectFixture(),
      airing: {
        firstAirDate: "2026-07-04",
        weekday: 6,
        weekdayLabel: "周六",
        time: "23:30",
        status: "airing"
      }
    });

    render(
      <MemoryRouter initialEntries={["/subject/42"]}>
        <Routes>
          <Route path="/subject/:id" element={<SubjectPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("首播 2026-07-04")).toBeInTheDocument();
    expect(screen.getByText("更新 每周六 23:30")).toBeInTheDocument();
    expect(screen.getByText("状态 连载中")).toBeInTheDocument();
  });

  it("shows staff below the character section", async () => {
    getSubjectMock.mockResolvedValue({
      ...subjectFixture(),
      characters: [{ id: 1, name: "角色A", relation: "主角" }],
      staff: [{ id: 10, name: "监督A", relation: "导演", career: ["director"] }]
    });

    render(
      <MemoryRouter initialEntries={["/subject/42"]}>
        <Routes>
          <Route path="/subject/:id" element={<SubjectPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("角色")).toBeInTheDocument();
    expect(screen.getByText("制作团队")).toBeInTheDocument();
    const characterHeading = screen.getByRole("heading", { name: "角色" });
    const staffHeading = screen.getByRole("heading", { name: "制作团队" });
    expect(characterHeading.compareDocumentPosition(staffHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("监督A")).toBeInTheDocument();
    expect(screen.getByText("导演")).toBeInTheDocument();
  });

  it("enters multi-select mode and keeps episode clicks from opening the single episode sheet", async () => {
    getSubjectMock.mockResolvedValue(subjectFixture());

    render(
      <MemoryRouter initialEntries={["/subject/42"]}>
        <Routes>
          <Route path="/subject/:id" element={<SubjectPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("测试番剧")).toBeInTheDocument();

    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "多选" })); });
    fireEvent.click(screen.getByRole("button", { name: /1\./ }));

    expect(screen.queryByText("第 1 集")).not.toBeInTheDocument();
    expect(screen.getByText("已选 1 集")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /1\./ })).toHaveClass("selected");
  });

  it("batch marks selected episodes watched", async () => {
    getSubjectMock.mockResolvedValue(subjectFixture());

    render(
      <MemoryRouter initialEntries={["/subject/42"]}>
        <Routes>
          <Route path="/subject/:id" element={<SubjectPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("测试番剧")).toBeInTheDocument();

    await waitFor(() => expect(getSubjectUserStateMock).toHaveBeenCalledWith(authClient, "user-1", 42));
    fireEvent.click(screen.getByRole("button", { name: "多选" }));
    const bulkBar = await screen.findByRole("region", { name: "批量设置集数状态" });
    fireEvent.click(screen.getByRole("button", { name: /2\./ }));
    fireEvent.click(within(bulkBar).getByRole("button", { name: "标记看过" }));

    await waitFor(() =>
      expect(markEpisodesWatchedMock).toHaveBeenCalledWith(authClient, "user-1", 42, [
        { id: 2, sort: 2, name: "Episode 2", nameCn: "第二集" }
      ])
    );
    await waitFor(() => expect(screen.getByRole("button", { name: /2\./ })).toHaveClass("watched"));
  });

  it("batch unmarks selected watched episodes", async () => {
    getSubjectMock.mockResolvedValue(subjectFixture());
    getSubjectUserStateMock.mockResolvedValue({ follow: null, watchedEpisodeIds: new Set([1]), latestWatchedEpisodeId: 1 });

    render(
      <MemoryRouter initialEntries={["/subject/42"]}>
        <Routes>
          <Route path="/subject/:id" element={<SubjectPage />} />
        </Routes>
      </MemoryRouter>
    );

    const firstEpisode = await screen.findByRole("button", { name: /1\./ });
    await waitFor(() => expect(firstEpisode).toHaveClass("watched"));

    fireEvent.click(screen.getByRole("button", { name: "多选" }));
    fireEvent.click(firstEpisode);
    fireEvent.click(screen.getByRole("button", { name: "取消看过" }));

    await waitFor(() => expect(unmarkEpisodesWatchedMock).toHaveBeenCalledWith(authClient, "user-1", 42, [1]));
    await waitFor(() => expect(firstEpisode).not.toHaveClass("watched"));
  });

  it("sends unauthenticated users to the user page when they try multi-select", async () => {
    getSubjectMock.mockResolvedValue(subjectFixture());
    useAuthMock.mockReturnValue({
      status: "anonymous",
      user: null,
      profile: null,
      client: authClient,
      signIn: vi.fn(),
      register: vi.fn(),
      resetPassword: vi.fn(),
      signOut: vi.fn(),
      refreshProfile: vi.fn()
    } as unknown as ReturnType<typeof useAuth>);

    render(
      <MemoryRouter initialEntries={["/subject/42"]}>
        <Routes>
          <Route path="/subject/:id" element={<SubjectPage />} />
          <Route path="/user" element={<p>用户页</p>} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("测试番剧")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "多选" }));

    expect(screen.getByText("用户页")).toBeInTheDocument();
  });
});
