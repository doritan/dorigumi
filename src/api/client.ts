import type { AnimeCard, AnimeDetail, ScheduleDay, SortMode } from "../types/anime";
import type { VideoEpisodeSource, VideoPlaybackResolution, VideoSourceGroup, VideoSourceId } from "../types/video";
import type { ImageSearchResult } from "../types/imageSearch";

type ApiEnvelope<T> = { data: T };

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) throw new Error("request failed");
  const payload = (await response.json()) as ApiEnvelope<T>;
  return payload.data;
}

export function getRecommendations(offset = 0, limit = 24): Promise<AnimeCard[]> {
  const params = new URLSearchParams({ offset: String(offset), limit: String(limit) });
  return getJson<AnimeCard[]>(`/api/recommendations?${params}`);
}

export function searchAnime(q: string, sort: SortMode): Promise<AnimeCard[]> {
  const params = new URLSearchParams({ q, sort });
  return getJson<AnimeCard[]>(`/api/search?${params}`);
}

export function getSchedule(weekday: number | null, sort: SortMode): Promise<ScheduleDay[]> {
  const params = new URLSearchParams({ sort });
  if (weekday !== null) params.set("weekday", String(weekday));
  return getJson<ScheduleDay[]>(`/api/schedule?${params}`);
}

export function getSubject(id: string): Promise<AnimeDetail> {
  return getJson<AnimeDetail>(`/api/subjects/${id}`);
}

export async function searchAnimeImage(file: File, signal?: AbortSignal): Promise<ImageSearchResult> {
  const form = new FormData();
  form.set("file", file);
  let response: Response;
  try {
    response = await fetch("/api/image-search", { method: "POST", body: form, signal, cache: "no-store" });
  } catch (cause) {
    if (signal?.aborted) throw cause;
    throw new Error("无法连接识别服务，截图已保留，请稍后重试。");
  }
  let payload: ApiEnvelope<ImageSearchResult> & { error?: { message?: string } };
  try {
    payload = await response.json();
  } catch {
    throw new Error("识别服务暂不可用，截图已保留，请稍后重试。");
  }
  if (!response.ok) throw new Error(payload.error?.message || "识别失败，请稍后重试。");
  if (!Array.isArray(payload.data?.works)) throw new Error("识别结果暂不可用，请稍后重试。");
  return payload.data;
}

export function searchVideoResources(
  title: string,
  originalTitle?: string,
  sourceId?: VideoSourceId
): Promise<VideoSourceGroup[]> {
  const params = new URLSearchParams({ title });
  if (originalTitle) params.set("originalTitle", originalTitle);
  if (sourceId) params.set("sourceId", sourceId);
  return getJson<VideoSourceGroup[]>(`/api/video-sources?${params}`);
}

export function getVideoResourceEpisodes(sourceId: string, detailUrl: string): Promise<VideoEpisodeSource[]> {
  const params = new URLSearchParams({ sourceId, detailUrl });
  return getJson<VideoEpisodeSource[]>(`/api/video-sources/episodes?${params}`);
}

export function resolveVideoEpisodeSource(
  sourceId: string,
  episodeUrl: string
): Promise<VideoPlaybackResolution> {
  const params = new URLSearchParams({ sourceId, episodeUrl });
  return getJson<VideoPlaybackResolution>(`/api/video-sources/resolve?${params}`);
}
