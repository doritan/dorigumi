import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { createServer } from "vite";

// Synthetic local computation only; includes Response creation/serialization,
// excludes network and database work. Never use these numbers as a live SLA.
const server = await createServer({ logLevel: "silent", server: { middlewareMode: true } });
try {
  const { restoreCatalogSnapshot, resetAnimeCatalogForTests } = await server.ssrLoadModule("/functions/_lib/animeCatalog.ts");
  const { sortAnimeCards } = await server.ssrLoadModule("/src/lib/bangumi/sort.ts");
  const { onRequestGet } = await server.ssrLoadModule("/functions/api/catalog.ts");
  const items = Array.from({ length: 30_000 }, (_, index) => ({
    id: index + 1, title: `Fixture ${index}`, originalTitle: `Original ${index}`, cover: "",
    heat: (index * 7919) % 30000, score: index % 13 ? (index % 90) / 10 : undefined,
    platform: index % 3 ? "TV" : "OVA", tags: index % 2 ? ["科幻", "悬疑"] : ["科幻"]
  }));
  const query = { tags: ["科幻"], platform: "TV", q: "fixture", sort: "score", order: "asc" };
  const timestamp = Date.now();
  const context = offset => ({ request: new Request(`https://fixture.test/api/catalog?${new URLSearchParams({
    tag: query.tags[0], platform: query.platform, q: query.q, sort: query.sort, order: query.order,
    offset: String(offset), limit: "24", snapshot: String(timestamp)
  })}`), env: {} });
  const baselinePage = offset => {
    const filtered = items.filter(item => query.tags.every(tag => item.tags.includes(tag)) && item.platform === query.platform &&
      (item.title.toLocaleLowerCase().includes(query.q) || item.originalTitle.toLocaleLowerCase().includes(query.q)));
    const sorted = sortAnimeCards(filtered, query.sort, query.order);
    const data = sorted.slice(offset, offset + 24);
    const nextOffset = offset + data.length;
    return JSON.stringify({ data, total: filtered.length, offset, nextOffset, hasMore: nextOffset < filtered.length,
      source: "catalog", updatedAt: timestamp });
  };
  const rounds = [];
  for (let round = 0; round < 7; round++) {
    resetAnimeCatalogForTests();
    restoreCatalogSnapshot({ version: 2, updatedAt: timestamp, items });
    const start = performance.now();
    const baseline = Array.from({ length: 50 }, (_, page) => baselinePage(page * 24));
    const baselineMs = performance.now() - start;
    const cachedStart = performance.now();
    for (let page = 0; page < 50; page++) assert.equal(await (await onRequestGet(context(page * 24))).text(), baseline[page]);
    rounds.push({ repeatedComputeMs: baselineMs, cachedHandlerMs: performance.now() - cachedStart });
  }
  const median = key => rounds.map(round => round[key]).sort((a, b) => a - b)[3];
  console.log(JSON.stringify({ kind: "synthetic-local", node: process.version, cards: items.length, pages: 50,
    rounds, median: { repeatedComputeMs: median("repeatedComputeMs"), cachedHandlerMs: median("cachedHandlerMs") },
    equality: "all 350 serialized pages matched", limits: "network/database/browser performance not measured" }, null, 2));
} finally { await server.close(); }
