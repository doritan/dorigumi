import { asPagedData, bangumiFetch } from "../_lib/bangumi";
import { apiError, json, noStoreHeaders, readSearchParam } from "../_lib/http";
import { normalizeSubject } from "../../src/lib/bangumi/normalize";
import type { AnimeCard } from "../../src/types/anime";

const PAGE_SIZE = 24;
const CACHE_MS = 30 * 60 * 1000;
const REFRESH_RETRY_MS = 30 * 1000;
const MAX_FETCH_PAGES = 12;
const TRENDING_URL = "https://next.bgm.tv/p1/trending/subjects";

type RecommendationCache = {
  items: AnimeCard[];
  seenIds: Set<number>;
  nextUpstreamOffset: number;
  exhausted: boolean;
  expiresAt: number;
  request: Promise<void> | null;
};

type AnyRecord = Record<string, unknown>;
type BangumiEnv = {
  BANGUMI_TOKEN?: string;
};

let recommendationCache: RecommendationCache | null = null;
let recommendationRefresh: Promise<void> | null = null;
let refreshRetryAt = 0;

function readOffset(request: Request | undefined): number {
  const raw = request ? readSearchParam(request, "offset") : "";
  if (!raw) return 0;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : 0;
}

function readLimit(request: Request | undefined): number {
  const raw = request ? readSearchParam(request, "limit") : "";
  if (!raw) return PAGE_SIZE;
  const value = Number(raw);
  if (!Number.isInteger(value)) return PAGE_SIZE;
  return Math.min(PAGE_SIZE, Math.max(1, value));
}

function asRecord(value: unknown): AnyRecord {
  return value && typeof value === "object" ? (value as AnyRecord) : {};
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function createRecommendationCache(): RecommendationCache {
  return {
    items: [],
    seenIds: new Set<number>(),
    nextUpstreamOffset: 0,
    exhausted: false,
    expiresAt: Date.now() + CACHE_MS,
    request: null
  };
}

function getRecommendationCache(): RecommendationCache {
  recommendationCache ??= createRecommendationCache();
  return recommendationCache;
}

function mergeSubjectDetail(base: unknown, detail: unknown): unknown {
  const baseSubject = asRecord(base);
  const detailSubject = asRecord(detail);

  return {
    ...baseSubject,
    ...detailSubject,
    name: asString(detailSubject.name) ?? asString(baseSubject.name),
    name_cn: asString(detailSubject.name_cn) ?? asString(baseSubject.name_cn)
  };
}

async function normalizeRecommendationSubject(subject: unknown, env: BangumiEnv): Promise<AnimeCard> {
  const fallback = normalizeSubject(subject);

  try {
    const detail = await bangumiFetch(`/v0/subjects/${fallback.id}`, { signal: AbortSignal.timeout(4000) }, env);
    const item = normalizeSubject(mergeSubjectDetail(subject, detail));
    return item.id > 0 ? item : fallback;
  } catch {
    return fallback;
  }
}

async function fetchRecommendationPage(cache: RecommendationCache, env: BangumiEnv) {
  const url = new URL(TRENDING_URL);
  url.searchParams.set("type", "2");
  url.searchParams.set("limit", String(PAGE_SIZE));
  url.searchParams.set("offset", String(cache.nextUpstreamOffset));

  const response = await fetch(url.toString(), {
    signal: AbortSignal.timeout(8000),
    headers: {
      accept: "application/json",
      "user-agent": "dorigumi/0.1 (https://github.com/tianranxiaowang/dorigumi)"
    }
  });

  if (!response.ok) {
    throw new Error(`Bangumi Next trending request failed: ${response.status}`);
  }

  const rawItems = asPagedData(await response.json());
  cache.nextUpstreamOffset += PAGE_SIZE;
  cache.exhausted = rawItems.length < PAGE_SIZE;
  const subjects: unknown[] = [];

  for (const rawItem of rawItems) {
    const subject = asRecord(rawItem).subject;
    if (!subject) continue;

    const item = normalizeSubject(subject);
    if (item.id <= 0 || cache.seenIds.has(item.id)) continue;

    cache.seenIds.add(item.id);
    subjects.push(subject);
  }

  cache.items.push(...(await Promise.all(subjects.map((subject) => normalizeRecommendationSubject(subject, env)))));
}

async function ensureRecommendations(count: number, env: BangumiEnv, cache = getRecommendationCache()): Promise<AnimeCard[]> {
  let pagesRead = 0;

  while (cache.items.length < count && !cache.exhausted && pagesRead < MAX_FETCH_PAGES) {
    if (!cache.request) {
      cache.request = fetchRecommendationPage(cache, env).finally(() => {
        cache.request = null;
      });
    }
    await cache.request;
    pagesRead += 1;
  }

  return cache.items;
}

function refreshRecommendations(env: BangumiEnv): Promise<void> | null {
  if (recommendationRefresh || Date.now() < refreshRetryAt) return recommendationRefresh;
  const fresh = createRecommendationCache();
  recommendationRefresh = ensureRecommendations(PAGE_SIZE, env, fresh)
    .then(() => {
      if (!fresh.items.length) throw new Error("Empty trending refresh");
      recommendationCache = fresh;
    })
    .catch(() => { refreshRetryAt = Date.now() + REFRESH_RETRY_MS; })
    .finally(() => { recommendationRefresh = null; });
  return recommendationRefresh;
}

export function resetRecommendationCacheForTests() {
  recommendationCache = null;
  recommendationRefresh = null;
  refreshRetryAt = 0;
}

export const onRequestGet: PagesFunction<{ BANGUMI_TOKEN?: string }> = async ({ request, env, waitUntil }) => {
  try {
    const offset = readOffset(request);
    const limit = readLimit(request);
    const cache = getRecommendationCache();
    // Serve available data immediately while replacing an expired snapshot.
    if (cache.items.length && cache.expiresAt <= Date.now()) {
      const refresh = refreshRecommendations(env);
      if (refresh && waitUntil) waitUntil(refresh);
    }
    const items = (await ensureRecommendations(offset + limit, env, cache)).slice(offset, offset + limit);
    return json({ data: items }, { headers: noStoreHeaders() });
  } catch {
    return apiError("Recommendations failed to load. Please try again later.", 502);
  }
};
