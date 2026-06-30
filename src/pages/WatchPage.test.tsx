import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSubject, getVideoResourceEpisodes, resolveVideoEpisodeSource } from "../api/client";
import { useAuth } from "../contexts/AuthContext";
import { getSubjectUserState, markEpisodeWatched } from "../lib/following/followingService";
import { WatchPage } from "./WatchPage";

vi.mock("../api/client", () => ({
  getSubject: vi.fn(),
  getVideoResourceEpisodes: vi.fn(),
  resolveVideoEpisodeSource: vi.fn()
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

describe("WatchPage", () => {
  beforeEach(() => {
    getSubjectMock.mockReset();
    getVideoResourceEpisodesMock.mockReset();
    resolveVideoEpisodeSourceMock.mockReset();
    getSubjectUserStateMock.mockReset();
    markEpisodeWatchedMock.mockReset();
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
});
