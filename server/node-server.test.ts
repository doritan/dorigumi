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

  it("routes video source API requests in the same source order as Pages Functions without removed sources", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("agedm.io")) {
          return htmlResponse('<h5 class="card-title"><a href="http://www.agedm.io/detail/1">AGE Result</a></h5>');
        }
        if (url.includes("yhdm.one")) {
          return htmlResponse(
            '<div id="search_list"><li><h6><a href="/vod/4.html" title="YHDM Result">YHDM Result</a></h6></li></div>'
          );
        }
        if (url.includes("sotvla.cc")) {
          return htmlResponse('<article class="search-result-item"><a href="/detail.php?api_id=1&amp;vod_id=5" class="sr-title">SOTVLA Result</a></article>');
        }
        if (url.includes("moonci.com")) {
          return htmlResponse('<ul class="hl-one-list"><li class="hl-list-item"><div class="hl-item-title"><a href="/anime/1.html">MoonCI Result</a></div></li></ul>');
        }
        return htmlResponse("");
      })
    );

    const response = await handleRequest(new Request("http://dorigumi.test/api/video-sources?title=Test"));
    const body = (await response.json()) as { data: Array<{ sourceId: string }> };

    expect(response.status).toBe(200);
    expect(body.data.map((group) => group.sourceId)).toEqual(["age", "dmbus", "yhdm", "sotvla", "moonci"]);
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

  it("routes progressive video source requests to only the requested source", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        expect(url).toContain("agedm.io");
        expect(url).not.toContain("dmbus.cc");
        expect(url).not.toContain("yhdm.one");
        expect(url).not.toContain("sotvla.cc");
        return htmlResponse('<h5 class="card-title"><a href="http://www.agedm.io/detail/1">AGE Result</a></h5>');
      })
    );

    const response = await handleRequest(new Request("http://dorigumi.test/api/video-sources?title=Test&sourceId=age"));
    const body = (await response.json()) as { data: Array<{ sourceId: string }> };

    expect(response.status).toBe(200);
    expect(body.data.map((group) => group.sourceId)).toEqual(["age"]);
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
