import type { AppSupabaseClient } from "../supabase/client";

export type PlaybackProgress = {
  user_id: string;
  subject_id: number;
  episode_id: number;
  episode_sort: number;
  title: string;
  cover: string;
  source_id: string;
  detail_url: string;
  source_label: string;
  resource_title: string;
  source_episode_url: string | null;
  position_seconds: number | null;
  duration_seconds: number | null;
  updated_at: string;
};

const writes = new Map<string, Promise<void>>();
async function waitForUserWrites(userId: string) {
  await Promise.all([...writes].filter(([key]) => key.startsWith(`${userId}:`)).map(([, request]) => request.catch(() => undefined)));
}
function progressKey(userId: string, subjectId: number, episodeId: number) {
  return `${userId}:${subjectId}:${episodeId}`;
}

export async function getPlaybackProgress(client: AppSupabaseClient, userId: string, subjectId: number, episodeId: number): Promise<PlaybackProgress | null> {
  await writes.get(progressKey(userId, subjectId, episodeId))?.catch(() => undefined);
  const { data, error } = await client.from("playback_progress").select("*")
    .eq("user_id", userId).eq("subject_id", subjectId).eq("episode_id", episodeId).maybeSingle();
  if (error) throw new Error("读取续播记录失败");
  return data;
}

export function savePlaybackProgress(client: AppSupabaseClient, record: PlaybackProgress): Promise<void> {
  const key = progressKey(record.user_id, record.subject_id, record.episode_id);
  const request = (writes.get(key) ?? Promise.resolve()).catch(() => undefined).then(async () => {
    const { error } = await client.from("playback_progress").upsert(record, { onConflict: "user_id,subject_id,episode_id" });
    if (error) throw new Error("保存续播记录失败");
  });
  writes.set(key, request);
  void request.finally(() => { if (writes.get(key) === request) writes.delete(key); }).catch(() => undefined);
  return request;
}

export async function getRecentPlayback(client: AppSupabaseClient, userId: string): Promise<PlaybackProgress[]> {
  await waitForUserWrites(userId);
  const { data, error } = await client.from("playback_progress").select("*")
    .eq("user_id", userId).order("updated_at", { ascending: false }).limit(30);
  if (error) throw new Error("读取最近观看失败");
  const seen = new Set<number>();
  return ((data ?? []) as PlaybackProgress[]).filter((row) => {
    if (seen.has(row.subject_id)) return false;
    seen.add(row.subject_id);
    return true;
  }).slice(0, 12);
}

export async function getLastSubjectPlayback(client: AppSupabaseClient, userId: string, subjectId: number): Promise<PlaybackProgress | null> {
  await waitForUserWrites(userId);
  const { data, error } = await client.from("playback_progress").select("*")
    .eq("user_id", userId).eq("subject_id", subjectId).order("updated_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error("读取上次播放资源失败");
  return data;
}

export const PLAYBACK_HISTORY_PAGE_SIZE = 50;

export async function deleteSubjectPlayback(client: AppSupabaseClient, userId: string, subjectId: number): Promise<number> {
  await waitForUserWrites(userId);
  const { data, error } = await client.from("playback_progress").delete()
    .eq("user_id", userId).eq("subject_id", subjectId).select("episode_id");
  if (error) throw new Error("删除观看记录失败，请重试");
  return data?.length ?? 0;
}

export async function getPlaybackHistoryPage(client: AppSupabaseClient, userId: string, offset: number): Promise<PlaybackProgress[]> {
  await waitForUserWrites(userId);
  const { data, error } = await client.from("playback_progress").select("*")
    .eq("user_id", userId).order("updated_at", { ascending: false })
    .order("subject_id", { ascending: true }).order("episode_id", { ascending: true })
    .range(offset, offset + PLAYBACK_HISTORY_PAGE_SIZE - 1);
  if (error) throw new Error("读取观看记录失败");
  return data ?? [];
}

export function resumePosition(position: number | null, duration: number): number {
  if (position === null || !Number.isFinite(position) || position < 0 || !Number.isFinite(duration) || duration <= 0) return 0;
  return position >= duration - 5 ? 0 : Math.min(position, duration);
}

export function formatPosition(seconds: number): string {
  const value = Math.max(0, Math.floor(seconds));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}

export function progressWatchUrl(record: PlaybackProgress): string {
  const params = new URLSearchParams({ sourceId: record.source_id, detailUrl: record.detail_url,
    sourceLabel: record.source_label, resourceTitle: record.resource_title });
  if (record.source_episode_url) params.set("sourceEpisodeUrl", record.source_episode_url);
  return `/watch/${record.subject_id}/${record.episode_id}?${params}`;
}
