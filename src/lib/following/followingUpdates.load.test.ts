import { beforeEach, expect, it, vi } from "vitest";
import { getSubject } from "../../api/client";
import type { AnimeDetail } from "../../types/anime";
import type { AppSupabaseClient } from "../supabase/client";
import { getLastSubjectPlayback } from "../playback/progressService";
import { getWatchedEpisodeIds, type FollowedSubject } from "./followingService";
import { loadFollowingUpdates } from "./followingUpdates";

vi.mock("../../api/client", () => ({ getSubject: vi.fn() }));
vi.mock("./followingService", () => ({ getWatchedEpisodeIds: vi.fn() }));
vi.mock("../playback/progressService", () => ({ getLastSubjectPlayback: vi.fn() }));
const client = {} as AppSupabaseClient;
const anime = { episodes: [{ id: 101, sort: 1, name: "One", airdate: "2026-09-21" }] } as AnimeDetail;
const subjects = Array.from({ length: 6 }, (_, index) => ({
  user_id: "a", subject_id: index + 1, status: "watching", title: String(6 - index)
})) as FollowedSubject[];

beforeEach(() => {
  vi.mocked(getSubject).mockReset().mockResolvedValue(anime);
  vi.mocked(getWatchedEpisodeIds).mockReset().mockResolvedValue(new Set());
  vi.mocked(getLastSubjectPlayback).mockReset().mockResolvedValue(null);
});

it("uses supplied follows, preserves reminder fields and ordering, and excludes other accounts/statuses", async () => {
  const result = await loadFollowingUpdates(client, "a", [...subjects,
    { ...subjects[0], user_id: "b" }, { ...subjects[0], status: "completed" }], "2026-09-21");
  expect(result.failed).toBe(0);
  expect(result.items.map(item => item.subject.subject_id)).toEqual([6, 5, 4, 3, 2, 1]);
  expect(result.items[0]).toMatchObject({ remaining: 1, target: { id: 101 },
    todayEpisodes: [{ id: 101 }], action: "开始观看 · 第 1 集", href: "/watch/6/101" });
  expect(getWatchedEpisodeIds).toHaveBeenCalledTimes(6);
  expect(getLastSubjectPlayback).toHaveBeenCalledTimes(6);
  for (const row of subjects) expect(getWatchedEpisodeIds).toHaveBeenCalledWith(client, "a", row.subject_id);
});

it.each(["episodes", "watched", "playback"])("preserves per-subject %s failures and recovery", async failure => {
  if (failure === "episodes") vi.mocked(getSubject).mockResolvedValueOnce({ ...anime, episodesUnavailable: true });
  if (failure === "watched") vi.mocked(getWatchedEpisodeIds).mockRejectedValueOnce(new Error("watched unavailable"));
  if (failure === "playback") vi.mocked(getLastSubjectPlayback).mockRejectedValueOnce(new Error("progress unavailable"));
  const result = await loadFollowingUpdates(client, "a", subjects, "2026-09-21");
  expect(result.failed).toBe(1);
  expect(result.items.map(item => item.subject.subject_id)).toEqual([6, 5, 4, 3, 2]);
  expect((await loadFollowingUpdates(client, "a", subjects, "2026-09-21")).items).toHaveLength(6);
});

it("starts at most three subjects and stops scheduling after the caller becomes inactive", async () => {
  const finish: Array<(value: AnimeDetail) => void> = [];
  vi.mocked(getSubject).mockImplementation(() => new Promise(resolve => { finish.push(resolve); }));
  let active = true;
  const request = loadFollowingUpdates(client, "a", subjects, "2026-09-21", () => active);
  expect(getSubject).toHaveBeenCalledTimes(3);
  active = false;
  finish.forEach(resolve => resolve(anime));
  await request;
  expect(getSubject).toHaveBeenCalledTimes(3);
});
