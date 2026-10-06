// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequestPost } from "./image-search";
import { MAX_IMAGE_SEARCH_BYTES, MAX_IMAGE_SEARCH_REQUEST_BYTES } from "../../src/types/imageSearch";
import type { ImageSearchResult } from "../../src/types/imageSearch";

const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x80, 0x00, 0xff, 0xd9]);
const workName = "プラスティック・メモリーズ";

function request(file = new File([jpegBytes], "sample.jpg", { type: "image/jpeg" })): Request {
  const form = new FormData();
  form.set("file", file);
  return new Request("http://dorigumi.test/api/image-search", { method: "POST", body: form });
}

function run(input = request()): Promise<Response> {
  return onRequestPost({ request: input, env: {}, params: {} } as Parameters<typeof onRequestPost>[0]) as Promise<Response>;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}

async function read(response: Response): Promise<{ data: ImageSearchResult; error: { code: string; message: string } }> {
  return await response.json() as { data: ImageSearchResult; error: { code: string; message: string } };
}

function mockServices(options: { quota?: boolean; forbidden?: boolean; noFaces?: boolean; noChinese?: boolean; aliases?: boolean; sameName?: boolean; seasons?: boolean; bangumiDown?: boolean } = {}) {
  return vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/v1/model/list")) return json({ code: 0, data: [
      { id: "disabled", enabled: false, default: true },
      { id: "current-enabled-model", enabled: true, default: false }
    ] });
    if (url.endsWith("/v1/search")) {
      const form = init!.body as FormData;
      expect(form.get("model")).toBe("current-enabled-model");
      expect(form.get("is_multi")).toBe("1");
      expect(new Uint8Array(await (form.get("file") as File).arrayBuffer())).toEqual(jpegBytes);
      if (options.quota) return json({ code: 17728 });
      if (options.forbidden) return json({ code: 17704 }, 403);
      return json({ code: 0, data: options.noFaces ? [] : [
        { not_confident: Boolean(options.seasons), character: [{ work: workName, character: "アイラ" }] },
        { not_confident: false, character: [{ work: workName, character: "アイラ" }] }
      ] });
    }
    if (url.includes("/v0/search/subjects")) {
      expect(JSON.parse(String(init!.body))).toEqual({ keyword: workName, filter: { type: [2] } });
      if (options.bangumiDown) return json({}, 503);
      return json({ total: options.seasons ? 2 : 1, data: [
        { id: 114685, type: 2 }, ...(options.seasons ? [{ id: 114686, type: 2 }] : [])
      ] });
    }
    if (/\/v0\/subjects\/\d+\/characters$/.test(url)) return json([
      { id: 29362, name: options.aliases ? "别名角色" : "アイラ" },
      ...(options.sameName ? [{ id: 999, name: "アイラ" }] : [])
    ]);
    if (url.includes("/v0/subjects/")) {
      const id = Number(url.split("/").at(-1));
      return json({ id, type: 2, name: workName, name_cn: options.noChinese ? "" : "可塑性记忆", platform: "TV", date: "2015-04-04", eps: 13 });
    }
    if (url.includes("/v0/characters/")) return json({
      id: Number(url.split("/").at(-1)), name: options.aliases ? "别名角色" : "アイラ",
      infobox: [
        ...(options.noChinese ? [] : [{ key: "简体中文名", value: "艾拉" }]),
        { key: "别名", value: [{ k: "纯假名", v: "アイラ" }] }
      ]
    });
    throw new Error(`Unexpected request: ${url}`);
  }));
}

describe("image-search API", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uploads original binary bytes with the current model and reads Chinese work and character names", async () => {
    mockServices();
    const response = await run();
    const payload = await read(response);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(payload.data.works).toHaveLength(1);
    expect(payload.data.works[0].characterNames).toEqual(["アイラ"]);
    expect(payload.data.works[0].subjects[0]).toMatchObject({
      id: 114685, nameCn: "可塑性记忆", url: "https://bgm.tv/subject/114685",
      characters: [{ originalName: "アイラ", nameCn: "艾拉", id: 29362, url: "https://bgm.tv/character/29362" }]
    });
  });

  it("resolves a character alias inside its subject", async () => {
    mockServices({ aliases: true });
    const payload = await read(await run());
    expect(payload.data.works[0].subjects[0].characters[0].nameCn).toBe("艾拉");
  });

  it("leaves missing Chinese names explicit instead of translating", async () => {
    mockServices({ noChinese: true });
    const payload = await read(await run());
    expect(payload.data.works[0].subjects[0].nameCn).toBeNull();
    expect(payload.data.works[0].subjects[0].characters[0].nameCn).toBeNull();
  });

  it("does not guess between two same-name characters", async () => {
    mockServices({ sameName: true });
    const payload = await read(await run());
    expect(payload.data.works[0].subjects[0].characters[0]).toMatchObject({ id: null, nameCn: null });
  });

  it("preserves candidate seasons and uncertainty", async () => {
    mockServices({ seasons: true });
    const payload = await read(await run());
    expect(payload.data.works[0].notConfident).toBe(true);
    expect(payload.data.works[0].subjects.map((subject: { id: number }) => subject.id)).toEqual([114685, 114686]);
  });

  it("reports the actual AnimeTrace usage limit without retrying", async () => {
    mockServices({ quota: true });
    const response = await run();
    expect(response.status).toBe(429);
    expect((await read(response)).error.code).toBe("usage_limit");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("does not describe a 403 as a quota error", async () => {
    mockServices({ forbidden: true });
    const response = await run();
    expect(response.status).toBe(502);
    const payload = await read(response);
    expect(payload.error.code).toBe("service_unavailable");
    expect(payload.error.message).not.toContain("上限");
  });

  it("keeps recognized work when Bangumi cannot be reached", async () => {
    mockServices({ bangumiDown: true });
    const response = await run();
    expect((await read(response)).data.works[0]).toMatchObject({ name: workName, subjects: [], matchStatus: "unavailable" });
  });

  it("returns an honest empty result when no characters were detected", async () => {
    mockServices({ noFaces: true });
    expect((await read(await run())).data.works).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    [new File(["html"], "not-image.jpg", { type: "image/jpeg" }), 400],
    [new File([jpegBytes], "sample.webp", { type: "image/webp" }), 400],
    [new File([], "empty.png", { type: "image/png" }), 400],
    [new File([new Uint8Array(MAX_IMAGE_SEARCH_BYTES + 1)], "big.jpg", { type: "image/jpeg" }), 413],
    [new File([new Uint8Array(MAX_IMAGE_SEARCH_REQUEST_BYTES + 1)], "huge.jpg", { type: "image/jpeg" }), 413]
  ])("rejects invalid or oversized uploads before contacting providers", async (file, status) => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    expect((await run(request(file))).status).toBe(status);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
