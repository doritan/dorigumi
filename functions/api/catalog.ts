import { ensureAnimeCatalog, getCatalogSnapshot } from "../_lib/animeCatalog";
import { searchCatalogPage } from "../_lib/catalogSearch";
import { apiError, json, noStoreHeaders, readSearchParam } from "../_lib/http";
import { sortAnimeCards } from "../../src/lib/bangumi/sort";
import { ANIME_PLATFORMS, type AnimePlatform } from "../../src/types/anime";
import { normalizeSearchTags } from "../../src/lib/searchTags";
import { matchesScoreRange, parseScoreRange } from "../../src/lib/scoreRange";

export const onRequestGet: PagesFunction<{ BANGUMI_TOKEN?: string }> = async (context) => {
  const { request, env } = context;
  const { range: scoreRange, error: scoreRangeError } = parseScoreRange(readSearchParam(request, "minScore"), readSearchParam(request, "maxScore"));
  if (scoreRangeError) return apiError(scoreRangeError, 400);
  const platform = readSearchParam(request, "platform");
  if (platform && !ANIME_PLATFORMS.some((value) => value === platform)) return apiError("无效的播放类型。", 400);
  const requestedSnapshot = Number(readSearchParam(request, "snapshot"));
  const snapshot = getCatalogSnapshot(requestedSnapshot);
  // A page cursor belongs to one completed snapshot, never to a partial refresh.
  if (requestedSnapshot && requestedSnapshot !== snapshot?.updatedAt) return apiError("番剧列表已更新，请重新加载。", 409);
  const tags = normalizeSearchTags(new URL(request.url).searchParams.getAll("tag"));
  const query = readSearchParam(request, "q").toLocaleLowerCase();
  const sort = readSearchParam(request, "sort") === "score" ? "score" : "heat";
  const order = readSearchParam(request, "order") === "asc" ? "asc" : "desc";
  const rawOffset = Number(readSearchParam(request, "offset"));
  const rawLimit = Number(readSearchParam(request, "limit"));
  const offset = Number.isSafeInteger(rawOffset) && rawOffset > 0 ? rawOffset : 0;
  const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(100, rawLimit) : 24;
  // Pin preview pagination to its upstream cursor even if the catalog finishes meanwhile.
  if (!snapshot || readSearchParam(request, "source") === "search") {
    try {
      const page = await searchCatalogPage({ tags, platform: platform as AnimePlatform | "", q: readSearchParam(request, "q"),
        sort, order, offset, limit, ...scoreRange }, env, request.signal);
      return json(page, { headers: noStoreHeaders() });
    } catch {
      return apiError("番剧列表暂时无法加载，请重试。", 502);
    } finally {
      const pending = ensureAnimeCatalog(env, readSearchParam(request, "retry") === "1");
      if (pending) context.waitUntil?.(pending);
    }
  }
  const pending = ensureAnimeCatalog(env, readSearchParam(request, "retry") === "1");
  if (pending) context.waitUntil?.(pending);
  const filtered = snapshot.items.filter((item) => tags.every((tag) => item.tags.includes(tag)) &&
    matchesScoreRange(item.score, scoreRange) &&
    (!platform || item.platform === platform) &&
    (!query || item.title.toLocaleLowerCase().includes(query) || item.originalTitle.toLocaleLowerCase().includes(query)));
  const sorted = sortAnimeCards(filtered, sort, order);
  const data = sorted.slice(offset, offset + limit);
  const nextOffset = offset + data.length;
  return json({ data, total: filtered.length, offset, nextOffset, hasMore: nextOffset < filtered.length,
    source: "catalog", updatedAt: snapshot.updatedAt },
    { headers: noStoreHeaders() });
};
