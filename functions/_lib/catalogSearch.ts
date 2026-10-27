import { asPagedData, bangumiFetch, type BangumiEnv } from "./bangumi";
import { normalizeSubject } from "../../src/lib/bangumi/normalize";
import { sortAnimeCards } from "../../src/lib/bangumi/sort";
import type { AnimePlatform, CatalogPage, SortOrder } from "../../src/types/anime";
import { matchesScoreRange, type ScoreRange } from "../../src/lib/scoreRange";

// The public search API caps pages at 20 and its accessible results at 1,000.
// This is a bounded preview while the persistent complete catalog is unavailable.
const SEARCH_LIMIT = 20;
const SEARCH_TOTAL_LIMIT = 1000;
const MAX_REQUESTS = 4;

export async function searchCatalogPage(query: ScoreRange & {
  tags: string[]; platform: AnimePlatform | ""; q: string;
  sort: "heat" | "score"; order: SortOrder; offset: number; limit: number;
}, env: BangumiEnv, signal: AbortSignal): Promise<CatalogPage> {
  const items: CatalogPage["data"] = [];
  const seen = new Set<number>();
  let nextOffset = query.offset;
  let hasMore = nextOffset < SEARCH_TOTAL_LIMIT;
  const keyword = query.q.toLocaleLowerCase();
  for (let attempt = 0; attempt < MAX_REQUESTS && hasMore && items.length < query.limit; attempt++) {
    const limit = Math.min(SEARCH_LIMIT, query.limit - items.length, SEARCH_TOTAL_LIMIT - nextOffset);
    const raw = await bangumiFetch(`/v0/search/subjects?limit=${limit}&offset=${nextOffset}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ keyword: query.q, sort: query.sort, filter: { type: [2], tag: query.tags } }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)])
    }, env);
    const total = (raw as { total?: unknown })?.total;
    if (typeof total !== "number" || !Number.isSafeInteger(total) || total < 0 ||
      !Array.isArray((raw as { data?: unknown })?.data)) throw new Error("Invalid search page");
    const data = asPagedData(raw);
    if (data.length > limit) throw new Error("Invalid search page size");
    nextOffset += data.length;
    hasMore = data.length > 0 && nextOffset < Math.min(total, SEARCH_TOTAL_LIMIT);
    for (const subject of data) {
      const { summary: _summary, summaryOriginal: _original, ...card } = normalizeSubject(subject);
      if (card.id <= 0 || seen.has(card.id) || !query.tags.every((tag) => card.tags.includes(tag)) ||
        !matchesScoreRange(card.score, query) ||
        (query.platform && card.platform !== query.platform) ||
        (keyword && !card.title.toLocaleLowerCase().includes(keyword) && !card.originalTitle.toLocaleLowerCase().includes(keyword))) continue;
      seen.add(card.id);
      items.push(card);
    }
  }
  return { data: sortAnimeCards(items, query.sort, query.order), total: null, offset: query.offset,
    nextOffset, hasMore, source: "search", updatedAt: 0 };
}
