import { describe, expect, it } from "vitest";
import type { CatalogSnapshot } from "./animeCatalog";
import { getSortedCatalogItems } from "./catalogQuery";

const items = [
  { id: 3, title: "测试 three", originalTitle: "THREE", cover: "", score: 8, heat: 10, platform: "TV", tags: ["科幻", "悬疑"] },
  { id: 1, title: "测试 one", originalTitle: "ONE", cover: "", score: 8, heat: 10, platform: "TV", tags: ["科幻", "悬疑"] },
  { id: 2, title: "测试 two", originalTitle: "TWO", cover: "", score: 0, heat: 5, platform: "OVA", tags: ["科幻"] },
  { id: 4, title: "其他", originalTitle: "OTHER", cover: "", tags: [] }
];
const snapshot = (): CatalogSnapshot => ({ version: 2, updatedAt: 123, items: [...items] });
const query = { tags: [] as string[], platform: "", query: "", sort: "score" as const, order: "desc" as const };

describe("catalog query cache", () => {
  it("reuses sorting across pages and equivalent AND tag order without mutating the snapshot", () => {
    const value = snapshot();
    const first = getSortedCatalogItems(value, { ...query, tags: ["科幻", "悬疑"] });
    expect(first.map(item => item.id)).toEqual([1, 3]);
    expect(getSortedCatalogItems(value, { ...query, tags: ["悬疑", "科幻"] })).toBe(first);
    expect(value.items.map(item => item.id)).toEqual([3, 1, 2, 4]);
  });

  it("isolates platforms, title searches, sort modes, directions and missing scores", () => {
    const value = snapshot();
    value.items.push({ ...items[0], id: 5, score: 6, heat: 20, title: "第五部", originalTitle: "Fifth" });
    expect(getSortedCatalogItems(value, query).map(item => item.id)).toEqual([1, 3, 5, 2, 4]);
    expect(getSortedCatalogItems(value, { ...query, order: "asc" }).map(item => item.id)).toEqual([5, 1, 3, 2, 4]);
    expect(getSortedCatalogItems(value, { ...query, sort: "heat", order: "asc" }).map(item => item.id)).toEqual([2, 1, 3, 5, 4]);
    expect(getSortedCatalogItems(value, { ...query, platform: "OVA" }).map(item => item.id)).toEqual([2]);
    expect(getSortedCatalogItems(value, { ...query, query: "three" }).map(item => item.id)).toEqual([3]);
  });

  it("isolates replaced snapshot objects even when their timestamps match", () => {
    const old = snapshot();
    const first = getSortedCatalogItems(old, query);
    const next = { ...old, items: [items[2]] };
    expect(getSortedCatalogItems(next, query).map(item => item.id)).toEqual([2]);
    expect(getSortedCatalogItems(old, query)).toBe(first);
  });

  it("evicts least recently used queries while retaining a recently used query", () => {
    const value = snapshot();
    const oldest = getSortedCatalogItems(value, query);
    const recentQuery = { ...query, query: "three" };
    const recent = getSortedCatalogItems(value, recentQuery);
    for (let index = 0; index < 40; index++) {
      getSortedCatalogItems(value, { ...query, query: `missing-${index}` });
      expect(getSortedCatalogItems(value, recentQuery)).toBe(recent);
    }
    expect(getSortedCatalogItems(value, query)).not.toBe(oldest);
    expect(getSortedCatalogItems(value, query)).toEqual(oldest);
  });

  it("bounds stored references and skips oversized results and keys", () => {
    const value: CatalogSnapshot = { version: 2, updatedAt: 123, items: Array.from({ length: 100_001 }, (_, index) => ({
      ...items[0], id: index + 1, title: "common title", tags: []
    })) };
    const first = getSortedCatalogItems(value, query);
    getSortedCatalogItems(value, { ...query, query: "common" });
    expect(getSortedCatalogItems(value, query)).not.toBe(first);
    const oversized = { ...value, items: [...value.items, ...value.items] };
    expect(getSortedCatalogItems(oversized, query)).not.toBe(getSortedCatalogItems(oversized, query));
    const long = { ...query, query: "x".repeat(9000) };
    expect(getSortedCatalogItems(value, long)).not.toBe(getSortedCatalogItems(value, long));
  });
});
