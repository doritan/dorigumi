import { describe, expect, it } from "vitest";
import { parseBBCode } from "./parse";

describe("parseBBCode", () => {
  it("parses bold, quote, link, mask, and image tokens", () => {
    const nodes = parseBBCode("[quote][b]用户[/b]说[/quote][url=https://bgm.tv]链接[/url][mask]隐藏[/mask][img]https://x.test/a.png[/img]");

    expect(nodes).toEqual([
      { type: "text", text: "用户", marks: { quote: true, bold: true } },
      { type: "text", text: "说", marks: { quote: true } },
      { type: "text", text: "链接", marks: { link: "https://bgm.tv" } },
      { type: "text", text: "隐藏", marks: { mask: true } },
      { type: "image", src: "https://x.test/a.png" }
    ]);
  });

  it("keeps malformed tags as text", () => {
    expect(parseBBCode("[b]未闭合")).toEqual([{ type: "text", text: "[b]未闭合", marks: {} }]);
  });

  it("parses Bangumi smile text", () => {
    expect(parseBBCode("好看(bgm35)")).toEqual([
      { type: "text", text: "好看", marks: {} },
      { type: "smile", code: "bgm35" }
    ]);
  });

  it("parses user, size, and photo tokens", () => {
    expect(parseBBCode("[user=alice]Alice[/user][size=30]big[/size][size=8]small[/size][photo]https://x.test/a.jpg[/photo]")).toEqual([
      { type: "text", text: "Alice", marks: { link: "https://bangumi.tv/user/alice" } },
      { type: "text", text: "big", marks: { size: 22 } },
      { type: "text", text: "small", marks: { size: 10 } },
      { type: "image", src: "https://x.test/a.jpg" }
    ]);
  });

  it("keeps non-http image and photo content as text", () => {
    expect(parseBBCode("[img]javascript:alert(1)[/img][photo]data:image/png;base64,xxx[/photo]")).toEqual([
      { type: "text", text: "[img]javascript:alert(1)[/img]", marks: {} },
      { type: "text", text: "[photo]data:image/png;base64,xxx[/photo]", marks: {} }
    ]);
  });

  it("ignores malformed size values", () => {
    expect(parseBBCode("[size=12abc]bad[/size]")).toEqual([{ type: "text", text: "bad", marks: {} }]);
  });
});
