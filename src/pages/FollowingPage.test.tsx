import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuth } from "../contexts/AuthContext";
import { getFollowedSubjects, type FollowedSubject, type FollowStatus } from "../lib/following/followingService";
import { FollowingPage } from "./FollowingPage";

vi.mock("../contexts/AuthContext", () => ({
  useAuth: vi.fn()
}));

vi.mock("../lib/following/followingUpdates", async (original) => ({
  ...await original<typeof import("../lib/following/followingUpdates")>(),
  loadFollowingUpdates: vi.fn().mockResolvedValue({ items: [], failed: 0 })
}));

vi.mock("../lib/following/followingService", () => ({
  getFollowedSubjects: vi.fn()
}));

const useAuthMock = vi.mocked(useAuth);
const getFollowedSubjectsMock = vi.mocked(getFollowedSubjects);

type AuthValue = ReturnType<typeof useAuth>;

function createAuthMock(status: AuthValue["status"] = "anonymous"): AuthValue {
  return {
    status,
    user: status === "authenticated" ? ({ id: "user-1" } as NonNullable<AuthValue["user"]>) : null,
    profile: null,
    client: { name: "mock-client" } as unknown as AuthValue["client"],
    signIn: vi.fn().mockResolvedValue(undefined),
    register: vi.fn().mockResolvedValue(undefined),
    resetPassword: vi.fn().mockResolvedValue(undefined),
    signOut: vi.fn().mockResolvedValue(undefined),
    refreshProfile: vi.fn().mockResolvedValue(undefined)
  };
}

function followedSubject(subjectId: number, status: FollowStatus, title: string): FollowedSubject {
  return {
    id: subjectId + 100,
    user_id: "user-1",
    subject_id: subjectId,
    status,
    title,
    original_title: null,
    cover: `${subjectId}.jpg`,
    score: 8.4,
    rank: null,
    heat: 1000 + subjectId,
    total_episodes: 12,
    updated_at: "2026-06-30T00:00:00.000Z",
    created_at: "2026-06-30T00:00:00.000Z"
  };
}

function renderFollowingPage(auth = createAuthMock()) {
  useAuthMock.mockReturnValue(auth);

  render(
    <MemoryRouter>
      <FollowingPage />
    </MemoryRouter>
  );

  return auth;
}

describe("FollowingPage", () => {
  beforeEach(() => {
    useAuthMock.mockReset();
    getFollowedSubjectsMock.mockReset();
  });

  it("shows a login prompt for anonymous users", () => {
    renderFollowingPage();

    expect(screen.getByText("登录后可以同步追番和已看集数")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "去登录" })).toHaveAttribute("href", "/user");
  });

  it("loads watching by default and completed after clicking the completed tab", async () => {
    getFollowedSubjectsMock.mockImplementation((_client, _userId, status) =>
      Promise.resolve(
        status === "watching"
          ? [followedSubject(1, "watching", "Watching Subject")]
          : [followedSubject(2, "completed", "Completed Subject")]
      )
    );

    const auth = renderFollowingPage(createAuthMock("authenticated"));

    expect(await screen.findByText("Watching Subject")).toBeInTheDocument();
    expect(getFollowedSubjectsMock).toHaveBeenCalledWith(auth.client, "user-1", "watching");

    fireEvent.click(screen.getByRole("tab", { name: "已看完" }));

    expect(await screen.findByText("Completed Subject")).toBeInTheDocument();
    await waitFor(() => {
      expect(getFollowedSubjectsMock).toHaveBeenLastCalledWith(auth.client, "user-1", "completed");
    });
  });

  it("loads the wish list when clicking the wish tab", async () => {
    getFollowedSubjectsMock.mockImplementation((_client, _userId, status) =>
      Promise.resolve(status === "wish" ? [followedSubject(3, "wish", "Wish Subject")] : [])
    );

    const auth = renderFollowingPage(createAuthMock("authenticated"));

    fireEvent.click(await screen.findByRole("tab", { name: "想看" }));

    expect(await screen.findByText("Wish Subject")).toBeInTheDocument();
    await waitFor(() => {
      expect(getFollowedSubjectsMock).toHaveBeenLastCalledWith(auth.client, "user-1", "wish");
    });
  });

  it("shows an empty state for the wish tab", async () => {
    getFollowedSubjectsMock.mockResolvedValue([]);

    renderFollowingPage(createAuthMock("authenticated"));

    fireEvent.click(await screen.findByRole("tab", { name: "想看" }));

    expect(await screen.findByText("暂无想看")).toBeInTheDocument();
    expect(screen.getByText("想看的番剧会显示在这里")).toBeInTheDocument();
  });

  it("reloads the active list when a subject page requests a following refresh", async () => {
    getFollowedSubjectsMock
      .mockResolvedValueOnce([followedSubject(1, "watching", "Before Refresh")])
      .mockResolvedValueOnce([followedSubject(2, "watching", "After Refresh")]);

    const auth = renderFollowingPage(createAuthMock("authenticated"));

    expect(await screen.findByText("Before Refresh")).toBeInTheDocument();

    await act(async () => {
      window.dispatchEvent(new Event("dorigumi:following-refresh"));
    });

    expect(await screen.findByText("After Refresh")).toBeInTheDocument();
    expect(getFollowedSubjectsMock).toHaveBeenLastCalledWith(auth.client, "user-1", "watching");
  });
});
