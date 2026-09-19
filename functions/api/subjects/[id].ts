import { asPagedData, type BangumiEnv } from "../../_lib/bangumi";
import { loadSubjectData } from "../../_lib/subjectData";
import { apiError, noStoreHeaders, json } from "../../_lib/http";
import {
  normalizeAiringInfo,
  normalizeCharacter,
  normalizeEpisode,
  normalizeStaff,
  normalizeSubject
} from "../../../src/lib/bangumi/normalize";
import type { AnimeDetail } from "../../../src/types/anime";

export const onRequestGet: PagesFunction<BangumiEnv> = async ({ params, env }) => {
  const id = String(params.id ?? "");
  if (!/^\d+$/.test(id)) return apiError("番剧 ID 无效。", 400);

  try {
    const [subjectResult, episodesResult, charactersResult, staffResult] = await Promise.all([
      loadSubjectData(`/v0/subjects/${id}`, env, (raw) =>
        !!raw && typeof raw === "object" && (raw as { id?: number }).id === Number(id)),
      loadSubjectData(`/v0/episodes?subject_id=${id}&type=0&limit=200`, env, (raw) =>
        !!raw && typeof raw === "object" && Array.isArray((raw as { data?: unknown }).data) &&
        (raw as { data: Array<{ id?: number; sort?: number }> }).data.every((episode) =>
          !!episode && Number.isInteger(episode.id) && episode.id! > 0 && Number.isFinite(episode.sort)))
        .catch(() => null),
      loadSubjectData(`/v0/subjects/${id}/characters`, env, Array.isArray).catch(() => null),
      loadSubjectData(`/v0/subjects/${id}/persons`, env, Array.isArray).catch(() => null)
    ]);
    const subjectRaw = subjectResult.value;
    const episodesRaw = episodesResult?.value;
    const charactersRaw = charactersResult?.value;
    const staffRaw = staffResult?.value;

    const subject = normalizeSubject(subjectRaw);
    const subjectRecord = subjectRaw as { platform?: string; total_episodes?: number; collection?: Record<string, number> };
    const episodes = asPagedData(episodesRaw)
      .map(normalizeEpisode)
      .sort((left, right) => left.sort - right.sort);
    const detail: AnimeDetail = {
      ...subject,
      platform: subjectRecord.platform,
      totalEpisodes: subjectRecord.total_episodes,
      episodes,
      episodesUnavailable: !episodesResult,
      dataSource: {
        subject: subjectResult.source,
        episodes: episodesResult?.source ?? "unavailable"
      },
      characters: (Array.isArray(charactersRaw) ? charactersRaw : [])
        .map(normalizeCharacter)
        .filter((character) => character.id),
      staff: (Array.isArray(staffRaw) ? staffRaw : [])
        .map(normalizeStaff)
        .filter((staff) => staff.id && staff.name),
      airing: normalizeAiringInfo(subjectRaw, episodes),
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

    return json({ data: detail }, { headers: noStoreHeaders() });
  } catch {
    return apiError("番剧详情加载失败，请稍后重试。", 502);
  }
};
