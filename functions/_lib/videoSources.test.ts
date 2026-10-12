import { describe, expect, it, vi } from "vitest";
import {
  parseAgeEpisodes,
  parseAgeSearchResults,
  parseDmbusEpisodes,
  parseDmbusPlayback,
  parseDmbusSearchResults,
  resolveDmbusPlayback,
  parseSotvlaEpisodes,
  resolveSotvlaPlayback,
  parseSotvlaSearchResults,
  parseYhdmEpisodes,
  parseYhdmPlaybackData,
  parseYhdmEpisodeLines,
  parseYhdmSearchResults,
  loadVideoEpisodes,
  resolveVideoEpisode,
  resolveVideoEpisodeForPlayback,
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
  it("keeps AGE line identity even when names are repeated or missing", () => {
    const html = `<button data-bs-target="#playlist-source-a">线路</button>
      <button data-bs-target="#playlist-source-b">线路</button>
      <div id="playlist-source-a"><ul class="video_detail_episode"><a href="/play/42/1/1">第1集</a></ul></div>
      <div id="playlist-source-b"><ul class="video_detail_episode"><a href="/play/42/2/1">第1集</a></ul></div>
      <div id="playlist-source-c"><ul class="video_detail_episode"><a href="/play/42/3/1">第1集</a></ul></div>`;
    expect(parseAgeEpisodes(html)).toEqual([
      expect.objectContaining({ lineId: "playlist-source-a", sourceOrder: 1, lineName: "线路" }),
      expect.objectContaining({ lineId: "playlist-source-b", sourceOrder: 2, lineName: "线路" }),
      expect.objectContaining({ lineId: "playlist-source-c", sourceOrder: 3, lineName: "线路3" }),
    ]);
  });

  it("identifies DMBUS lines by their published URL even when tabs change order", () => {
    const html = `<ul class="play_from"><li>线路2</li><li>线路1</li></ul>
      <ul class="play_list"><a href="/p/42-2-1.html">1</a></ul>
      <ul class="play_list"><a href="/p/42-1-1.html">1</a></ul>`;
    expect(parseDmbusEpisodes(html).map(episode => episode.lineId)).toEqual(["dmbus:2", "dmbus:1"]);
  });

  it("lists all public YHDM players without exposing their media URLs, and resolves the selected provider", async () => {
    const episodeUrl = "https://yhdm.one/vod-play/42/ep1.html";
    const payload = { video_plays: [
      { src_site: "ikzy", play_data: "https://ik.test/index.m3u8" },
      { src_site: "hnzy", play_data: "https://hn.test/index.m3u8" },
      { src_site: "hnzy", play_data: "https://hn2.test/index.m3u8" },
    ], html_content: `<a href='/_player_x_/https://ik.test/index.m3u8'>IK</a>
      <a href='/_player_x_/https://hn.test/index.m3u8'>HN</a><a href='/_player_x_/https://hn2.test/index.m3u8'>HN</a>` };
    const lines = parseYhdmEpisodeLines(payload, episodeUrl);
    expect(lines.map(({ lineId, lineName }) => ({ lineId, lineName }))).toEqual([
      { lineId: "ikzy:1", lineName: "IK" }, { lineId: "hnzy:1", lineName: "HN" }, { lineId: "hnzy:2", lineName: "HN" },
    ]);
    expect(JSON.stringify(lines)).not.toContain("index.m3u8");
    expect(new URL(lines[2].url).searchParams.get("dorigumiLine")).toBe("hnzy:2");
    const fetcher = vi.fn().mockResolvedValue(Response.json(payload));
    await expect(resolveYhdmPlayback(lines[2].url, fetcher)).resolves.toHaveProperty("videoUrl", "https://hn2.test/index.m3u8");
    expect(fetcher.mock.calls[0][0]).toBe("https://yhdm.one/_get_plays/42/ep1");
    const reordered = { ...payload, video_plays: [payload.video_plays[1], payload.video_plays[0], payload.video_plays[2]] };
    expect(parseYhdmPlaybackData(reordered, lines[1].url)).toHaveProperty("videoUrl", "https://hn.test/index.m3u8");
    expect(() => parseYhdmPlaybackData(payload, `${episodeUrl}?dorigumiLine=removed:1`)).toThrow(/line/i);
  });

  it("resolves an opaque YHDM selection using its own public player link", () => {
    const payload = { video_plays: [{ src_site: "a", play_data: "opaque-first" }, { src_site: "b", play_data: "opaque-second" }],
      html_content: "<a href='/_player_x_/opaque-first'>A</a><a href='/_player_x_/opaque-second'>B</a>" };
    const lines = parseYhdmEpisodeLines(payload, "https://yhdm.one/vod-play/42/ep1.html");
    expect(parseYhdmPlaybackData(payload, lines[1].url)).toHaveProperty("iframeUrl", "https://yhdm.one/_player_x_/opaque-second");
  });
  it("reuses the resolved HLS URL for the first proxied manifest request", async () => {
    const episodeUrl = "https://yhdm.one/vod-play/2025004257/ep1.html";
    const manifestUrl = "https://cdn.example.test/20250722/index.m3u8";
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url) === "https://yhdm.one/_get_plays/2025004257/ep1") {
        return Response.json({ video_plays: [{ play_data: manifestUrl, src_site: "ikzy" }] });
      }
      if (String(url) === manifestUrl) {
        return new Response("#EXTM3U\n#EXTINF:6,\npart.ts", {
          headers: { "content-type": "application/vnd.apple.mpegurl" }
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    const resolution = await resolveVideoEpisodeForPlayback("yhdm", episodeUrl, fetcher as typeof fetch);
    expect(resolution.kind).toBe("video");
    if (resolution.kind !== "video") return;
    const proxyUrl = new URL(resolution.proxyUrl!, "https://dorigumi.test");
    const response = await proxyVideoResource("yhdm", proxyUrl.searchParams.get("sessionId")!,
      proxyUrl.searchParams.get("resourceUrl")!, new Headers(), fetcher as typeof fetch);
    expect(await response.text()).toContain("/api/video-sources/proxy?");
    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
      "https://yhdm.one/_get_plays/2025004257/ep1", manifestUrl
    ]);
  });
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

    expect(groups.map((group) => group.sourceId)).toEqual(["age", "dmbus", "yhdm", "sotvla"]);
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

  it("parses dmbus search results, grouped episodes, and iframe playback", async () => {
    const searchHtml = '<div class="item"><a class="cover" data-bg="/cover.jpg"></a><a class="title" href="/v/71.html">测试番剧</a><span class="desc">第12话</span></div>';
    const detailHtml = `
      <ul class="tab_control play_from"><li class="current">线路1</li><li>线路2</li></ul>
      <ul class="play_list current"><li><a href="/p/71-1-1.html">1</a></li><li><a href="/p/71-1-2.html">2</a></li></ul>
      <ul class="play_list"><li><a href="/p/71-2-1.html">1</a></li></ul>
    `;
    const playbackHtml = '<iframe src="https://hhjx.hhplayer.com/?url=public-player-token"></iframe>';
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url).includes("/p/71-1-1.html")) return new Response(playbackHtml, { status: 200 });
      return new Response(detailHtml, { status: 200 });
    });

    expect(parseDmbusSearchResults(searchHtml)).toEqual([
      expect.objectContaining({
        sourceId: "dmbus",
        sourceLabel: "动漫巴士",
        title: "测试番剧",
        detailUrl: "https://dmbus.cc/v/71.html",
        cover: "https://dmbus.cc/cover.jpg",
        description: "第12话"
      })
    ]);
    expect(parseDmbusEpisodes(detailHtml)).toEqual([
      expect.objectContaining({ title: "1", sort: 1, sourceOrder: 1, lineName: "线路1", url: "https://dmbus.cc/p/71-1-1.html" }),
      expect.objectContaining({ title: "2", sort: 2, sourceOrder: 1, lineName: "线路1", url: "https://dmbus.cc/p/71-1-2.html" }),
      expect.objectContaining({ title: "1", sort: 1, sourceOrder: 2, lineName: "线路2", url: "https://dmbus.cc/p/71-2-1.html" })
    ]);
    await expect(resolveDmbusPlayback("https://dmbus.cc/p/71-1-1.html", fetcher as typeof fetch)).resolves.toEqual({
      kind: "iframe",
      pageUrl: "https://dmbus.cc/p/71-1-1.html",
      iframeUrl: "https://hhjx.hhplayer.com/?url=public-player-token"
    });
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

  it.each([
    "https://cdn.example.test:65/episode/index.m3u8?quality=hd&part=1",
    "https://cdn.example.test/episode/video.mp4"
  ])("plays a published SOTVLA media URL without requiring its resolve API: %s", async (videoUrl) => {
    const episodeUrl = "https://www.sotvla.cc/play.php?api_id=9&vod_id=13595&src=0&ep=0";
    const iframeUrl = "https://ppl.sotvla6.cc/?url=published-media";
    const escapedUrl = videoUrl.replace(/\//g, "\\/").replace(/&/g, "&amp;");
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === episodeUrl) {
        return new Response(`<iframe id="play-player-iframe" src="${iframeUrl}"></iframe>`);
      }
      if (String(input) === iframeUrl) {
        return new Response(`<script>const playerConfig = { videoUrl: "${escapedUrl}" };</script>`);
      }
      throw new Error("The published media must not be sent to the failing resolve API");
    });

    const resolution = await resolveVideoEpisodeForPlayback("sotvla", episodeUrl, fetcher as typeof fetch);

    expect(resolution).toMatchObject({ kind: "video", pageUrl: episodeUrl, videoUrl,
      headers: { referer: "https://ppl.sotvla6.cc/" } });
    if (videoUrl.includes(".m3u8")) {
      expect(resolution).toHaveProperty("proxyUrl", expect.stringContaining("/api/video-sources/proxy?"));
    }
    expect(fetcher.mock.calls.map(([input]) => String(input))).toEqual([episodeUrl, iframeUrl]);
  });

  it.each([
    "http://127.0.0.1/private.m3u8",
    "https://[::1]/private.mp4",
    "https://user:password@cdn.example.test/private.m3u8",
    "javascript:alert('video.mp4')",
    "https://cdn.example.test/player.html?url=index.m3u8"
  ])("keeps unsafe or non-media SOTVLA inputs on the existing resolve path: %s", async (videoUrl) => {
    const episodeUrl = "https://www.sotvla.cc/play.php?api_id=9&vod_id=13595&src=0&ep=0";
    const iframeUrl = "https://ppl.sotvla6.cc/?url=player-input";
    const apiUrl = "https://ppl.sotvla6.cc/api/resolve.php?token=public-player-token";
    const resolvedUrl = "https://cdn.example.test/resolved/index.m3u8";
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === episodeUrl) {
        return new Response(`<iframe id="play-player-iframe" src="${iframeUrl}"></iframe>`);
      }
      if (String(input) === iframeUrl) {
        return new Response(`<script>const playerConfig = { videoUrl: "${videoUrl}", apiToken: "public-player-token" };</script>`);
      }
      if (String(input) === apiUrl) return Response.json({ code: 200, url: resolvedUrl });
      throw new Error("Unexpected request");
    });

    await expect(resolveSotvlaPlayback(episodeUrl, fetcher as typeof fetch)).resolves.toMatchObject({
      kind: "video", videoUrl: resolvedUrl
    });
    expect(fetcher.mock.calls.map(([input]) => String(input))).toEqual([episodeUrl, iframeUrl, apiUrl]);
  });

  it("keeps the replacement sources and YHDM in source order", async () => {
    const requestedUrls: string[] = [];
    const fetcher = async (url: RequestInfo | URL) => {
      requestedUrls.push(String(url));
      return new Response("", { status: 200 });
    };

    const groups = await searchVideoSources("杖与剑的魔剑谭 第二季", fetcher as typeof fetch);

    expect(groups.map((group) => group.sourceId)).toEqual(["age", "dmbus", "yhdm", "sotvla"]);
    expect(requestedUrls.some((url) => url.includes("gugu3.com"))).toBe(false);
    expect(requestedUrls.some((url) => url.includes("eacg1.com"))).toBe(false);
    expect(requestedUrls.some((url) => url.includes("dmbus.cc"))).toBe(true);
    expect(requestedUrls.some((url) => url.includes("yhdm.one"))).toBe(true);
    expect(requestedUrls.some((url) => url.includes("sotvla.cc"))).toBe(true);
    expect(requestedUrls.some((url) => url.includes("libvio.host"))).toBe(false);
  });

  it("searches Chinese title variants and merges OVA results from the same source", async () => {
    const requestedUrls: string[] = [];
    const fetcher = async (url: RequestInfo | URL) => {
      const requestedUrl = String(url);
      requestedUrls.push(requestedUrl);

      if (requestedUrl === "https://www.sotvla.cc/search.php?q=%E6%BC%AB%E7%94%BB%E5%AE%B6%E4%B8%8E%E5%8A%A9%E6%89%8B%E4%BB%ACOVA") {
        return new Response(`
          <article class="search-result-item">
            <div class="sr-main">
              <a class="sr-title" href="/detail.php?api_id=15&amp;vod_id=134007">漫画家与助手们OVA5</a>
            </div>
          </article>
        `, { status: 200 });
      }

      return new Response("", { status: 200 });
    };

    const groups = await searchVideoSources("漫画家和助手", fetcher as typeof fetch);
    const sotvla = groups.find((group) => group.sourceId === "sotvla");

    expect(requestedUrls).toContain("https://www.sotvla.cc/search.php?q=%E6%BC%AB%E7%94%BB%E5%AE%B6%E5%92%8C%E5%8A%A9%E6%89%8B");
    expect(requestedUrls).toContain("https://www.sotvla.cc/search.php?q=%E6%BC%AB%E7%94%BB%E5%AE%B6%E4%B8%8E%E5%8A%A9%E6%89%8B%E4%BB%ACOVA");
    expect(sotvla?.results).toEqual([
      expect.objectContaining({
        title: "漫画家与助手们OVA5",
        detailUrl: "https://www.sotvla.cc/detail.php?api_id=15&vod_id=134007"
      })
    ]);
  });

  it("does not query the original Japanese title when a Chinese title is available", async () => {
    const requestedUrls: string[] = [];
    const fetcher = async (url: RequestInfo | URL) => {
      requestedUrls.push(String(url));
      return new Response("", { status: 200 });
    };

    await searchVideoSources(["漫画家和助手", "マンガ家さんとアシスタントさんと"], fetcher as typeof fetch);

    expect(requestedUrls.some((url) => url.includes(encodeURIComponent("マンガ家さんとアシスタントさんと")))).toBe(false);
  });

  it("reuses successful source searches across repeated episode selections", async () => {
    const requestedUrls: string[] = [];
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      requestedUrls.push(String(url));
      return new Response(`
        <h5 class="card-title"><a href="/detail/20140079">漫画家与助手们</a></h5>
      `, { status: 200 });
    });

    const first = await searchVideoSources("漫画家与助手们", fetcher as typeof fetch, "age");
    const second = await searchVideoSources("漫画家与助手们", fetcher as typeof fetch, "age");

    expect(first[0]?.status).toBe("ready");
    expect(second[0]).toEqual(first[0]);
    expect(requestedUrls).toEqual(["https://www.agedm.io/search?query=%E6%BC%AB%E7%94%BB%E5%AE%B6%E4%B8%8E%E5%8A%A9%E6%89%8B%E4%BB%AC"]);
  });
});
