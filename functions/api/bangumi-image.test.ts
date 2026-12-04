import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequestGet } from "./bangumi-image";

function request(path: string) {
  return onRequestGet({ request: new Request(`https://dorigumi.test/api/bangumi-image?${new URLSearchParams({ path })}`) } as Parameters<typeof onRequestGet>[0]);
}

afterEach(() => vi.unstubAllGlobals());

describe("Bangumi image proxy", () => {
  it("proxies the 400px thumbnail with image cache headers", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/jpeg" } }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await request("/r/400/pic/cover/l/17/c7/554779_oPitO.jpg");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("max-age=86400");
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(String(fetchMock.mock.calls[0][0])).toBe("https://lain.bgm.tv/r/400/pic/cover/l/17/c7/554779_oPitO.jpg");
    expect((await response.arrayBuffer()).byteLength).toBe(3);
  });

  it.each(["//other.test/r/400/pic/cover/l/a.jpg", "/r/400/private", "/r/400/pic/cover/l/../../../../private", "/r/99999/pic/cover/l/a.jpg"])("rejects paths outside the allowed image routes: %s", async (path) => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect((await request(path)).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
