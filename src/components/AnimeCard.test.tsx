import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Location, MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSubject } from "../api/client";
import { useAuth } from "../contexts/AuthContext";
import { FollowStatusProvider } from "../contexts/FollowStatusContext";
import { cancelFollowedSubject, getFollowedStatusMap, saveFollowedSubject, type FollowStatus } from "../lib/following/followingService";
import { AnimeCard } from "./AnimeCard";

vi.mock("../api/client", () => ({ getSubject: vi.fn() }));
vi.mock("../contexts/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("../lib/following/followingService", () => ({
  getFollowedStatusMap: vi.fn(),
  saveFollowedSubject: vi.fn(),
  cancelFollowedSubject: vi.fn()
}));

const anime = { id: 42, title: "测试番剧", originalTitle: "Test", cover: "", score: 8, heat: 100, tags: [] };
const useAuthMock = vi.mocked(useAuth);
const getFollowedStatusMapMock = vi.mocked(getFollowedStatusMap);
const saveFollowedSubjectMock = vi.mocked(saveFollowedSubject);
const cancelFollowedSubjectMock = vi.mocked(cancelFollowedSubject);
const getSubjectMock = vi.mocked(getSubject);

function LocationProbe() {
  const location = useLocation();
  return <p data-testid="path">{location.pathname}</p>;
}

function SubjectStateProbe() {
  const location = useLocation();
  const backgroundLocation = (location.state as { backgroundLocation?: Location } | null)?.backgroundLocation;

  return <p>{backgroundLocation ? `${backgroundLocation.pathname}${backgroundLocation.search}` : "no background"}</p>;
}

describe("AnimeCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthMock.mockReturnValue({ status: "authenticated", user: { id: "user-1" }, client: {} } as ReturnType<typeof useAuth>);
  });

  it("carries the current page location when opening a subject", () => {
    render(
      <MemoryRouter initialEntries={["/schedule?weekday=2"]}>
        <Routes>
          <Route
            path="/schedule"
            element={
              <AnimeCard
                anime={{
                  id: 42,
                  title: "测试番剧",
                  originalTitle: "Test",
                  cover: "",
                  score: 8,
                  heat: 100,
                  tags: []
                }}
              />
            }
          />
          <Route path="/subject/:id" element={<SubjectStateProbe />} />
        </Routes>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole("link", { name: /测试番剧/ }));

    expect(screen.getByText("/schedule?weekday=2")).toBeInTheDocument();
  });

  it("shows distinct badges for untracked, wish, watching and completed cards", async () => {
    getFollowedStatusMapMock.mockResolvedValue(new Map([[2, "wish"], [3, "watching"], [4, "completed"]]));
    render(
      <MemoryRouter>
        <FollowStatusProvider>
          {[1, 2, 3, 4].map((id) => <AnimeCard key={id} anime={{ ...anime, id, title: `番剧${id}` }} />)}
        </FollowStatusProvider>
      </MemoryRouter>
    );

    expect(await screen.findByRole("button", { name: "番剧1追番状态：未添加，点击设置" })).toHaveTextContent("添加");
    expect(screen.getByRole("button", { name: "番剧2追番状态：想看" })).toHaveTextContent("想看");
    expect(screen.getByRole("button", { name: "番剧3追番状态：在看" })).toHaveTextContent("在看");
    expect(screen.getByRole("button", { name: "番剧4追番状态：看过" })).toHaveTextContent("看过");
    expect(getFollowedStatusMapMock).toHaveBeenCalledTimes(1);
  });

  it("opens the sheet without navigating, saves a status, and removes it from the same card", async () => {
    const stored = new Map<number, FollowStatus>();
    getFollowedStatusMapMock.mockImplementation(async () => new Map(stored));
    getSubjectMock.mockResolvedValue({ ...anime, episodes: [], characters: [], totalEpisodes: 12 });
    saveFollowedSubjectMock.mockImplementation(async (_client, _userId, _subject, status) => { stored.set(42, status); });
    cancelFollowedSubjectMock.mockImplementation(async () => { stored.delete(42); });

    render(
      <MemoryRouter initialEntries={["/search"]}>
        <FollowStatusProvider>
          <Routes>
            <Route path="/search" element={<><AnimeCard anime={anime} /><LocationProbe /></>} />
            <Route path="/subject/:id" element={<p>详情页</p>} />
          </Routes>
        </FollowStatusProvider>
      </MemoryRouter>
    );

    fireEvent.click(await screen.findByRole("button", { name: "测试番剧追番状态：未添加，点击设置" }));
    expect(screen.getByRole("dialog", { name: "设置追番状态" })).toBeInTheDocument();
    expect(screen.getByTestId("path")).toHaveTextContent("/search");
    fireEvent.click(screen.getByRole("button", { name: "在看" }));
    expect(await screen.findByRole("button", { name: "测试番剧追番状态：在看" })).toBeInTheDocument();
    expect(getSubjectMock).toHaveBeenCalledWith("42");
    expect(saveFollowedSubjectMock).toHaveBeenCalledWith(expect.anything(), "user-1", expect.objectContaining({ id: 42, totalEpisodes: 12 }), "watching");

    fireEvent.click(screen.getByRole("button", { name: "测试番剧追番状态：在看" }));
    fireEvent.click(screen.getByRole("button", { name: "取消追番" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "测试番剧追番状态：未添加，点击设置" })).toBeInTheDocument());
    expect(cancelFollowedSubjectMock).toHaveBeenCalledWith(expect.anything(), "user-1", 42);
    expect(screen.getByTestId("path")).toHaveTextContent("/search");
  });

  it("takes signed-out users to the account page from the badge", () => {
    useAuthMock.mockReturnValue({ status: "anonymous", user: null, client: {} } as ReturnType<typeof useAuth>);
    render(
      <MemoryRouter initialEntries={["/search"]}>
        <FollowStatusProvider>
          <Routes>
            <Route path="/search" element={<AnimeCard anime={anime} />} />
            <Route path="/user" element={<p>账号页</p>} />
          </Routes>
        </FollowStatusProvider>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole("button", { name: "测试番剧追番状态：未添加，点击设置" }));
    expect(screen.getByText("账号页")).toBeInTheDocument();
    expect(getFollowedStatusMapMock).not.toHaveBeenCalled();
  });

  it("keeps the sheet open and the badge unchanged when saving fails", async () => {
    getFollowedStatusMapMock.mockResolvedValue(new Map());
    getSubjectMock.mockRejectedValue(new Error("details unavailable"));
    render(
      <MemoryRouter>
        <FollowStatusProvider><AnimeCard anime={anime} /></FollowStatusProvider>
      </MemoryRouter>
    );

    fireEvent.click(await screen.findByRole("button", { name: "测试番剧追番状态：未添加，点击设置" }));
    fireEvent.click(screen.getByRole("button", { name: "想看" }));
    expect(await screen.findByRole("status")).toHaveTextContent("更新追番状态失败，请稍后重试");
    expect(screen.getByRole("dialog", { name: "设置追番状态" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "测试番剧追番状态：未添加，点击设置" })).toBeInTheDocument();
    expect(saveFollowedSubjectMock).not.toHaveBeenCalled();
  });

  it("offers a retry if follow statuses cannot be loaded", async () => {
    getFollowedStatusMapMock
      .mockRejectedValueOnce(new Error("network unavailable"))
      .mockResolvedValueOnce(new Map([[42, "completed"]]));
    render(
      <MemoryRouter>
        <FollowStatusProvider><AnimeCard anime={anime} /></FollowStatusProvider>
      </MemoryRouter>
    );

    fireEvent.click(await screen.findByRole("button", { name: "测试番剧追番状态：加载失败，点击重试" }));
    expect(await screen.findByRole("button", { name: "测试番剧追番状态：看过" })).toBeInTheDocument();
    expect(getFollowedStatusMapMock).toHaveBeenCalledTimes(2);
  });
});
