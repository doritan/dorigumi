import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { ensureAnimeCatalog, getCatalogSnapshot, restoreCatalogSnapshot } from "../functions/_lib/animeCatalog";
import { onRequestGet } from "../functions/api/catalog";

export function createCatalogRoute(cacheFile: string, legacyCacheFile?: string) {
  let restored: Promise<void> | null = null;
  let observedRefresh: Promise<void> | null = null;
  let savedAt = 0;

  async function saveSnapshot() {
    const snapshot = getCatalogSnapshot();
    if (!snapshot || snapshot.updatedAt <= savedAt) return;
    await mkdir(dirname(cacheFile), { recursive: true });
    const temporary = `${cacheFile}.tmp`;
    await writeFile(temporary, JSON.stringify(snapshot));
    await rename(temporary, cacheFile);
    savedAt = snapshot.updatedAt;
  }

  async function restore() {
    for (const file of [cacheFile, legacyCacheFile]) {
      if (!file) continue;
      try {
        if (!restoreCatalogSnapshot(JSON.parse(await readFile(file, "utf8")))) continue;
        if (file === cacheFile) savedAt = getCatalogSnapshot()!.updatedAt;
        else await saveSnapshot();
        return;
      } catch { /* Missing or invalid caches never block the first preview page. */ }
    }
  }

  return async (context: { request: Request; env: { BANGUMI_TOKEN?: string } }): Promise<Response> => {
    restored ??= restore();
    await restored;
    const response = await onRequestGet(context as Parameters<typeof onRequestGet>[0]);
    const pending = response.ok || response.status === 502 ? ensureAnimeCatalog(context.env) : null;
    if (pending && pending !== observedRefresh) {
      observedRefresh = pending;
      void pending.then(saveSnapshot).catch(() => { console.warn("番目缓存未能保存到磁盘，当前列表仍可浏览。"); });
    }
    return response;
  };
}

export const catalogRoute = createCatalogRoute(
  resolve(process.env.DORIGUMI_CATALOG_FILE ?? ".cache/catalog/anime-catalog.json"),
  process.env.DORIGUMI_CATALOG_FILE ? undefined : resolve(".cache/anime-catalog.json")
);
