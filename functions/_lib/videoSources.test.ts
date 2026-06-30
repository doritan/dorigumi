import { describe, expect, it } from "vitest";
import {
  parseAgeEpisodes,
  parseAgeSearchResults,
  parseEacgPlayback,
  parseEacgSearchResults,
  parseEnlienliEpisodes,
  parseEnlienliPlayback,
  parseEnlienliSearchResults,
  parseHuaziEpisodes,
  parseHuaziPlayback,
  parseHuaziSearchResults,
  parseYhdmEpisodes,
  parseYhdmPlaybackData,
  parseYhdmSearchResults,
  loadVideoEpisodes,
  resolveVideoEpisode,
  resolveYhdmPlayback,
  searchVideoSources
} from "./videoSources";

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

  it("parses EACG search results and decodes data-play video URLs", () => {
    const searchHtml = `
      <h1 class="fed-part-eone fed-font-xvi"><a href="/voddetails-86713.html"><span>杖与剑</span>的魔剑谭第二季</a></h1>
    `;
    const playbackHtml = `
      <iframe id="fed-play-iframe" data-play="SFpaaHR0cHM6Ly92aXAuZHl0dC10dnMuY29tL2luZGV4Lm0zdTg="></iframe>
    `;

    expect(parseEacgSearchResults(searchHtml)).toEqual([
      expect.objectContaining({
        title: "杖与剑的魔剑谭第二季",
        detailUrl: "https://eacg1.com/voddetails-86713.html"
      })
    ]);
    expect(parseEacgPlayback(playbackHtml, "https://eacg1.com/Comicplay/86713-1-1.html")).toEqual(
      expect.objectContaining({
        kind: "video",
        videoUrl: "https://vip.dytt-tvs.com/index.m3u8"
      })
    );
  });

  it("falls back to Jina Reader when EACG search is blocked by the upstream", async () => {
    const requestedUrls: string[] = [];
    const fetcher = async (url: RequestInfo | URL) => {
      const requestedUrl = String(url);
      requestedUrls.push(requestedUrl);
      if (requestedUrl.startsWith("https://eacg1.com/")) {
        return new Response("blocked", { status: 403 });
      }
      if (requestedUrl.startsWith("https://r.jina.ai/https://eacg1.com/")) {
        return new Response(
          `
          Title: 齐木楠雄的灾难第二季_搜索结果

          Markdown Content:
          ## [齐木楠雄的灾难第二季](https://eacg1.com/voddetails-151.html)
        `,
          { status: 200 }
        );
      }
      return new Response("", { status: 200 });
    };

    const groups = await searchVideoSources("齐木楠雄的灾难第二季", fetcher as typeof fetch);
    const eacgGroup = groups.find((group) => group.sourceId === "eacg");

    expect(eacgGroup).toEqual(
      expect.objectContaining({
        status: "ready",
        results: [
          expect.objectContaining({
            title: "齐木楠雄的灾难第二季",
            detailUrl: "https://eacg1.com/voddetails-151.html"
          })
        ]
      })
    );
    expect(requestedUrls).toContain(
      "https://r.jina.ai/https://eacg1.com/vodsearch/%E9%BD%90%E6%9C%A8%E6%A5%A0%E9%9B%84%E7%9A%84%E7%81%BE%E9%9A%BE%E7%AC%AC%E4%BA%8C%E5%AD%A3-------------.html"
    );
  });

  it("loads EACG episodes from the Jina Reader fallback when direct detail requests are blocked", async () => {
    const fetcher = async (url: RequestInfo | URL) => {
      const requestedUrl = String(url);
      if (requestedUrl.startsWith("https://eacg1.com/")) {
        return new Response("blocked", { status: 403 });
      }
      return new Response(
        `
        Markdown Content:
        *   [第01集](https://eacg1.com/Comicplay/151-1-1.html)
        *   [第02集](https://eacg1.com/Comicplay/151-1-2.html)
      `,
        { status: 200 }
      );
    };

    await expect(loadVideoEpisodes("eacg", "https://eacg1.com/voddetails-151.html", fetcher as typeof fetch)).resolves.toEqual([
      expect.objectContaining({
        title: "第01集",
        sort: 1,
        sourceOrder: 1,
        url: "https://eacg1.com/Comicplay/151-1-1.html"
      }),
      expect.objectContaining({
        title: "第02集",
        sort: 2,
        sourceOrder: 1,
        url: "https://eacg1.com/Comicplay/151-1-2.html"
      })
    ]);
  });

  it("uses the EACG page iframe when the Jina Reader fallback cannot expose data-play", async () => {
    const fetcher = async (url: RequestInfo | URL) => {
      const requestedUrl = String(url);
      if (requestedUrl.startsWith("https://eacg1.com/")) {
        return new Response("blocked", { status: 403 });
      }
      return new Response(
        `
        Title: 齐木楠雄的灾难第二季第01集在线播放

        Markdown Content:
        *   [下集](https://eacg1.com/Comicplay/151-1-2.html)
      `,
        { status: 200 }
      );
    };

    await expect(resolveVideoEpisode("eacg", "https://eacg1.com/Comicplay/151-1-1.html", fetcher as typeof fetch)).resolves.toEqual({
      kind: "iframe",
      pageUrl: "https://eacg1.com/Comicplay/151-1-1.html",
      iframeUrl: "https://eacg1.com/Comicplay/151-1-1.html"
    });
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

  it("parses YHDM search results, episodes, and iframe playback", async () => {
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
        kind: "iframe",
        pageUrl: "https://yhdm.one/vod-play/2025004257/ep1.html",
        iframeUrl: "https://yhdm.one/_player_x_/https://cdn.example.test/20250722/index.m3u8"
      })
    );
    await expect(
      resolveYhdmPlayback("https://yhdm.one/vod-play/2025004257/ep1.html", fetcher as typeof fetch)
    ).resolves.toEqual(
      expect.objectContaining({
        iframeUrl: "https://yhdm.one/_player_x_/https://cdn.example.test/20250722/index.m3u8"
      })
    );
    expect(requestedUrls).toEqual(["https://yhdm.one/_get_plays/2025004257/ep1"]);
  });

  it("keeps Huazi and YHDM before EACG and does not request the removed Gugu source", async () => {
    const requestedUrls: string[] = [];
    const fetcher = async (url: RequestInfo | URL) => {
      requestedUrls.push(String(url));
      return new Response("", { status: 200 });
    };

    const groups = await searchVideoSources("杖与剑的魔剑谭 第二季", fetcher as typeof fetch);

    expect(groups.map((group) => group.sourceId)).toEqual(["age", "enlienli", "huazi", "yhdm", "eacg"]);
    expect(requestedUrls.some((url) => url.includes("gugu3.com"))).toBe(false);
    expect(requestedUrls.some((url) => url.includes("huazidm.com"))).toBe(true);
    expect(requestedUrls.some((url) => url.includes("yhdm.one"))).toBe(true);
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
