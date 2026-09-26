import { describe, expect, it } from "vitest";
import { assertDownloadEpisodeUrl, isPublicHttpsUrl } from "./videoDownloadResolver";

describe("download episode URL validation", () => {
  it("accepts AGE and DMBUS public episode pages", () => {
    expect(assertDownloadEpisodeUrl("age", "https://www.agedm.io/play/20060008/1/1"))
      .toBe("https://www.agedm.io/play/20060008/1/1");
    expect(assertDownloadEpisodeUrl("dmbus", "https://dmbus.cc/p/859-1-1.html"))
      .toBe("https://dmbus.cc/p/859-1-1.html");
  });

  it("rejects mismatched origins and non-episode paths", () => {
    expect(() => assertDownloadEpisodeUrl("dmbus", "https://dmbus.cc.evil.test/p/859-1-1.html")).toThrow();
    expect(() => assertDownloadEpisodeUrl("age", "https://www.agedm.io/my/account")).toThrow();
    expect(() => assertDownloadEpisodeUrl("age", "http://www.agedm.io/play/20060008/1/1")).toThrow();
  });

  it("blocks private network and non-HTTPS resource URLs", async () => {
    expect(await isPublicHttpsUrl("https://127.0.0.1/video.mp4")).toBe(false);
    expect(await isPublicHttpsUrl("https://192.168.1.1/video.mp4")).toBe(false);
    expect(await isPublicHttpsUrl("https://localhost/video.mp4")).toBe(false);
    expect(await isPublicHttpsUrl("http://8.8.8.8/video.mp4")).toBe(false);
  });
});
