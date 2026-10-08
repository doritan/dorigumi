import { ensureAnimeCatalog, getCatalogProgress, getCatalogSnapshot } from "../_lib/animeCatalog";
import { apiError, json, noStoreHeaders, readSearchParam } from "../_lib/http";
import { sortAnimeCards } from "../../src/lib/bangumi/sort";
import { ANIME_PLATFORMS } from "../../src/types/anime";
import { normalizeSearchTags } from "../../src/lib/searchTags";

export const onRequestGet: PagesFunction<{ BANGUMI_TOKEN?: string }> = async (context) => {
  const { request, env } = context;
  const platform = readSearchParam(request, "platform");
  if (platform && !ANIME_PLATFORMS.some((value) => value === platform)) return apiError("无效的播放类型。", 400);
  const pending = ensureAnimeCatalog(env, readSearchParam(request, "retry") === "1");
  if (pending) context.waitUntil?.(pending);
  const requestedSnapshot = Number(readSearchParam(request, "snapshot"));
  const snapshot = getCatalogSnapshot(requestedSnapshot);
  if (!snapshot) {
    const progress = getCatalogProgress();
    if (progress.failed) return apiError("番剧列表暂时无法加载，请重试。", 502);
    const headers = noStoreHeaders();
    headers.set("retry-after", "1");
    return json({ progress }, { status: 202, headers });
  }
  // A page cursor belongs to one completed snapshot, never to a partial refresh.
  if (requestedSnapshot && requestedSnapshot !== snapshot.updatedAt) return apiError("番剧列表已更新，请重新加载。", 409);
  const tags = normalizeSearchTags(new URL(request.url).searchParams.getAll("tag"));
  const query = readSearchParam(request, "q").toLocaleLowerCase();
  const sort = readSearchParam(request, "sort") === "score" ? "score" : "heat";
  const order = readSearchParam(request, "order") === "asc" ? "asc" : "desc";
  const rawOffset = Number(readSearchParam(request, "offset"));
  const rawLimit = Number(readSearchParam(request, "limit"));
  const offset = Number.isSafeInteger(rawOffset) && rawOffset > 0 ? rawOffset : 0;
  const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(100, rawLimit) : 24;
  const filtered = snapshot.items.filter((item) => tags.every((tag) => item.tags.includes(tag)) &&
    (!platform || item.platform === platform) &&
    (!query || item.title.toLocaleLowerCase().includes(query) || item.originalTitle.toLocaleLowerCase().includes(query)));
  const sorted = sortAnimeCards(filtered, sort, order);
  return json({ data: sorted.slice(offset, offset + limit), total: filtered.length, offset, updatedAt: snapshot.updatedAt },
    { headers: noStoreHeaders() });
};
