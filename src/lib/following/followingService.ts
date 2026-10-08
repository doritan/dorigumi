import type { AnimeCard, AnimeDetail, Episode } from "../../types/anime";
import type { AppSupabaseClient } from "../supabase/client";

export type FollowStatus = "wish" | "watching" | "completed";

export type FollowedSubject = {
  id: number;
  user_id: string;
  subject_id: number;
  status: FollowStatus;
  title: string;
  original_title: string | null;
  cover: string | null;
  score: number | null;
  rank: number | null;
  heat: number | null;
  total_episodes: number | null;
  updated_at: string;
  created_at: string;
};

export type SubjectUserState = {
  follow: FollowedSubject | null;
  watchedEpisodeIds: Set<number>;
  latestWatchedEpisodeId: number | null;
};

type WatchedEpisodeRow = {
  episode_id: number;
};

function watchedEpisodePayload(userId: string, subjectId: number, episode: Episode) {
  return {
    user_id: userId,
    subject_id: subjectId,
    episode_id: episode.id,
    episode_sort: episode.sort,
    episode_title: episode.nameCn || episode.name,
    watched_at: new Date().toISOString()
  };
}

const FOLLOWING_SAVE_ERROR = "保存追番失败，请稍后重试";
const FOLLOWING_CANCEL_ERROR = "取消追番失败，请稍后重试";
const FOLLOWING_LIST_ERROR = "加载追番列表失败，请稍后重试";
const FOLLOWING_LOAD_ERROR = "加载追番状态失败，请稍后重试";
const WATCHED_SAVE_ERROR = "保存观看记录失败，请稍后重试";
const WATCHED_LOAD_ERROR = "加载观看记录失败，请稍后重试";

function followedSubjectSnapshot(userId: string, anime: AnimeCard, status: FollowStatus) {
  return {
    user_id: userId,
    subject_id: anime.id,
    status,
    title: anime.title,
    original_title: anime.originalTitle || null,
    cover: anime.cover || null,
    score: anime.score ?? null,
    rank: anime.rank ?? null,
    heat: anime.heat ?? null,
    updated_at: new Date().toISOString()
  };
}

export async function saveFollowedSubject(
  client: AppSupabaseClient,
  userId: string,
  anime: AnimeDetail,
  status: FollowStatus
): Promise<void> {
  const { error } = await client.from("followed_subjects").upsert(
    {
      ...followedSubjectSnapshot(userId, anime, status),
      total_episodes: anime.totalEpisodes ?? anime.episodes.length,
    },
    { onConflict: "user_id,subject_id" }
  );

  if (error) {
    throw new Error(FOLLOWING_SAVE_ERROR);
  }
}

export async function saveFollowedCard(
  client: AppSupabaseClient,
  userId: string,
  anime: AnimeCard,
  status: FollowStatus,
  previousStatus: FollowStatus | null
): Promise<void> {
  const snapshot = followedSubjectSnapshot(userId, anime, status);
  const updateStatus = () => client.from("followed_subjects")
    .update({ status, updated_at: snapshot.updated_at })
    .eq("user_id", userId)
    .eq("subject_id", anime.id)
    .select("subject_id");

  if (previousStatus) {
    const { data, error } = await updateStatus();
    if (error) throw new Error(FOLLOWING_SAVE_ERROR);
    if (data?.length) return;
  }

  const { error } = await client.from("followed_subjects").insert(snapshot);
  if (error?.code === "23505") {
    const updated = await updateStatus();
    if (!updated.error && updated.data?.length) return;
  }
  if (error) throw new Error(FOLLOWING_SAVE_ERROR);
}

export async function cancelFollowedSubject(
  client: AppSupabaseClient,
  userId: string,
  subjectId: number
): Promise<void> {
  const { error } = await client
    .from("followed_subjects")
    .delete()
    .eq("user_id", userId)
    .eq("subject_id", subjectId);

  if (error) {
    throw new Error(FOLLOWING_CANCEL_ERROR);
  }
}

export async function getFollowedSubjects(
  client: AppSupabaseClient,
  userId: string,
  status: FollowStatus
): Promise<FollowedSubject[]> {
  const { data, error } = await client
    .from("followed_subjects")
    .select("*")
    .eq("user_id", userId)
    .eq("status", status)
    .order("updated_at", { ascending: false });

  if (error) {
    throw new Error(FOLLOWING_LIST_ERROR);
  }

  return data ?? [];
}

export async function getFollowedStatusMap(
  client: AppSupabaseClient,
  userId: string
): Promise<Map<number, FollowStatus>> {
  const statuses = new Map<number, FollowStatus>();
  const pageSize = 1000;

  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client
      .from("followed_subjects")
      .select("subject_id,status")
      .eq("user_id", userId)
      .order("subject_id", { ascending: true })
      .range(offset, offset + pageSize - 1);

    if (error) throw new Error(FOLLOWING_LOAD_ERROR);
    const rows = (data ?? []) as Array<{ subject_id: number; status: FollowStatus }>;
    rows.forEach((row) => statuses.set(row.subject_id, row.status));
    if (rows.length < pageSize) return statuses;
  }
}

export async function getSubjectUserState(
  client: AppSupabaseClient,
  userId: string,
  subjectId: number
): Promise<SubjectUserState> {
  const followPromise = client
    .from("followed_subjects")
    .select("*")
    .eq("user_id", userId)
    .eq("subject_id", subjectId)
    .maybeSingle<FollowedSubject>();
  const watchedPromise = client
    .from("watched_episodes")
    .select("episode_id,watched_at")
    .eq("user_id", userId)
    .eq("subject_id", subjectId)
    .order("watched_at", { ascending: false });
  const [followResult, watchedResult] = await Promise.all([followPromise, watchedPromise]);

  if (followResult.error) {
    throw new Error(FOLLOWING_LOAD_ERROR);
  }

  if (watchedResult.error) {
    throw new Error(WATCHED_LOAD_ERROR);
  }

  const watchedRows = (watchedResult.data ?? []) as WatchedEpisodeRow[];

  return {
    follow: followResult.data ?? null,
    watchedEpisodeIds: new Set(watchedRows.map((row) => row.episode_id)),
    latestWatchedEpisodeId: watchedRows[0]?.episode_id ?? null
  };
}

export async function getWatchedEpisodeIds(
  client: AppSupabaseClient,
  userId: string,
  subjectId: number
): Promise<Set<number>> {
  const { data, error } = await client.from("watched_episodes")
    .select("episode_id")
    .eq("user_id", userId)
    .eq("subject_id", subjectId)
    .order("watched_at", { ascending: false });
  if (error) throw new Error(WATCHED_LOAD_ERROR);
  return new Set(((data ?? []) as WatchedEpisodeRow[]).map(row => row.episode_id));
}

export async function markEpisodeWatched(
  client: AppSupabaseClient,
  userId: string,
  subjectId: number,
  episode: Episode
): Promise<void> {
  const { error } = await client.from("watched_episodes").upsert(
    watchedEpisodePayload(userId, subjectId, episode),
    { onConflict: "user_id,subject_id,episode_id" }
  );

  if (error) {
    throw new Error(WATCHED_SAVE_ERROR);
  }
}

export async function markEpisodesWatched(
  client: AppSupabaseClient,
  userId: string,
  subjectId: number,
  episodes: Episode[]
): Promise<void> {
  if (!episodes.length) return;

  const { error } = await client
    .from("watched_episodes")
    .upsert(
      episodes.map((episode) => watchedEpisodePayload(userId, subjectId, episode)),
      { onConflict: "user_id,subject_id,episode_id" }
    );

  if (error) {
    throw new Error(WATCHED_SAVE_ERROR);
  }
}

export async function unmarkEpisodeWatched(
  client: AppSupabaseClient,
  userId: string,
  subjectId: number,
  episodeId: number
): Promise<void> {
  const { error } = await client
    .from("watched_episodes")
    .delete()
    .eq("user_id", userId)
    .eq("subject_id", subjectId)
    .eq("episode_id", episodeId);

  if (error) {
    throw new Error(WATCHED_SAVE_ERROR);
  }
}

export async function unmarkEpisodesWatched(
  client: AppSupabaseClient,
  userId: string,
  subjectId: number,
  episodeIds: number[]
): Promise<void> {
  if (!episodeIds.length) return;

  const { error } = await client
    .from("watched_episodes")
    .delete()
    .eq("user_id", userId)
    .eq("subject_id", subjectId)
    .in("episode_id", episodeIds);

  if (error) {
    throw new Error(WATCHED_SAVE_ERROR);
  }
}
