import { asPagedData, bangumiFetch, type BangumiEnv } from "./bangumi";
import { normalizeSubject } from "../../src/lib/bangumi/normalize";
import type { AnimeCard } from "../../src/types/anime";

const PAGE_SIZE = 100;
const CONCURRENCY = 6;
const REFRESH_MS = 24 * 60 * 60 * 1000;

// Version 2 includes the official platform field needed for format filtering.
export type CatalogSnapshot = { version: 2; updatedAt: number; items: AnimeCard[] };
let snapshot: CatalogSnapshot | null = null;
let previousSnapshot: CatalogSnapshot | null = null;
let refresh: Promise<void> | null = null;
let failed = false;
let progress = { loaded: 0, total: 0 };

export function getCatalogSnapshot(updatedAt?: number): CatalogSnapshot | null {
  if (updatedAt && previousSnapshot?.updatedAt === updatedAt) return previousSnapshot;
  return snapshot;
}

export function restoreCatalogSnapshot(value: unknown): boolean {
  const candidate = value as Partial<CatalogSnapshot> | null;
  if (!candidate || candidate.version !== 2 || !Number.isFinite(candidate.updatedAt) || !Array.isArray(candidate.items)) return false;
  const ids = new Set<number>();
  for (const item of candidate.items) {
    if (!item || !Number.isInteger(item.id) || item.id <= 0 || ids.has(item.id) ||
      typeof item.title !== "string" || typeof item.originalTitle !== "string" || typeof item.cover !== "string" ||
      !Array.isArray(item.tags) || !item.tags.every((tag) => typeof tag === "string") ||
      (item.platform != null && typeof item.platform !== "string") ||
      (item.score != null && !Number.isFinite(item.score)) || (item.heat != null && !Number.isFinite(item.heat))) return false;
    ids.add(item.id);
  }
  snapshot = candidate as CatalogSnapshot;
  return true;
}

export function getCatalogProgress() {
  return { ...progress, failed, loading: refresh !== null };
}

async function fetchPage(offset: number, env: BangumiEnv) {
  // Date-only upstream sorting has no tie breaker and can overlap across pages.
  // Use the default browse order and validate every ID before committing.
  const raw = await bangumiFetch(`/v0/subjects?type=2&limit=${PAGE_SIZE}&offset=${offset}`,
    { signal: AbortSignal.timeout(20_000) }, env);
  const total = (raw as { total?: unknown })?.total;
  if (typeof total !== "number" || !Number.isInteger(total) || total < 0) throw new Error("Invalid catalog count");
  const rawItems = asPagedData(raw);
  if (rawItems.length !== Math.min(PAGE_SIZE, Math.max(0, total - offset))) throw new Error("Incomplete catalog page");
  const items = rawItems.map((rawSubject) => {
    const { summary: _summary, summaryOriginal: _original, ...card } = normalizeSubject(rawSubject);
    return { ...card, heat: card.heat ?? 0 };
  });
  return { items, total };
}

async function loadCatalog(env: BangumiEnv): Promise<CatalogSnapshot> {
  const first = await fetchPage(0, env);
  progress = { loaded: first.items.length, total: first.total };
  const items = [...first.items];
  for (let offset = PAGE_SIZE; offset < first.total; offset += PAGE_SIZE * CONCURRENCY) {
    const offsets = Array.from({ length: CONCURRENCY }, (_, index) => offset + index * PAGE_SIZE)
      .filter((next) => next < first.total);
    const pages = await Promise.all(offsets.map((next) => fetchPage(next, env)));
    for (const page of pages) {
      if (page.total !== first.total) throw new Error("Catalog changed during synchronization");
      items.push(...page.items);
    }
    progress.loaded = items.length;
  }
  const ids = new Set(items.map((item) => item.id));
  if (ids.size !== first.total || items.some((item) => item.id <= 0)) {
    throw new Error(`Incomplete catalog: ${ids.size} unique IDs for ${first.total} subjects`);
  }
  return { version: 2, updatedAt: Date.now(), items };
}

export function ensureAnimeCatalog(env: BangumiEnv, retry = false): Promise<void> | null {
  if (refresh || (snapshot && Date.now() - snapshot.updatedAt < REFRESH_MS)) return refresh;
  if (failed && !retry) return null;
  failed = false;
  progress = { loaded: 0, total: 0 };
  refresh = loadCatalog(env)
    .then((next) => { previousSnapshot = snapshot; snapshot = next; })
    .catch((error: unknown) => {
      failed = true;
      console.warn("Catalog synchronization failed:", error instanceof Error ? error.message : "Unknown error");
    })
    .finally(() => { refresh = null; });
  return refresh;
}

export function resetAnimeCatalogForTests() {
  snapshot = null;
  previousSnapshot = null;
  refresh = null;
  failed = false;
  progress = { loaded: 0, total: 0 };
}
