import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as catalog from "../functions/_lib/animeCatalog";
import { createCatalogRoute } from "./catalogCache";

const context = () => ({ request: new Request("https://test.local/api/catalog"), env: {} });
const snapshot = () => ({ version: 2, updatedAt: Date.now(), items: [
  { id: 99, title: "缓存番剧", originalTitle: "Anime", cover: "", platform: "TV", tags: ["科幻"] }
] });
let directory = "";
afterEach(async () => {
  catalog.resetAnimeCatalogForTests();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (directory) await rm(directory, { recursive: true, force: true });
  directory = "";
});

describe("persistent catalog cache", () => {
  it("reuses a shared complete snapshot after a process/release restart without upstream requests", async () => {
    directory = await mkdtemp(join(tmpdir(), "dorigumi-catalog-"));
    const file = join(directory, "shared.json");
    await writeFile(file, JSON.stringify(snapshot()));
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const first = await createCatalogRoute(file)(context());
    expect(await first.json()).toMatchObject({ source: "catalog", total: 1, data: [{ id: 99 }] });
    catalog.resetAnimeCatalogForTests();
    const restarted = await createCatalogRoute(file)(context());
    expect(await restarted.json()).toMatchObject({ source: "catalog", total: 1 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("migrates an existing release-local cache to the persistent location", async () => {
    directory = await mkdtemp(join(tmpdir(), "dorigumi-catalog-"));
    const legacy = join(directory, "legacy.json");
    const file = join(directory, "catalog", "shared.json");
    const value = snapshot();
    await writeFile(legacy, JSON.stringify(value));
    vi.stubGlobal("fetch", vi.fn());
    expect((await createCatalogRoute(file, legacy)(context())).status).toBe(200);
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual(value);
    expect(JSON.parse(await readFile(legacy, "utf8"))).toEqual(value);
  });

  it("returns the preview first and atomically saves a completed background catalog", async () => {
    directory = await mkdtemp(join(tmpdir(), "dorigumi-catalog-"));
    const file = join(directory, "catalog", "shared.json");
    let complete!: () => void;
    const completion = new Promise<void>((resolve) => { complete = resolve; });
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === "/v0/subjects") {
        await completion;
        return Response.json({ total: 1, data: [{ id: 99, name: "缓存番剧", platform: "TV" }] });
      }
      return Response.json({ total: 1, data: [{ id: 1, name: "Preview" }] });
    }));
    const route = createCatalogRoute(file);
    const response = await route(context());
    expect(await response.json()).toMatchObject({ source: "search", data: [{ id: 1 }] });
    await expect(readFile(file, "utf8")).rejects.toThrow();
    complete();
    await vi.waitFor(async () => expect(JSON.parse(await readFile(file, "utf8"))).toMatchObject({ version: 2, items: [{ id: 99 }] }));
    expect(await (await route(context())).json()).toMatchObject({ source: "catalog", data: [{ id: 99 }] });
  });
});
