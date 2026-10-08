import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnimeDetail, Episode } from "../../types/anime";
import type { AppSupabaseClient } from "../supabase/client";
import {
  cancelFollowedSubject,
  getFollowedSubjects,
  getFollowedStatusMap,
  getSubjectUserState,
  getWatchedEpisodeIds,
  markEpisodeWatched,
  markEpisodesWatched,
  saveFollowedCard,
  saveFollowedSubject,
  unmarkEpisodeWatched,
  unmarkEpisodesWatched,
  type FollowedSubject
} from "./followingService";

const now = "2026-06-30T01:02:03.000Z";

const anime: AnimeDetail = {
  id: 101,
  title: "Test Anime",
  originalTitle: "Original Test Anime",
  cover: "cover.jpg",
  score: 8.4,
  rank: 12,
  heat: 3456,
  tags: [],
  totalEpisodes: 12,
  episodes: [],
  characters: []
};

const episode: Episode = {
  id: 1001,
  sort: 3,
  name: "Episode 3",
  nameCn: "Episode 3 CN"
};

const followedSubject: FollowedSubject = {
  id: 1,
  user_id: "user-1",
  subject_id: anime.id,
  status: "watching",
  title: anime.title,
  original_title: anime.originalTitle,
  cover: anime.cover,
  score: anime.score ?? null,
  rank: anime.rank ?? null,
  heat: anime.heat ?? null,
  total_episodes: anime.totalEpisodes ?? null,
  updated_at: now,
  created_at: now
};

const wishSubject: FollowedSubject = {
  ...followedSubject,
  status: "wish"
};

function createClient(from: ReturnType<typeof vi.fn>): AppSupabaseClient {
  return { from } as unknown as AppSupabaseClient;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((nextResolve) => {
    resolve = nextResolve;
  });

  return { promise, resolve };
}

describe("followingService", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(now));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("saveFollowedSubject upserts a wish subject snapshot with the user/subject conflict target", async () => {
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const from = vi.fn().mockReturnValue({ upsert });

    await saveFollowedSubject(createClient(from), "user-1", anime, "wish");

    expect(from).toHaveBeenCalledWith("followed_subjects");
    expect(upsert).toHaveBeenCalledWith(
      {
        user_id: "user-1",
        subject_id: 101,
        status: "wish",
        title: "Test Anime",
        original_title: "Original Test Anime",
        cover: "cover.jpg",
        score: 8.4,
        rank: 12,
        heat: 3456,
        total_episodes: 12,
        updated_at: now
      },
      { onConflict: "user_id,subject_id" }
    );
  });

  it("saves a new card from its existing metadata in one insert", async () => {
    const insert = vi.fn().mockResolvedValue({ error: null });
    const from = vi.fn().mockReturnValue({ insert });

    await saveFollowedCard(createClient(from), "user-1", anime, "wish", null);

    expect(insert).toHaveBeenCalledWith({
      user_id: "user-1",
      subject_id: 101,
      status: "wish",
      title: "Test Anime",
      original_title: "Original Test Anime",
      cover: "cover.jpg",
      score: 8.4,
      rank: 12,
      heat: 3456,
      updated_at: now
    });
  });

  it("changes only status and timestamp for an existing card, preserving its episode count", async () => {
    const select = vi.fn().mockResolvedValue({ data: [{ subject_id: 101 }], error: null });
    const subjectEq = vi.fn().mockReturnValue({ select });
    const userEq = vi.fn().mockReturnValue({ eq: subjectEq });
    const update = vi.fn().mockReturnValue({ eq: userEq });
    const insert = vi.fn();
    const from = vi.fn().mockReturnValue({ update, insert });

    await saveFollowedCard(createClient(from), "user-1", anime, "completed", "watching");

    expect(update).toHaveBeenCalledWith({ status: "completed", updated_at: now });
    expect(userEq).toHaveBeenCalledWith("user_id", "user-1");
    expect(subjectEq).toHaveBeenCalledWith("subject_id", 101);
    expect(select).toHaveBeenCalledWith("subject_id");
    expect(insert).not.toHaveBeenCalled();
  });

  it("cancelFollowedSubject deletes only the follow row and does not touch watched episodes", async () => {
    const subjectIdEq = vi.fn().mockResolvedValue({ error: null });
    const userIdEq = vi.fn().mockReturnValue({ eq: subjectIdEq });
    const deleteFollow = vi.fn().mockReturnValue({ eq: userIdEq });
    const from = vi.fn().mockReturnValue({ delete: deleteFollow });

    await cancelFollowedSubject(createClient(from), "user-1", 101);

    expect(from).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith("followed_subjects");
    expect(from).not.toHaveBeenCalledWith("watched_episodes");
    expect(deleteFollow).toHaveBeenCalledOnce();
    expect(userIdEq).toHaveBeenCalledWith("user_id", "user-1");
    expect(subjectIdEq).toHaveBeenCalledWith("subject_id", 101);
  });

  it("loads follow statuses in pages without fetching full subject snapshots", async () => {
    const range = vi.fn()
      .mockResolvedValueOnce({ data: Array.from({ length: 1000 }, (_, index) => ({ subject_id: index + 1, status: "wish" })), error: null })
      .mockResolvedValueOnce({ data: [{ subject_id: 1001, status: "completed" }], error: null });
    const order = vi.fn().mockReturnValue({ range });
    const eq = vi.fn().mockReturnValue({ order });
    const select = vi.fn().mockReturnValue({ eq });
    const from = vi.fn().mockReturnValue({ select });

    const statuses = await getFollowedStatusMap(createClient(from), "user-1");

    expect(select).toHaveBeenCalledWith("subject_id,status");
    expect(eq).toHaveBeenCalledWith("user_id", "user-1");
    expect(range).toHaveBeenNthCalledWith(1, 0, 999);
    expect(range).toHaveBeenNthCalledWith(2, 1000, 1999);
    expect(statuses.size).toBe(1001);
    expect(statuses.get(1001)).toBe("completed");
  });

  it("markEpisodeWatched and unmarkEpisodeWatched write watched episode rows by all keys", async () => {
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const episodeIdEq = vi.fn().mockResolvedValue({ error: null });
    const subjectIdEq = vi.fn().mockReturnValue({ eq: episodeIdEq });
    const userIdEq = vi.fn().mockReturnValue({ eq: subjectIdEq });
    const deleteWatched = vi.fn().mockReturnValue({ eq: userIdEq });
    const from = vi.fn().mockReturnValue({
      upsert,
      delete: deleteWatched
    });
    const client = createClient(from);

    await markEpisodeWatched(client, "user-1", 101, episode);
    await unmarkEpisodeWatched(client, "user-1", 101, 1001);

    expect(from).toHaveBeenCalledWith("watched_episodes");
    expect(upsert).toHaveBeenCalledWith(
      {
        user_id: "user-1",
        subject_id: 101,
        episode_id: 1001,
        episode_sort: 3,
        episode_title: "Episode 3 CN",
        watched_at: now
      },
      { onConflict: "user_id,subject_id,episode_id" }
    );
    expect(deleteWatched).toHaveBeenCalledOnce();
    expect(userIdEq).toHaveBeenCalledWith("user_id", "user-1");
    expect(subjectIdEq).toHaveBeenCalledWith("subject_id", 101);
    expect(episodeIdEq).toHaveBeenCalledWith("episode_id", 1001);
  });

  it("markEpisodesWatched upserts selected episode rows in one request", async () => {
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const from = vi.fn().mockReturnValue({ upsert });
    const client = createClient(from);

    await markEpisodesWatched(client, "user-1", 101, [
      { id: 1001, sort: 1, name: "Episode 1", nameCn: "第一集" },
      { id: 1002, sort: 2, name: "Episode 2" }
    ]);

    expect(from).toHaveBeenCalledWith("watched_episodes");
    expect(upsert).toHaveBeenCalledWith(
      [
        {
          user_id: "user-1",
          subject_id: 101,
          episode_id: 1001,
          episode_sort: 1,
          episode_title: "第一集",
          watched_at: now
        },
        {
          user_id: "user-1",
          subject_id: 101,
          episode_id: 1002,
          episode_sort: 2,
          episode_title: "Episode 2",
          watched_at: now
        }
      ],
      { onConflict: "user_id,subject_id,episode_id" }
    );
  });

  it("unmarkEpisodesWatched deletes selected episode rows with an in filter", async () => {
    const inFilter = vi.fn().mockResolvedValue({ error: null });
    const subjectIdEq = vi.fn().mockReturnValue({ in: inFilter });
    const userIdEq = vi.fn().mockReturnValue({ eq: subjectIdEq });
    const deleteWatched = vi.fn().mockReturnValue({ eq: userIdEq });
    const from = vi.fn().mockReturnValue({ delete: deleteWatched });

    await unmarkEpisodesWatched(createClient(from), "user-1", 101, [1001, 1002]);

    expect(from).toHaveBeenCalledWith("watched_episodes");
    expect(deleteWatched).toHaveBeenCalledOnce();
    expect(userIdEq).toHaveBeenCalledWith("user_id", "user-1");
    expect(subjectIdEq).toHaveBeenCalledWith("subject_id", 101);
    expect(inFilter).toHaveBeenCalledWith("episode_id", [1001, 1002]);
  });

  it("skips Supabase requests for empty batch watched changes", async () => {
    const from = vi.fn();
    const client = createClient(from);

    await markEpisodesWatched(client, "user-1", 101, []);
    await unmarkEpisodesWatched(client, "user-1", 101, []);

    expect(from).not.toHaveBeenCalled();
  });

  it("getFollowedSubjects filters by user and wish status, orders by latest update, and returns rows", async () => {
    const order = vi.fn().mockResolvedValue({ data: [wishSubject], error: null });
    const statusEq = vi.fn().mockReturnValue({ order });
    const userIdEq = vi.fn().mockReturnValue({ eq: statusEq });
    const select = vi.fn().mockReturnValue({ eq: userIdEq });
    const from = vi.fn().mockReturnValue({ select });

    const result = await getFollowedSubjects(createClient(from), "user-1", "wish");

    expect(result).toEqual([wishSubject]);
    expect(from).toHaveBeenCalledWith("followed_subjects");
    expect(select).toHaveBeenCalledWith("*");
    expect(userIdEq).toHaveBeenCalledWith("user_id", "user-1");
    expect(statusEq).toHaveBeenCalledWith("status", "wish");
    expect(order).toHaveBeenCalledWith("updated_at", { ascending: false });
  });

  it("getFollowedSubjects returns an empty list when Supabase returns no data", async () => {
    const order = vi.fn().mockResolvedValue({ data: null, error: null });
    const statusEq = vi.fn().mockReturnValue({ order });
    const userIdEq = vi.fn().mockReturnValue({ eq: statusEq });
    const select = vi.fn().mockReturnValue({ eq: userIdEq });
    const from = vi.fn().mockReturnValue({ select });

    await expect(getFollowedSubjects(createClient(from), "user-1", "completed")).resolves.toEqual([]);
  });

  it("getSubjectUserState loads one follow row and watched episode ids concurrently", async () => {
    const followResult = deferred<{ data: FollowedSubject; error: null }>();
    const watchedResult = deferred<{ data: Array<{ episode_id: number }>; error: null }>();
    const followMaybeSingle = vi.fn().mockReturnValue(followResult.promise);
    const followSubjectEq = vi.fn().mockReturnValue({ maybeSingle: followMaybeSingle });
    const followUserEq = vi.fn().mockReturnValue({ eq: followSubjectEq });
    const followSelect = vi.fn().mockReturnValue({ eq: followUserEq });
    const watchedOrder = vi.fn().mockReturnValue(watchedResult.promise);
    const watchedSubjectEq = vi.fn().mockReturnValue({ order: watchedOrder });
    const watchedUserEq = vi.fn().mockReturnValue({ eq: watchedSubjectEq });
    const watchedSelect = vi.fn().mockReturnValue({ eq: watchedUserEq });
    const from = vi.fn((table: string) => {
      if (table === "followed_subjects") return { select: followSelect };
      if (table === "watched_episodes") return { select: watchedSelect };
      throw new Error(`Unexpected table: ${table}`);
    });

    const statePromise = getSubjectUserState(createClient(from), "user-1", 101);

    expect(from).toHaveBeenCalledWith("followed_subjects");
    expect(from).toHaveBeenCalledWith("watched_episodes");

    followResult.resolve({ data: followedSubject, error: null });
    watchedResult.resolve({
      data: [{ episode_id: 1001 }, { episode_id: 1002 }],
      error: null
    });

    const state = await statePromise;

    expect(state.follow).toEqual(followedSubject);
    expect(state.watchedEpisodeIds).toEqual(new Set([1001, 1002]));
    expect(state.latestWatchedEpisodeId).toBe(1001);
    expect(followSelect).toHaveBeenCalledWith("*");
    expect(watchedSelect).toHaveBeenCalledWith("episode_id,watched_at");
    expect(followUserEq).toHaveBeenCalledWith("user_id", "user-1");
    expect(followSubjectEq).toHaveBeenCalledWith("subject_id", 101);
    expect(followMaybeSingle).toHaveBeenCalledOnce();
    expect(watchedUserEq).toHaveBeenCalledWith("user_id", "user-1");
    expect(watchedSubjectEq).toHaveBeenCalledWith("subject_id", 101);
    expect(watchedOrder).toHaveBeenCalledWith("watched_at", { ascending: false });
  });

  it("loads only watched ids for an already supplied follow and preserves account filters and read errors", async () => {
    const order = vi.fn().mockResolvedValue({ data: [{ episode_id: 1001 }, { episode_id: 1002 }], error: null });
    const eq = vi.fn().mockReturnThis();
    const builder = { eq, order };
    eq.mockReturnValue(builder);
    const select = vi.fn().mockReturnValue(builder);
    const from = vi.fn().mockReturnValue({ select });
    expect(await getWatchedEpisodeIds(createClient(from), "user-1", 101)).toEqual(new Set([1001, 1002]));
    expect(from.mock.calls).toEqual([["watched_episodes"]]);
    expect(select).toHaveBeenCalledWith("episode_id");
    expect(eq.mock.calls).toEqual([["user_id", "user-1"], ["subject_id", 101]]);
    expect(order).toHaveBeenCalledWith("watched_at", { ascending: false });
    order.mockResolvedValueOnce({ data: [], error: new Error("offline") });
    await expect(getWatchedEpisodeIds(createClient(from), "user-1", 101)).rejects.toThrow("加载观看记录失败");
  });

  it("throws user-facing Chinese errors for follow and watched persistence failures", async () => {
    const fromSave = vi.fn().mockReturnValue({
      upsert: vi.fn().mockResolvedValue({ error: new Error("save failed") })
    });
    await expect(saveFollowedSubject(createClient(fromSave), "user-1", anime, "watching")).rejects.toThrow(
      "保存追番失败"
    );

    const fromList = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            order: vi.fn().mockResolvedValue({ data: null, error: new Error("list failed") })
          })
        })
      })
    });
    await expect(getFollowedSubjects(createClient(fromList), "user-1", "watching")).rejects.toThrow(
      "加载追番列表失败"
    );

    const fromWatched = vi.fn().mockReturnValue({
      upsert: vi.fn().mockResolvedValue({ error: new Error("watched failed") })
    });
    await expect(markEpisodeWatched(createClient(fromWatched), "user-1", 101, episode)).rejects.toThrow(
      "保存观看记录失败"
    );
  });

  it("throws user-facing Chinese errors when loading follow or watched state fails", async () => {
    const watchedSuccess = {
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            order: vi.fn().mockResolvedValue({ data: [], error: null })
          })
        })
      })
    };
    const fromFollowFailure = vi.fn((table: string) => {
      if (table === "followed_subjects") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({ data: null, error: new Error("follow failed") })
              })
            })
          })
        };
      }
      return watchedSuccess;
    });

    await expect(getSubjectUserState(createClient(fromFollowFailure), "user-1", 101)).rejects.toThrow(
      "加载追番状态失败"
    );

    const followSuccess = {
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null })
          })
        })
      })
    };
    const fromWatchedFailure = vi.fn((table: string) => {
      if (table === "followed_subjects") return followSuccess;
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              order: vi.fn().mockResolvedValue({ data: null, error: new Error("watched failed") })
            })
          })
        })
      };
    });

    await expect(getSubjectUserState(createClient(fromWatchedFailure), "user-1", 101)).rejects.toThrow(
      "加载观看记录失败"
    );
  });
});
