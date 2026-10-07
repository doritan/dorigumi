import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { ensureAnimeCatalog, getCatalogSnapshot, restoreCatalogSnapshot } from "../functions/_lib/animeCatalog";
import { onRequestGet } from "../functions/api/catalog";

const cacheFile = resolve(process.env.DORIGUMI_CATALOG_FILE ?? ".cache/anime-catalog.json");
let restored: Promise<void> | null = null;
let observedRefresh: Promise<void> | null = null;
let savedAt = 0;

export async function catalogRoute(context: { request: Request; env: { BANGUMI_TOKEN?: string } }): Promise<Response> {
  restored ??= readFile(cacheFile, "utf8")
    .then((raw) => { if (restoreCatalogSnapshot(JSON.parse(raw))) savedAt = getCatalogSnapshot()!.updatedAt; })
    .catch(() => { /* Missing or invalid disk cache is rebuilt from public metadata. */ });
  await restored;
  const response = await onRequestGet(context as Parameters<typeof onRequestGet>[0]);
  const pending = ensureAnimeCatalog(context.env);
  if (pending && pending !== observedRefresh) {
    observedRefresh = pending;
    void pending.then(async () => {
      const snapshot = getCatalogSnapshot();
      if (!snapshot || snapshot.updatedAt <= savedAt) return;
      await mkdir(dirname(cacheFile), { recursive: true });
      const temporary = `${cacheFile}.tmp`;
      await writeFile(temporary, JSON.stringify(snapshot));
      await rename(temporary, cacheFile);
      savedAt = snapshot.updatedAt;
    }).catch(() => { console.warn("番目缓存未能保存到磁盘，当前列表仍可浏览。"); });
  }
  return response;
}
