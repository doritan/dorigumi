import { sortAnimeCards } from "../../src/lib/bangumi/sort";
import type { AnimeCard, SortOrder } from "../../src/types/anime";
import type { CatalogSnapshot } from "./animeCatalog";

type CatalogQuery = { tags: string[]; platform: string; query: string; sort: "heat" | "score"; order: SortOrder };
type QueryCache = { entries: Map<string, AnimeCard[]>; references: number };
const caches = new WeakMap<CatalogSnapshot, QueryCache>();
const MAX_QUERIES = 32;
const MAX_REFERENCES = 200_000;
const MAX_KEY_LENGTH = 8_192;

export function getSortedCatalogItems(snapshot: CatalogSnapshot, query: CatalogQuery): AnimeCard[] {
  const key = JSON.stringify([[...query.tags].sort(), query.platform, query.query, query.sort, query.order]);
  let cache = caches.get(snapshot);
  const cached = cache?.entries.get(key);
  if (cached) {
    cache!.entries.delete(key);
    cache!.entries.set(key, cached);
    return cached;
  }
  const filtered = snapshot.items.filter((item) => query.tags.every((tag) => item.tags.includes(tag)) &&
    (!query.platform || item.platform === query.platform) &&
    (!query.query || item.title.toLocaleLowerCase().includes(query.query) || item.originalTitle.toLocaleLowerCase().includes(query.query)));
  const sorted = sortAnimeCards(filtered, query.sort, query.order);
  if (key.length > MAX_KEY_LENGTH || sorted.length > MAX_REFERENCES) return sorted;
  if (!cache) {
    cache = { entries: new Map(), references: 0 };
    caches.set(snapshot, cache);
  }
  while (cache.entries.size >= MAX_QUERIES || cache.references + sorted.length > MAX_REFERENCES) {
    const oldest = cache.entries.keys().next().value!;
    cache.references -= cache.entries.get(oldest)!.length;
    cache.entries.delete(oldest);
  }
  cache.entries.set(key, sorted);
  cache.references += sorted.length;
  return sorted;
}
