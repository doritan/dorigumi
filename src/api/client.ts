import type { AnimeCard, AnimeDetail, ScheduleDay, SortMode } from "../types/anime";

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
