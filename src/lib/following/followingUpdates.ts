import { getSubject } from "../../api/client";
import type { AnimeDetail, Episode } from "../../types/anime";
import { VIDEO_SOURCE_CATALOG } from "../../types/video";
import type { AppSupabaseClient } from "../supabase/client";
import { getLastSubjectPlayback, progressWatchUrl, type PlaybackProgress } from "../playback/progressService";
import { getSubjectUserState, type FollowedSubject } from "./followingService";

export type FollowingUpdate = {
  subject: FollowedSubject;
  todayEpisodes: Episode[];
  remaining: number;
  target: Episode | null;
  action: string;
  href: string;
};

// Bangumi episode dates describe the original broadcast day, not source availability.
export function broadcastDate(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(now);
  const part = (type: string) => parts.find((value) => value.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function validDate(value: string | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function makeFollowingUpdate(subject: FollowedSubject, anime: AnimeDetail,
  watched: Set<number>, playback: PlaybackProgress | null, today: string): FollowingUpdate {
  const episodes = [...anime.episodes].filter((episode) => episode.sort > 0).sort((a, b) => a.sort - b.sort);
  const scheduled = episodes.filter((episode) => validDate(episode.airdate) && episode.airdate <= today);
  const todayEpisodes = scheduled.filter((episode) => episode.airdate === today);
  const remaining = scheduled.filter((episode) => !watched.has(episode.id)).length;
  const saved = playback?.subject_id === subject.subject_id && playback.user_id === subject.user_id ? playback : null;
  const savedEpisode = episodes.find((episode) => episode.id === saved?.episode_id);
  const ended = saved?.position_seconds !== null && saved?.duration_seconds != null &&
    saved.duration_seconds > 0 && saved.position_seconds! >= saved.duration_seconds - 5;
  const resume = savedEpisode && !ended;
  const target = resume ? savedEpisode : scheduled.find((episode) => !watched.has(episode.id) && !(ended && episode.id === savedEpisode?.id)) ?? null;
  let href = `/subject/${subject.subject_id}`;
  if (target) {
    const validSource = saved && saved.detail_url && VIDEO_SOURCE_CATALOG.some((source) => source.sourceId === saved.source_id);
    href = validSource ? progressWatchUrl({ ...saved, episode_id: target.id,
      source_episode_url: target.id === saved.episode_id ? saved.source_episode_url : null })
      : `/watch/${subject.subject_id}/${target.id}`;
  }
  const action = target ? resume
    ? `${saved?.position_seconds == null ? "继续上次打开" : "继续观看"} · 第 ${target.sort} 集`
    : `开始观看 · 第 ${target.sort} 集` : "查看详情";
  return { subject, todayEpisodes, remaining, target, action, href };
}

export async function loadFollowingUpdates(client: AppSupabaseClient, userId: string,
  subjects: FollowedSubject[], today: string, isActive = () => true) {
  const items: FollowingUpdate[] = [];
  let failed = 0;
  let cursor = 0;
  const watching = subjects.filter((subject) => subject.user_id === userId && subject.status === "watching");
  await Promise.all(Array.from({ length: Math.min(3, watching.length) }, async () => {
    while (isActive() && cursor < watching.length) {
      const subject = watching[cursor++];
      try {
        const [anime, state, playback] = await Promise.all([
          getSubject(String(subject.subject_id)), getSubjectUserState(client, userId, subject.subject_id),
          getLastSubjectPlayback(client, userId, subject.subject_id)
        ]);
        if (anime.episodesUnavailable) throw new Error("Episode dates unavailable");
        items.push(makeFollowingUpdate(subject, anime, state.watchedEpisodeIds, playback, today));
      } catch { failed += 1; }
    }
  }));
  items.sort((a, b) => Number(b.todayEpisodes.length > 0) - Number(a.todayEpisodes.length > 0) ||
    Number(Boolean(b.target)) - Number(Boolean(a.target)) || a.subject.title.localeCompare(b.subject.title));
  return { items, failed };
}
