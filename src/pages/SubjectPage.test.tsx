import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSubject } from "../api/client";
import { useAuth } from "../contexts/AuthContext";
import {
  cancelFollowedSubject,
  getSubjectUserState,
  markEpisodeWatched,
  saveFollowedSubject,
  unmarkEpisodeWatched
} from "../lib/following/followingService";
import { SubjectPage } from "./SubjectPage";

vi.mock("../api/client", () => ({
  getSubject: vi.fn()
}));

vi.mock("../contexts/AuthContext", () => ({
  useAuth: vi.fn()
}));

vi.mock("../lib/following/followingService", () => ({
  cancelFollowedSubject: vi.fn(),
  getSubjectUserState: vi.fn(),
  markEpisodeWatched: vi.fn(),
  saveFollowedSubject: vi.fn(),
  unmarkEpisodeWatched: vi.fn()
}));

const getSubjectMock = vi.mocked(getSubject);
const useAuthMock = vi.mocked(useAuth);
const getSubjectUserStateMock = vi.mocked(getSubjectUserState);
const saveFollowedSubjectMock = vi.mocked(saveFollowedSubject);
const cancelFollowedSubjectMock = vi.mocked(cancelFollowedSubject);
const markEpisodeWatchedMock = vi.mocked(markEpisodeWatched);
const unmarkEpisodeWatchedMock = vi.mocked(unmarkEpisodeWatched);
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
    characters: []
  };
}

describe("SubjectPage", () => {
  beforeEach(() => {
    getSubjectMock.mockReset();
    getSubjectUserStateMock.mockReset();
    saveFollowedSubjectMock.mockReset();
    cancelFollowedSubjectMock.mockReset();
    markEpisodeWatchedMock.mockReset();
    unmarkEpisodeWatchedMock.mockReset();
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
    getSubjectUserStateMock.mockResolvedValue({ follow: null, watchedEpisodeIds: new Set() });
    saveFollowedSubjectMock.mockResolvedValue();
    cancelFollowedSubjectMock.mockResolvedValue();
    markEpisodeWatchedMock.mockResolvedValue();
    unmarkEpisodeWatchedMock.mockResolvedValue();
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
    getSubjectUserStateMock.mockResolvedValue({ follow: null, watchedEpisodeIds: new Set([1]) });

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

    expect(screen.getByText("Playback route")).toBeInTheDocument();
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

    fireEvent.click(await screen.findByRole("button", { name: "追番" }));

    expect(screen.getByText("设置追番状态")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "在看" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "看完" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "取消追番" })).toBeInTheDocument();
  });
});
