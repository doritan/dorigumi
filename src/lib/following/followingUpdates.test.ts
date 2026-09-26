import { describe, expect, it } from "vitest";
import type { AnimeDetail } from "../../types/anime";
import type { PlaybackProgress } from "../playback/progressService";
import type { FollowedSubject } from "./followingService";
import { broadcastDate, makeFollowingUpdate } from "./followingUpdates";

const subject = { subject_id: 42, user_id: "a", title: "测试番剧" } as FollowedSubject;
const anime = { episodes: [
  { id: 1, sort: 1, name: "1", airdate: "2026-09-14" },
  { id: 2, sort: 2, name: "2", airdate: "2026-09-21" },
  { id: 3, sort: 3, name: "3", airdate: "2026-09-28" },
  { id: 4, sort: 4, name: "4" },
  { id: 5, sort: 5, name: "5", airdate: "2026-02-30" }
] } as AnimeDetail;
const saved = { subject_id: 42, user_id: "a", episode_id: 1, episode_sort: 1, source_id: "age",
  detail_url: "https://example.test/detail", source_label: "AGE", resource_title: "测试番剧",
  source_episode_url: "https://example.test/episode1", position_seconds: 500, duration_seconds: 1400
} as PlaybackProgress;
const build = (watched: number[] = [], playback: PlaybackProgress | null = null) =>
  makeFollowingUpdate(subject, anime, new Set(watched), playback, "2026-09-21");

describe("following updates", () => {
  it("uses Japan broadcast day across UTC midnight boundaries", () => {
    expect(broadcastDate(new Date("2026-09-20T14:59:59Z"))).toBe("2026-09-20");
    expect(broadcastDate(new Date("2026-09-20T15:00:00Z"))).toBe("2026-09-21");
  });
  it("chooses earliest unwatched scheduled episode and excludes future, unknown and invalid dates", () => {
    expect(build().target?.id).toBe(1);
    expect(build().remaining).toBe(2);
    expect(build().todayEpisodes.map((episode) => episode.id)).toEqual([2]);
    expect(build([1]).target?.id).toBe(2);
    expect(build([1, 2]).target).toBeNull();
    expect(build().href).toBe("/watch/42/1");
  });
  it("resumes partial playback even when parse-success has marked the episode watched", () => {
    const item = build([1], saved);
    expect(item.target?.id).toBe(1);
    expect(item.action).toBe("继续观看 · 第 1 集");
    expect(item.href).toContain("sourceEpisodeUrl=");
  });
  it("moves on after completion without carrying a manual mapping to another episode", () => {
    const item = build([1], { ...saved, position_seconds: 1398 });
    expect(item.target?.id).toBe(2);
    expect(item.href).toContain("/watch/42/2?sourceId=age");
    expect(item.href).not.toContain("sourceEpisodeUrl");
  });
  it("does not claim iframe playback finished", () => {
    expect(build([1], { ...saved, position_seconds: null, duration_seconds: null }).action)
      .toBe("继续上次打开 · 第 1 集");
  });
  it("does not reuse deleted sources or another user's playback", () => {
    expect(build([], { ...saved, source_id: "removed" }).href).toBe("/watch/42/1");
    expect(build([1], { ...saved, user_id: "b" }).href).toBe("/watch/42/2");
  });
});
