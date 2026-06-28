import { bangumiFetch, asPagedData } from "../../_lib/bangumi";
import { apiError, cacheHeaders, json } from "../../_lib/http";
import { normalizeCharacter, normalizeEpisode, normalizeSubject } from "../../../src/lib/bangumi/normalize";
import type { AnimeDetail } from "../../../src/types/anime";

export const onRequestGet: PagesFunction<{ BANGUMI_TOKEN?: string }> = async ({ params, env }) => {
  const id = String(params.id ?? "");
  if (!/^\d+$/.test(id)) return apiError("番剧 ID 无效。", 400);

  try {
    const [subjectRaw, episodesRaw, charactersRaw] = await Promise.all([
      bangumiFetch(`/v0/subjects/${id}`, {}, env),
      bangumiFetch(`/v0/episodes?subject_id=${id}&type=0&limit=200`, {}, env),
      bangumiFetch(`/v0/subjects/${id}/characters`, {}, env).catch(() => [])
    ]);

    const subject = normalizeSubject(subjectRaw);
    const subjectRecord = subjectRaw as { platform?: string; total_episodes?: number; collection?: Record<string, number> };
    const detail: AnimeDetail = {
      ...subject,
      platform: subjectRecord.platform,
      totalEpisodes: subjectRecord.total_episodes,
      episodes: asPagedData(episodesRaw)
        .map(normalizeEpisode)
        .sort((left, right) => left.sort - right.sort),
      characters: (Array.isArray(charactersRaw) ? charactersRaw : [])
        .map(normalizeCharacter)
        .filter((character) => character.id),
      collection: subjectRecord.collection
        ? {
            wish: subjectRecord.collection.wish ?? 0,
            doing: subjectRecord.collection.doing ?? 0,
            collect: subjectRecord.collection.collect ?? 0,
            onHold: subjectRecord.collection.on_hold ?? 0,
            dropped: subjectRecord.collection.dropped ?? 0
          }
        : undefined
    };

    return json({ data: detail }, { headers: cacheHeaders(900) });
  } catch {
    return apiError("番剧详情加载失败，请稍后重试。", 502);
  }
};
