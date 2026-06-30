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

  it("routes video source API requests in the same source order as Pages Functions", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("agedm.io")) {
          return htmlResponse('<h5 class="card-title"><a href="http://www.agedm.io/detail/1">AGE Result</a></h5>');
        }
        if (url.includes("enlienli.link")) {
          return htmlResponse('<a href="/vod/detail/id/2.html"><strong>Enlienli Result</strong></a>');
        }
        if (url.includes("yhdm.one")) {
          return htmlResponse(
            '<div id="search_list"><li><h6><a href="/vod/4.html" title="YHDM Result">YHDM Result</a></h6></li></div>'
          );
        }
        if (url.includes("eacg1.com")) {
          return htmlResponse('<h1><a href="/voddetails-3.html">EACG Result</a></h1>');
        }
        return htmlResponse("");
      })
    );

    const response = await handleRequest(new Request("http://dorigumi.test/api/video-sources?title=Test"));
    const body = (await response.json()) as { data: Array<{ sourceId: string }> };

    expect(response.status).toBe(200);
    expect(body.data.map((group) => group.sourceId)).toEqual(["age", "enlienli", "huazi", "yhdm", "eacg"]);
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
