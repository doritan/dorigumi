import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequestGet as proxyRoute } from "./proxy";

function proxyContext(request: Request): Parameters<typeof proxyRoute>[0] {
  return { request, env: {}, params: {} } as Parameters<typeof proxyRoute>[0];
}

describe("video source proxy route", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("proxies Libvio video bytes with the source page referer and range header", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);

      if (url === "https://libvio.host/w/714893376-1-1.html") {
        return new Response(
          `
            <script>
              var player_aaaa={"url":"https:\\/\\/v3.vbing.me\\/2026\\/fun\\/wistoria.mp4","from":"vr2","id":"714893376","nid":1}
            </script>
          `,
          { headers: { "content-type": "text/html; charset=utf-8" } }
        );
      }

      if (url === "https://v3.vbing.me/2026/fun/wistoria.mp4") {
        const headers = new Headers(init?.headers);
        expect(headers.get("referer")).toBe("https://libvio.host/w/714893376-1-1.html");
        expect(headers.get("range")).toBe("bytes=0-99");

        return new Response("video-chunk", {
          status: 206,
          headers: {
            "accept-ranges": "bytes",
            "content-length": "11",
            "content-range": "bytes 0-10/514866655",
            "content-type": "video/mp4"
          }
        });
      }

      return new Response("unexpected", { status: 500 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await proxyRoute(
      proxyContext(
        new Request(
          "https://dorigumi.test/api/video-sources/proxy?sourceId=libvio&episodeUrl=https%3A%2F%2Flibvio.host%2Fw%2F714893376-1-1.html",
          { headers: { range: "bytes=0-99" } }
        )
      )
    );

    expect(response.status).toBe(206);
    expect(response.headers.get("content-type")).toBe("video/mp4");
    expect(response.headers.get("content-range")).toBe("bytes 0-10/514866655");
    expect(response.headers.get("accept-ranges")).toBe("bytes");
    expect(await response.text()).toBe("video-chunk");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
