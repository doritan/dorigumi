import "@testing-library/jest-dom/vitest";
import { Profiler, type ProfilerOnRenderCallback } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { useAuth } from "./AuthContext";
import { FollowStatusProvider, useOptionalFollowStatus } from "./FollowStatusContext";
import { getFollowedStatusMap, saveFollowedCard } from "../lib/following/followingService";

vi.mock("./AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("../lib/following/followingService", () => ({
  getFollowedStatusMap: vi.fn(), saveFollowedCard: vi.fn(), cancelFollowedSubject: vi.fn()
}));
const anime = { id: 42, title: "测试", originalTitle: "Fixture", cover: "", tags: [] };

function Consumer({ commits }: { commits: ProfilerOnRenderCallback }) {
  const value = useOptionalFollowStatus()!;
  return <Profiler id="consumer" onRender={commits}><button disabled={!value.statuses} onClick={() => value.open(anime)}>{value.statuses?.get(42) ?? "未添加"}</button></Profiler>;
}

beforeEach(() => {
  vi.mocked(useAuth).mockReturnValue({ status: "authenticated", user: { id: "a" }, client: {} } as ReturnType<typeof useAuth>);
  vi.mocked(getFollowedStatusMap).mockReset().mockResolvedValue(new Map());
  vi.mocked(saveFollowedCard).mockReset().mockResolvedValue();
});

it("does not render Context consumers for sheet-only changes, but propagates actual follow changes", async () => {
  const commits = vi.fn();
  render(<MemoryRouter><FollowStatusProvider><Consumer commits={commits} /></FollowStatusProvider></MemoryRouter>);
  expect(commits).toHaveBeenCalled();
  await waitFor(() => expect(screen.getByRole("button", { name: "未添加" })).not.toBeDisabled());
  await act(async () => {});
  commits.mockClear();
  fireEvent.click(screen.getByRole("button", { name: "未添加" }));
  expect(screen.getByRole("dialog", { name: "设置追番状态" })).toBeInTheDocument();
  expect(commits).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "关闭" }));
  expect(commits).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "未添加" }));
  fireEvent.click(screen.getByRole("button", { name: "在看" }));
  await screen.findByRole("button", { name: "watching" });
  expect(commits).toHaveBeenCalled();
});
