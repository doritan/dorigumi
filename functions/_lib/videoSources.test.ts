import { describe, expect, it, vi } from "vitest";
import {
  parseAgeEpisodes,
  parseAgeSearchResults,
  parseEnlienliEpisodes,
  parseEnlienliPlayback,
  parseEnlienliSearchResults,
  parseHuaziEpisodes,
  parseHuaziPlayback,
  parseHuaziSearchResults,
  parseSotvlaEpisodes,
  resolveSotvlaPlayback,
  parseSotvlaSearchResults,
  parseYhdmEpisodes,
  parseYhdmPlaybackData,
  parseYhdmSearchResults,
  loadVideoEpisodes,
  resolveVideoEpisode,
  proxyVideoEpisode,
  proxyVideoResource,
  resolveYhdmPlayback,
  searchVideoSources
} from "./videoSources";

function testTsSegment(): Uint8Array {
  const segment = new Uint8Array(188 * 3);
  segment[0] = 0x47;
  segment[188] = 0x47;
  segment[376] = 0x47;
  return segment;
}

function testPngWrappedMedia(payload: Uint8Array): Uint8Array {
  const png = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x04, 0x00, 0x00, 0x00, 0xb5, 0x1c, 0x0c,
    0x02, 0x00, 0x00, 0x00, 0x0b, 0x49, 0x44, 0x41,
    0x54, 0x78, 0x9c, 0x63, 0xfa, 0xcf, 0x00, 0x00,
    0x02, 0x07, 0x01, 0x02, 0x9a, 0x1c, 0x31, 0x71,
    0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
    0xae, 0x42, 0x60, 0x82
  ]);
  const wrapped = new Uint8Array(png.length + payload.length);
  wrapped.set(png, 0);
  wrapped.set(payload, png.length);
  return wrapped;
}

function testArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

describe("videoSources", () => {
  it("parses AGE search results and grouped episode links", () => {
    const searchHtml = `
      <h5 class="card-title"><a href="http://www.agedm.io/detail/20260078">杖与剑的魔剑谭 第二季</a></h5>
      <div class="video_detail_info"><span>播放状态：</span>连载</div>
      <h5 class="card-title"><a href="http://www.agedm.io/detail/20240119">杖与剑的魔剑谭</a></h5>
    `;
    const detailHtml = `
      <li class="nav-item"><button data-bs-target="#playlist-source-ffm3u8">非凡</button></li>
      <div class="tab-pane" id="playlist-source-ffm3u8">
        <ul class="video_detail_episode">
          <li><a href="/play/20260078/2/2" class="video_detail_spisode_link">第1集</a></li>
          <li><a href="/play/20260078/2/3" class="video_detail_spisode_link">第2集</a></li>
        </ul>
      </div>
    `;

    expect(parseAgeSearchResults(searchHtml)).toEqual([
      expect.objectContaining({
        title: "杖与剑的魔剑谭 第二季",
        detailUrl: "https://www.agedm.io/detail/20260078"
      }),
      expect.objectContaining({
        title: "杖与剑的魔剑谭",
        detailUrl: "https://www.agedm.io/detail/20240119"
      })
    ]);
    expect(parseAgeEpisodes(detailHtml)).toEqual([
      expect.objectContaining({
        title: "第1集",
        sort: 1,
        url: "https://www.agedm.io/play/20260078/2/2",
        lineName: "非凡"
      }),
      expect.objectContaining({
        title: "第2集",
        sort: 2,
        url: "https://www.agedm.io/play/20260078/2/3",
        lineName: "非凡"
      })
    ]);
  });

  it("does not expose the removed EACG source in video source search", async () => {
    const requestedUrls: string[] = [];
    const fetcher = async (url: RequestInfo | URL) => {
      const requestedUrl = String(url);
      requestedUrls.push(requestedUrl);
      return new Response("", { status: 200 });
    };

    const groups = await searchVideoSources("齐木楠雄的灾难第二季", fetcher as typeof fetch);

    expect(groups.map((group) => group.sourceId)).toEqual(["age", "enlienli", "huazi", "yhdm", "sotvla"]);
    expect(requestedUrls.some((url) => url.includes("eacg1.com"))).toBe(false);
    expect(requestedUrls.some((url) => url.includes("r.jina.ai"))).toBe(false);
  });

  it("rejects removed EACG source episode and playback requests", async () => {
    const removedSourceId = "eacg" as unknown as Parameters<typeof loadVideoEpisodes>[0];
    const fetcher = async (url: RequestInfo | URL) => {
      return new Response(String(url), { status: 200 });
    };

    await expect(loadVideoEpisodes(removedSourceId, "https://eacg1.com/voddetails-151.html", fetcher as typeof fetch)).rejects.toThrow(
      "Unknown video source"
    );
    await expect(resolveVideoEpisode(removedSourceId, "https://eacg1.com/Comicplay/151-1-1.html", fetcher as typeof fetch)).rejects.toThrow(
      "Unknown video source"
    );
  });

  it("parses Enlienli search results, episodes, and direct player URLs", () => {
    const searchHtml = `
      <a href="/vod/detail/id/373029.html">
        <img alt="杖与剑的魔剑谭第二季" src="https://pps.vodfeiss.com/cover.jpg">
      </a>
      <a href="/vod/detail/id/373029.html"><strong>杖与剑的魔剑谭第二季</strong></a>
      <a href="/vod/detail/id/250697.html"><strong>杖与剑的魔剑谭</strong></a>
    `;
    const detailHtml = `
      <a class="module-tab-item tab-item" href="/vod/play/id/373029/sid/1/nid/1.html"><span>高清线路2</span><small>13</small></a>
      <div class="module-play-list-content module-play-list-base">
        <a class="module-play-list-link" href="/vod/play/id/373029/sid/1/nid/1.html" title="播放杖与剑的魔剑谭第二季第01集"><span>第01集</span></a>
        <a class="module-play-list-link" href="/vod/play/id/373029/sid/1/nid/2.html" title="播放杖与剑的魔剑谭第二季第02集"><span>第02集</span></a>
      </div>
    `;
    const playbackHtml = `
      <script type="text/javascript">
        var player_aaaa={"flag":"play","url":"https:\\/\\/v.lzcdn27.com\\/20260405\\/8220_250cf3bb\\/index.m3u8","from":"lzm3u8"};
      </script>
    `;

    expect(parseEnlienliSearchResults(searchHtml)).toEqual([
      expect.objectContaining({
        sourceId: "enlienli",
        sourceLabel: "Enlienli",
        title: "杖与剑的魔剑谭第二季",
        detailUrl: "https://enlienli.link/vod/detail/id/373029.html",
        cover: "https://pps.vodfeiss.com/cover.jpg"
      }),
      expect.objectContaining({
        title: "杖与剑的魔剑谭",
        detailUrl: "https://enlienli.link/vod/detail/id/250697.html"
      })
    ]);
    expect(parseEnlienliEpisodes(detailHtml)).toEqual([
      expect.objectContaining({
        title: "第01集",
        sort: 1,
        sourceOrder: 1,
        url: "https://enlienli.link/vod/play/id/373029/sid/1/nid/1.html"
      }),
      expect.objectContaining({
        title: "第02集",
        sort: 2,
        sourceOrder: 1,
        url: "https://enlienli.link/vod/play/id/373029/sid/1/nid/2.html"
      })
    ]);
    expect(parseEnlienliPlayback(playbackHtml, "https://enlienli.link/vod/play/id/373029/sid/1/nid/1.html")).toEqual(
      expect.objectContaining({
        kind: "video",
        videoUrl: "https://v.lzcdn27.com/20260405/8220_250cf3bb/index.m3u8"
      })
    );
  });

  it("keeps Enlienli titles when action links share the same detail URL", () => {
    const searchHtml = `
      <a href="/vod/detail/id/373030.html" class="module-card-item-poster">
        <div class="module-item-note">更新至第13集</div>
        <img class="lazy lazyload" data-original="https://img.example.test/cover.jpg" src="/template/mxpro/mxtheme/images/load.gif">
      </a>
      <a href="/vod/detail/id/373030.html"><strong>杖与剑的魔剑谭 第二季</strong></a>
      <a href="/vod/detail/id/373030.html" class="play-btn icon-btn"><span>播放</span></a>
      <a href="/vod/detail/id/373030.html" class="play-btn-o"><span>详情</span></a>
    `;

    expect(parseEnlienliSearchResults(searchHtml)).toEqual([
      expect.objectContaining({
        title: "杖与剑的魔剑谭 第二季",
        detailUrl: "https://enlienli.link/vod/detail/id/373030.html",
        cover: "https://img.example.test/cover.jpg"
      })
    ]);
  });

  it("proxies HLS manifests and rewrites playlist resources through same-origin URLs", async () => {
    const requestedUrls: string[] = [];
    const requestedRanges: Array<string | null> = [];
    const fetcher = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const requestedUrl = String(url);
      requestedUrls.push(requestedUrl);

      if (requestedUrl === "https://enlienli.link/vod/play/id/373029/sid/1/nid/1.html") {
        return new Response(
          '<script>var player_aaaa={"url":"https:\\/\\/cdn.example.test\\/hls\\/index.m3u8","from":"lzm3u8"};</script>',
          { headers: { "content-type": "text/html; charset=utf-8" } }
        );
      }

      if (requestedUrl === "https://cdn.example.test/hls/index.m3u8") {
        return new Response(
          [
            "#EXTM3U",
            '#EXT-X-KEY:METHOD=AES-128,URI="key.key"',
            "#EXTINF:10,",
            "segment0.ts",
            "#EXTINF:10,",
            "https://media.example.test/hls/segment1.ts"
          ].join("\n"),
          { headers: { "content-type": "application/vnd.apple.mpegurl" } }
        );
      }

      if (requestedUrl === "https://cdn.example.test/hls/segment0.ts") {
        requestedRanges.push(new Headers(init?.headers).get("range"));
        return new Response("segment", {
          headers: {
            "content-length": "7",
            "content-type": "video/mp2t"
          }
        });
      }

      if (requestedUrl === "https://media.example.test/hls/segment1.ts") {
        return new Response("remote-segment", {
          headers: {
            "content-length": "14",
            "content-type": "video/mp2t"
          }
        });
      }

      throw new Error(`Unexpected request: ${requestedUrl}`);
    });

    const manifestResponse = await proxyVideoEpisode(
      "enlienli",
      "https://enlienli.link/vod/play/id/373029/sid/1/nid/1.html",
      new Headers(),
      fetcher as typeof fetch
    );
    const manifest = await manifestResponse.text();
    const resourceMatches = Array.from(manifest.matchAll(/\/api\/video-sources\/proxy\?[^"\n]+/g)).map((match) => match[0]);

    expect(manifestResponse.headers.get("content-type")).toContain("application/vnd.apple.mpegurl");
    expect(resourceMatches).toHaveLength(3);
    expect(manifest).not.toContain("\nsegment0.ts");
    expect(manifest).not.toContain('URI="key.key"');

    const segmentUrl = new URL(resourceMatches.find((url) => url.includes("segment0.ts")) ?? "", "https://dorigumi.test");
    const segmentResponse = await proxyVideoResource(
      "enlienli",
      segmentUrl.searchParams.get("sessionId") ?? "",
      segmentUrl.searchParams.get("resourceUrl") ?? "",
      new Headers({ range: "bytes=0-3" }),
      fetcher as typeof fetch
    );

    expect(await segmentResponse.text()).toBe("segment");
    expect(segmentResponse.headers.get("content-type")).toBe("video/mp2t");
    expect(requestedRanges).toEqual(["bytes=0-3"]);

    const remoteSegmentUrl = new URL(resourceMatches.find((url) => url.includes("media.example.test")) ?? "", "https://dorigumi.test");
    await expect(
      proxyVideoResource(
        "enlienli",
        remoteSegmentUrl.searchParams.get("sessionId") ?? "",
        remoteSegmentUrl.searchParams.get("resourceUrl") ?? "",
        new Headers(),
        fetcher as typeof fetch
      )
    ).resolves.toEqual(expect.objectContaining({ status: 200 }));

    expect(requestedUrls).toContain("https://enlienli.link/vod/play/id/373029/sid/1/nid/1.html");
    expect(requestedUrls).toContain("https://cdn.example.test/hls/index.m3u8");
    expect(requestedUrls).toContain("https://cdn.example.test/hls/segment0.ts");
    expect(requestedUrls).toContain("https://media.example.test/hls/segment1.ts");
  });

  it("unwraps SOTVLA PNG-wrapped TS resources for desktop HLS playback", async () => {
    const tsSegment = testTsSegment();
    const requestedUrls: string[] = [];
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      const requestedUrl = String(url);
      requestedUrls.push(requestedUrl);

      if (requestedUrl === "https://www.sotvla.cc/play.php?api_id=1&vod_id=66253&src=0&ep=0") {
        return new Response(
          '<iframe id="play-player-iframe" src="https://ppl.sotvla6.cc/?url=&amp;url=https%3A%2F%2Fwww.iqiyi.com%2Fv_test.html"></iframe>',
          { status: 200 }
        );
      }

      if (requestedUrl === "https://ppl.sotvla6.cc/?url=&url=https%3A%2F%2Fwww.iqiyi.com%2Fv_test.html") {
        return new Response('<script>const playerConfig = { apiToken: "public-player-token" };</script>', {
          status: 200
        });
      }

      if (requestedUrl === "https://ppl.sotvla6.cc/api/resolve.php?token=public-player-token") {
        return new Response(JSON.stringify({ code: 200, type: "m3u8", url: "https://png.ruyijx.com/m3u8/test.m3u8" }), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }

      if (requestedUrl === "https://png.ruyijx.com/m3u8/test.m3u8") {
        return new Response(
          ["#EXTM3U", "#EXT-X-TARGETDURATION:10", "#EXTINF:6,", "https://static.yximgs.com/udata/pkg/test.png"].join("\n"),
          { status: 200, headers: { "content-type": "application/vnd.apple.mpegurl" } }
        );
      }

      if (requestedUrl === "https://static.yximgs.com/udata/pkg/test.png") {
        return new Response(testArrayBuffer(testPngWrappedMedia(tsSegment)), {
          status: 200,
          headers: { "content-length": String(tsSegment.length + 68), "content-type": "image/png" }
        });
      }

      throw new Error(`Unexpected request: ${requestedUrl}`);
    });

    const manifestResponse = await proxyVideoEpisode(
      "sotvla",
      "https://www.sotvla.cc/play.php?api_id=1&vod_id=66253&src=0&ep=0",
      new Headers(),
      fetcher as typeof fetch
    );
    const manifest = await manifestResponse.text();
    const resourceMatch = manifest.match(/\/api\/video-sources\/proxy\?[^"\n]+/);
    expect(resourceMatch).not.toBeNull();

    const resourceUrl = new URL(resourceMatch?.[0] ?? "", "https://dorigumi.test");
    const segmentResponse = await proxyVideoResource(
      "sotvla",
      resourceUrl.searchParams.get("sessionId") ?? "",
      resourceUrl.searchParams.get("resourceUrl") ?? "",
      new Headers(),
      fetcher as typeof fetch
    );
    const body = new Uint8Array(await segmentResponse.arrayBuffer());

    expect(segmentResponse.headers.get("content-type")).toBe("video/mp2t");
    expect(segmentResponse.headers.get("content-length")).toBe(String(tsSegment.length));
    expect(body).toEqual(tsSegment);
    expect(requestedUrls).toContain("https://static.yximgs.com/udata/pkg/test.png");
  });

  it("unwraps Enlienli PNG-wrapped TS resources for desktop HLS playback", async () => {
    const tsSegment = testTsSegment();
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      const requestedUrl = String(url);

      if (requestedUrl === "https://enlienli.link/vod/play/id/353401/sid/8/nid/1.html") {
        return new Response(
          '<script>var player_aaaa={"url":"https:\\/\\/qp.omofun111.top\\/m3u8\\/1777803924.m3u8","from":"lzm3u8"};</script>',
          { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }
        );
      }

      if (requestedUrl === "https://qp.omofun111.top/m3u8/1777803924.m3u8") {
        return new Response(
          ["#EXTM3U", "#EXT-X-VERSION:3", "#EXTINF:4.629622,", "https://ali-ec.static.yximgs.com/bs2/imageGameZone/image/test.png"].join("\n"),
          { status: 200, headers: { "content-type": "application/vnd.apple.mpegurl" } }
        );
      }

      if (requestedUrl === "https://ali-ec.static.yximgs.com/bs2/imageGameZone/image/test.png") {
        return new Response(testArrayBuffer(testPngWrappedMedia(tsSegment)), {
          status: 200,
          headers: { "content-length": String(tsSegment.length + 68), "content-type": "image/png" }
        });
      }

      throw new Error(`Unexpected request: ${requestedUrl}`);
    });

    const manifestResponse = await proxyVideoEpisode(
      "enlienli",
      "https://enlienli.link/vod/play/id/353401/sid/8/nid/1.html",
      new Headers(),
      fetcher as typeof fetch
    );
    const manifest = await manifestResponse.text();
    const resourceMatch = manifest.match(/\/api\/video-sources\/proxy\?[^"\n]+/);
    expect(resourceMatch).not.toBeNull();

    const resourceUrl = new URL(resourceMatch?.[0] ?? "", "https://dorigumi.test");
    const segmentResponse = await proxyVideoResource(
      "enlienli",
      resourceUrl.searchParams.get("sessionId") ?? "",
      resourceUrl.searchParams.get("resourceUrl") ?? "",
      new Headers(),
      fetcher as typeof fetch
    );
    const body = new Uint8Array(await segmentResponse.arrayBuffer());

    expect(segmentResponse.headers.get("content-type")).toBe("video/mp2t");
    expect(segmentResponse.headers.get("content-length")).toBe(String(tsSegment.length));
    expect(body).toEqual(tsSegment);
  });

  it("parses Huazi API search, episode, and playback payloads", () => {
    const searchPayload = {
      list: [
        {
          id: 1201,
          name: "孤独摇滚！",
          poster: "/storage/poster.jpg",
          remark: "全12集"
        },
        {
          id: 9999,
          name: "孤独的美食家",
          poster: "/storage/unrelated.jpg",
          remark: "无关结果"
        }
      ]
    };
    const detailPayload = {
      detail: {
        vod_id: 1201,
        play_sources: [
          {
            code: "main",
            name: "主线路",
            episodes: [{ name: "第01集" }, { name: "第02集" }]
          }
        ]
      }
    };
    const playbackPayload = {
      play_url: "https://cdn.example.test/video/index.m3u8",
      play_type: "m3u8",
      headers: {
        Referer: "https://www.huazidm.com/"
      },
      referrer: "https://www.huazidm.com/"
    };

    expect(parseHuaziSearchResults(searchPayload)).toEqual([
      expect.objectContaining({
        sourceId: "huazi",
        sourceLabel: "花子动漫",
        title: "孤独摇滚！",
        detailUrl: "https://www.huazidm.com/v/1201",
        cover: "https://www.huazidm.com/storage/poster.jpg",
        description: "全12集"
      })
    ]);
    expect(parseHuaziEpisodes(detailPayload)).toEqual([
      expect.objectContaining({
        title: "第01集",
        sort: 1,
        sourceOrder: 1,
        lineName: "主线路",
        url: "https://www.huazidm.com/w/1201#s=1&ep=1"
      }),
      expect.objectContaining({
        title: "第02集",
        sort: 2,
        sourceOrder: 1,
        lineName: "主线路",
        url: "https://www.huazidm.com/w/1201#s=1&ep=2"
      })
    ]);
    expect(parseHuaziPlayback(playbackPayload, "https://www.huazidm.com/w/1201#s=1&ep=1")).toEqual(
      expect.objectContaining({
        kind: "video",
        videoUrl: "https://cdn.example.test/video/index.m3u8",
        headers: {
          Referer: "https://www.huazidm.com/"
        }
      })
    );
  });

  it("prefers Huazi CTR episodes over the Q line for browser-compatible playback", () => {
    const detailPayload = {
      detail: {
        vod_id: 3298,
        play_sources: [
          {
            code: "q",
            name: "Q线",
            episodes: [{ name: "第1集" }]
          },
          {
            code: "ctr",
            name: "花子动漫ctr",
            episodes: [{ name: "第01集" }]
          }
        ]
      }
    };

    expect(parseHuaziEpisodes(detailPayload).slice(0, 2)).toEqual([
      expect.objectContaining({
        sort: 1,
        sourceOrder: 2,
        lineName: "花子动漫ctr",
        url: "https://www.huazidm.com/w/3298#s=2&ep=1"
      }),
      expect.objectContaining({
        sort: 1,
        sourceOrder: 1,
        lineName: "Q线",
        url: "https://www.huazidm.com/w/3298#s=1&ep=1"
      })
    ]);
  });

  it("parses YHDM search results, episodes, and direct video playback", async () => {
    const searchHtml = `
      <div id="search_list">
        <ul class="list-unstyled">
          <li>
            <a href="/vod/2025004257.html" target="_self">
              <img width="90" height="120" class="float-left mr-3" src="/cover2/2025004257.jpg" alt="非人哉 第三季"/>
            </a>
            <h6>
              <a href="/vod/2025004257.html" target="_self" title="非人哉 第三季" class="font-2 font-weight-bolder text-truncate">非人哉 第三季</a>
            </h6>
            <div class="small text-truncate"> 别名：Non-Human </div>
            <div class="small"> 年份：2025 </div>
          </li>
        </ul>
      </div>
    `;
    const detailHtml = `
      <a href="/vod-play/2025004257/ep2.html">第02集</a>
      <a href="/vod-play/2025004257/ep1.html">第01集</a>
    `;
    const playbackPayload = {
      video_plays: [
        {
          play_data: "https://cdn.example.test/20250722/index.m3u8",
          src_site: "ikzy"
        }
      ],
      html_content: "<a href='/_player_x_/https://cdn.example.test/20250722/index.m3u8'>IK</a>"
    };
    const requestedUrls: string[] = [];
    const fetcher = async (url: RequestInfo | URL) => {
      requestedUrls.push(String(url));
      return new Response(JSON.stringify(playbackPayload), { status: 200 });
    };

    expect(parseYhdmSearchResults(searchHtml)).toEqual([
      expect.objectContaining({
        sourceId: "yhdm",
        sourceLabel: "樱花动漫",
        title: "非人哉 第三季",
        detailUrl: "https://yhdm.one/vod/2025004257.html",
        cover: "https://yhdm.one/cover2/2025004257.jpg",
        description: "别名：Non-Human · 年份：2025"
      })
    ]);
    expect(parseYhdmEpisodes(detailHtml)).toEqual([
      expect.objectContaining({
        title: "第02集",
        sort: 2,
        url: "https://yhdm.one/vod-play/2025004257/ep2.html"
      }),
      expect.objectContaining({
        title: "第01集",
        sort: 1,
        url: "https://yhdm.one/vod-play/2025004257/ep1.html"
      })
    ]);
    expect(parseYhdmPlaybackData(playbackPayload, "https://yhdm.one/vod-play/2025004257/ep1.html")).toEqual(
      expect.objectContaining({
        kind: "video",
        pageUrl: "https://yhdm.one/vod-play/2025004257/ep1.html",
        videoUrl: "https://cdn.example.test/20250722/index.m3u8"
      })
    );
    await expect(
      resolveYhdmPlayback("https://yhdm.one/vod-play/2025004257/ep1.html", fetcher as typeof fetch)
    ).resolves.toEqual(
      expect.objectContaining({
        kind: "video",
        videoUrl: "https://cdn.example.test/20250722/index.m3u8"
      })
    );
    expect(requestedUrls).toEqual(["https://yhdm.one/_get_plays/2025004257/ep1"]);
  });

  it("parses SOTVLA search results, episodes, and direct HLS playback", async () => {
    const searchHtml = `
      <article class="search-result-item">
        <a href="/detail.php?api_id=1&amp;vod_id=66253" class="sr-poster">
          <img class="sotv-poster-img" src="https://img.example.test/poster.jpg" alt="">
        </a>
        <div class="sr-main">
          <a href="/detail.php?api_id=1&amp;vod_id=66253" class="sr-title">狂飙</a>
          <div class="sr-line sr-source-line">
            <span class="sr-label sr-label-accent">播放源：</span>
            <span class="sr-value">无广告资源</span>
          </div>
        </div>
      </article>
    `;
    const detailHtml = `
      <div class="play-source-tabs">
        <button type="button" class="play-source-tab is-active" data-src="0">QY</button>
      </div>
      <div class="play-ep-panel" data-src-panel="0">
        <a class="play-ep-pill play-ep-pill--track" href="/play.php?api_id=1&amp;vod_id=66253&amp;src=0&amp;ep=0" data-progress-src="0" data-progress-ep="0">第1集</a>
        <a class="play-ep-pill play-ep-pill--track" href="/play.php?api_id=1&amp;vod_id=66253&amp;src=0&amp;ep=1" data-progress-src="0" data-progress-ep="1">第2集</a>
      </div>
    `;
    const playbackHtml = `
      <iframe id="play-player-iframe" src="https://ppl.sotvla6.cc/?url=&amp;url=https%3A%2F%2Fwww.iqiyi.com%2Fv_xkt6z3z798.html" allowfullscreen></iframe>
    `;
    const playerHtml = `
      <script>
        const playerConfig = {
          videoUrl: "https://www.iqiyi.com/v_xkt6z3z798.html",
          apiToken: "public-player-token"
        };
      </script>
    `;
    const requestedUrls: string[] = [];
    const fetcher = async (url: RequestInfo | URL) => {
      requestedUrls.push(String(url));
      if (String(url) === "https://www.sotvla.cc/play.php?api_id=1&vod_id=66253&src=0&ep=0") {
        return new Response(playbackHtml, { status: 200 });
      }
      if (String(url) === "https://ppl.sotvla6.cc/?url=&url=https%3A%2F%2Fwww.iqiyi.com%2Fv_xkt6z3z798.html") {
        return new Response(playerHtml, { status: 200 });
      }
      if (String(url) === "https://ppl.sotvla6.cc/api/resolve.php?token=public-player-token") {
        return new Response(JSON.stringify({ code: 200, type: "m3u8", url: "https://cdn.example.test/sotvla/index.m3u8" }), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
      throw new Error(`Unexpected request: ${String(url)}`);
    };

    expect(parseSotvlaSearchResults(searchHtml)).toEqual([
      expect.objectContaining({
        sourceId: "sotvla",
        sourceLabel: "SOTVLA",
        title: "狂飙",
        detailUrl: "https://www.sotvla.cc/detail.php?api_id=1&vod_id=66253",
        cover: "https://img.example.test/poster.jpg",
        description: "播放源： 无广告资源"
      })
    ]);
    expect(parseSotvlaEpisodes(detailHtml)).toEqual([
      expect.objectContaining({
        title: "第1集",
        sort: 1,
        sourceOrder: 1,
        lineName: "QY",
        url: "https://www.sotvla.cc/play.php?api_id=1&vod_id=66253&src=0&ep=0"
      }),
      expect.objectContaining({
        title: "第2集",
        sort: 2,
        sourceOrder: 1,
        lineName: "QY",
        url: "https://www.sotvla.cc/play.php?api_id=1&vod_id=66253&src=0&ep=1"
      })
    ]);
    await expect(
      resolveSotvlaPlayback("https://www.sotvla.cc/play.php?api_id=1&vod_id=66253&src=0&ep=0", fetcher as typeof fetch)
    ).resolves.toEqual(
      expect.objectContaining({
        kind: "video",
        videoUrl: "https://cdn.example.test/sotvla/index.m3u8",
        headers: {
          referer: "https://ppl.sotvla6.cc/"
        }
      })
    );
    expect(requestedUrls).toEqual([
      "https://www.sotvla.cc/play.php?api_id=1&vod_id=66253&src=0&ep=0",
      "https://ppl.sotvla6.cc/?url=&url=https%3A%2F%2Fwww.iqiyi.com%2Fv_xkt6z3z798.html",
      "https://ppl.sotvla6.cc/api/resolve.php?token=public-player-token"
    ]);
  });

  it("keeps Huazi and YHDM in source order and does not request removed sources", async () => {
    const requestedUrls: string[] = [];
    const fetcher = async (url: RequestInfo | URL) => {
      requestedUrls.push(String(url));
      return new Response("", { status: 200 });
    };

    const groups = await searchVideoSources("杖与剑的魔剑谭 第二季", fetcher as typeof fetch);

    expect(groups.map((group) => group.sourceId)).toEqual(["age", "enlienli", "huazi", "yhdm", "sotvla"]);
    expect(requestedUrls.some((url) => url.includes("gugu3.com"))).toBe(false);
    expect(requestedUrls.some((url) => url.includes("eacg1.com"))).toBe(false);
    expect(requestedUrls.some((url) => url.includes("huazidm.com"))).toBe(true);
    expect(requestedUrls.some((url) => url.includes("yhdm.one"))).toBe(true);
    expect(requestedUrls.some((url) => url.includes("sotvla.cc"))).toBe(true);
    expect(requestedUrls.some((url) => url.includes("libvio.host"))).toBe(false);
  });

  it("uses the Kazumi Enlienli search URL shape", async () => {
    const requestedUrls: string[] = [];
    const fetcher = async (url: RequestInfo | URL) => {
      requestedUrls.push(String(url));
      return new Response("", { status: 200 });
    };

    await searchVideoSources("杖与剑的魔剑谭 第二季", fetcher as typeof fetch);

    expect(requestedUrls).toContain(
      "https://enlienli.link/vod/search.html?wd=%E6%9D%96%E4%B8%8E%E5%89%91%E7%9A%84%E9%AD%94%E5%89%91%E8%B0%AD%20%E7%AC%AC%E4%BA%8C%E5%AD%A3"
    );
  });

});
