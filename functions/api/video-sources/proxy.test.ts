import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequestGet as proxyRoute } from "./proxy";

function proxyContext(request: Request): Parameters<typeof proxyRoute>[0] {
  return { request, env: {}, params: {} } as Parameters<typeof proxyRoute>[0];
}

describe("video source proxy route", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("rejects proxy requests for removed Libvio streams", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await proxyRoute(
      proxyContext(
        new Request(
          "https://dorigumi.test/api/video-sources/proxy?sourceId=libvio&episodeUrl=https%3A%2F%2Flibvio.host%2Fw%2F4381-2-2.html"
        )
      )
    );

    const body = (await response.json()) as { error: { message: string } };

    expect(response.status).toBe(502);
    expect(body.error.message).toBe("Video stream failed to load. Please try again later.");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
