import { asPagedData, bangumiFetch } from "../_lib/bangumi";
import { apiError, json, noStoreHeaders, readSearchParam } from "../_lib/http";
import { normalizeSubject } from "../../src/lib/bangumi/normalize";
import type { AnimeCard } from "../../src/types/anime";

const PAGE_SIZE = 24;
const CACHE_MS = 30 * 60 * 1000;
const MAX_FETCH_PAGES = 12;
const TRENDING_URL = "https://next.bgm.tv/p1/trending/subjects";

type RecommendationCache = {
  items: AnimeCard[];
  seenIds: Set<number>;
  nextUpstreamOffset: number;
  exhausted: boolean;
  expiresAt: number;
};

type AnyRecord = Record<string, unknown>;
type BangumiEnv = {
  BANGUMI_TOKEN?: string;
};

let recommendationCache: RecommendationCache | null = null;
let recommendationRequest: Promise<void> | null = null;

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

function getRecommendationCache(): RecommendationCache {
  const now = Date.now();
  if (!recommendationCache || recommendationCache.expiresAt <= now) {
    recommendationCache = {
      items: [],
      seenIds: new Set<number>(),
      nextUpstreamOffset: 0,
      exhausted: false,
      expiresAt: now + CACHE_MS
    };
  }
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
    const detail = await bangumiFetch(`/v0/subjects/${fallback.id}`, {}, env);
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

async function ensureRecommendations(count: number, env: BangumiEnv): Promise<AnimeCard[]> {
  const cache = getRecommendationCache();
  let pagesRead = 0;

  while (cache.items.length < count && !cache.exhausted && pagesRead < MAX_FETCH_PAGES) {
    if (!recommendationRequest) {
      recommendationRequest = fetchRecommendationPage(cache, env).finally(() => {
        recommendationRequest = null;
      });
    }
    await recommendationRequest;
    pagesRead += 1;
  }

  return cache.items;
}

export function resetRecommendationCacheForTests() {
  recommendationCache = null;
  recommendationRequest = null;
}

export const onRequestGet: PagesFunction<{ BANGUMI_TOKEN?: string }> = async ({ request, env }) => {
  try {
    const offset = readOffset(request);
    const limit = readLimit(request);
    const items = (await ensureRecommendations(offset + limit, env)).slice(offset, offset + limit);
    return json({ data: items }, { headers: noStoreHeaders() });
  } catch {
    return apiError("Recommendations failed to load. Please try again later.", 502);
  }
};
