import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuth } from "../contexts/AuthContext";
import { getFollowedSubjects, type FollowedSubject } from "../lib/following/followingService";
import { loadFollowingUpdates, type FollowingUpdate } from "../lib/following/followingUpdates";
import { FollowingUpdates } from "./FollowingUpdates";

vi.mock("../contexts/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("../lib/following/followingService", () => ({ getFollowedSubjects: vi.fn() }));
vi.mock("../lib/following/followingUpdates", async (original) => ({
  ...await original<typeof import("../lib/following/followingUpdates")>(), loadFollowingUpdates: vi.fn()
}));
const subjects = [{ subject_id: 42, user_id: "a", title: "测试番剧", status: "watching" }] as FollowedSubject[];
const item = { subject: subjects[0], todayEpisodes: [{ id: 2, sort: 2 }], remaining: 1,
  target: { id: 1, sort: 1 }, action: "继续观看 · 第 1 集", href: "/watch/42/1?sourceId=age" } as FollowingUpdate;
const auth = (id: string | null) => ({ status: id ? "authenticated" : "anonymous", user: id ? { id } : null, client: {} }) as ReturnType<typeof useAuth>;
describe("FollowingUpdates", () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue(auth("a"));
    vi.mocked(getFollowedSubjects).mockReset().mockResolvedValue(subjects);
    vi.mocked(loadFollowingUpdates).mockReset().mockResolvedValue({ items: [item], failed: 0 });
  });
  it("shows only today's schedule, links to details and does not mix in resume actions", async () => {
    vi.mocked(loadFollowingUpdates).mockResolvedValueOnce({ items: [item, { ...item, subject: { ...subjects[0], subject_id: 43, title: "旧番" }, todayEpisodes: [] }], failed: 0 });
    render(<MemoryRouter><FollowingUpdates /></MemoryRouter>);
    expect(await screen.findByText("1 部追番有排期")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /测试番剧/ })).toHaveAttribute("href", "/subject/42");
    expect(screen.queryByText("旧番")).not.toBeInTheDocument();
    expect(screen.queryByText(/继续观看/)).not.toBeInTheDocument();
    expect(screen.getByText(/预计播出，片源更新以实际为准/)).toBeInTheDocument();
  });
  it("reuses supplied follows and allows retry after partial failure", async () => {
    vi.mocked(loadFollowingUpdates).mockResolvedValueOnce({ items: [item], failed: 1 });
    render(<MemoryRouter><FollowingUpdates subjects={subjects} /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "重新检查" }));
    await screen.findByRole("link", { name: /测试番剧/ });
    expect(getFollowedSubjects).not.toHaveBeenCalled();
    expect(loadFollowingUpdates).toHaveBeenCalledTimes(2);
  });
  it("shows an explicit empty state when no followed shows are scheduled today", async () => {
    vi.mocked(loadFollowingUpdates).mockResolvedValueOnce({ items: [], failed: 0 });
    render(<MemoryRouter><FollowingUpdates /></MemoryRouter>);
    expect(await screen.findByText("今天没有追番排期，可以继续补番。")).toBeInTheDocument();
  });
  it("hides previous account records immediately and ignores late responses", async () => {
    const view = render(<MemoryRouter><FollowingUpdates /></MemoryRouter>);
    await screen.findByText("测试番剧");
    let finish!: (result: { items: FollowingUpdate[]; failed: number }) => void;
    vi.mocked(loadFollowingUpdates).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    vi.mocked(useAuth).mockReturnValue(auth("b"));
    view.rerender(<MemoryRouter><FollowingUpdates /></MemoryRouter>);
    expect(screen.queryByText("测试番剧")).not.toBeInTheDocument();
    await act(async () => {});
    vi.mocked(useAuth).mockReturnValue(auth(null));
    view.rerender(<MemoryRouter><FollowingUpdates /></MemoryRouter>);
    await act(async () => { finish({ items: [item], failed: 0 }); });
    expect(screen.queryByText("测试番剧")).not.toBeInTheDocument();
  });
});
