import { afterEach, describe, expect, it, vi } from "vitest";
import { handleRequest } from "./node-server";

function htmlResponse(body: string): Response {
  return new Response(body, {
    headers: { "content-type": "text/html; charset=utf-8" }
  });
}

describe("Node server adapter", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("routes video source API requests in the same source order as Pages Functions without EACG", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("agedm.io")) {
          return htmlResponse('<h5 class="card-title"><a href="http://www.agedm.io/detail/1">AGE Result</a></h5>');
        }
        if (url.includes("libvio.host")) {
          return htmlResponse(
            '<li><a class="stui-vodlist__thumb" href="/detail/3.html" title="Libvio Result" data-original="https://img.example.test/libvio.jpg"></a></li>'
          );
        }
        if (url.includes("enlienli.link")) {
          return htmlResponse('<a href="/vod/detail/id/2.html"><strong>Enlienli Result</strong></a>');
        }
        if (url.includes("yhdm.one")) {
          return htmlResponse(
            '<div id="search_list"><li><h6><a href="/vod/4.html" title="YHDM Result">YHDM Result</a></h6></li></div>'
          );
        }
        return htmlResponse("");
      })
    );

    const response = await handleRequest(new Request("http://dorigumi.test/api/video-sources?title=Test"));
    const body = (await response.json()) as { data: Array<{ sourceId: string }> };

    expect(response.status).toBe(200);
    expect(body.data.map((group) => group.sourceId)).toEqual(["age", "libvio", "enlienli", "huazi", "yhdm"]);
  });

  it("routes Libvio video proxy requests", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);

      if (url === "https://libvio.host/w/714893376-1-1.html") {
        return htmlResponse(`
          <script>
            var player_aaaa={"url":"https:\\/\\/v3.vbing.me\\/2026\\/fun\\/wistoria.mp4","from":"vr2","id":"714893376","nid":1}
          </script>
        `);
      }

      if (url === "https://v3.vbing.me/2026/fun/wistoria.mp4") {
        const headers = new Headers(init?.headers);
        expect(headers.get("referer")).toBe("https://libvio.host/w/714893376-1-1.html");
        return new Response("video-chunk", {
          status: 206,
          headers: {
            "content-range": "bytes 0-10/514866655",
            "content-type": "video/mp4"
          }
        });
      }

      return new Response("unexpected", { status: 500 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await handleRequest(
      new Request(
        "http://dorigumi.test/api/video-sources/proxy?sourceId=libvio&episodeUrl=https%3A%2F%2Flibvio.host%2Fw%2F714893376-1-1.html"
      )
    );

    expect(response.status).toBe(206);
    expect(response.headers.get("content-type")).toBe("video/mp4");
    expect(await response.text()).toBe("video-chunk");
  });

  it("routes invite-backed registration requests", async () => {
    const response = await handleRequest(
      new Request("http://dorigumi.test/api/auth/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          username: "valid_user",
          password: "password123",
          inviteCode: "1145141919810"
        })
      })
    );
    const body = (await response.json()) as { error: { message: string } };

    expect(response.status).toBe(400);
    expect(body.error.message).toBe("邀请码不正确");
  });

  it("routes admin invite code generation requests", async () => {
    const response = await handleRequest(
      new Request("http://dorigumi.test/api/auth/invite-codes", {
        method: "POST"
      })
    );
    const body = (await response.json()) as { error: { message: string } };

    expect(response.status).toBe(401);
    expect(body.error.message).toBe("请先登录");
  });
});
