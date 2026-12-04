import { describe, expect, it } from "vitest";
import { bangumiImageUrl } from "./imageUrl";

describe("Bangumi image sizes", () => {
  const cover = "https://lain.bgm.tv/pic/cover/l/17/c7/554779_oPitO.jpg?v=1";

  it("uses a thumbnail for cards and preserves the detail image", () => {
    const card = new URL(bangumiImageUrl(cover, "card"), "https://dorigumi.test");
    const detail = new URL(bangumiImageUrl(cover), "https://dorigumi.test");
    expect(card.searchParams.get("path")).toBe("/r/400/pic/cover/l/17/c7/554779_oPitO.jpg?v=1");
    expect(detail.searchParams.get("path")).toBe("/pic/cover/l/17/c7/554779_oPitO.jpg?v=1");
  });

  it("leaves other hosts, character images and existing thumbnails unchanged", () => {
    expect(bangumiImageUrl("https://other.test/pic/cover/l/a.jpg", "card")).toBe("https://other.test/pic/cover/l/a.jpg");
    for (const path of ["/pic/crt/l/a.jpg", "/pic/cover/c/a.jpg", "/r/400/pic/cover/l/a.jpg"]) {
      expect(new URL(bangumiImageUrl(path, "card"), "https://dorigumi.test").searchParams.get("path")).toBe(path);
    }
    expect(bangumiImageUrl(null, "card")).toBe("");
  });
});
