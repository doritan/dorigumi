import { describe, expect, it } from "vitest";
import {
  decodeGiriPlayerUrl,
  parseAgeEpisodes,
  parseAgeSearchResults,
  parseEacgPlayback,
  parseEacgSearchResults,
  parseGiriEpisodes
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
          <li><a href="/play/20260078/2/2" class="video_detail_spisode_link">第01集</a></li>
          <li><a href="/play/20260078/2/3" class="video_detail_spisode_link">第02集</a></li>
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
        title: "第01集",
        sort: 1,
        url: "https://www.agedm.io/play/20260078/2/2",
        lineName: "非凡"
      }),
      expect.objectContaining({
        title: "第02集",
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

  it("parses GiriGiri episodes and decodes Kazumi-style player URLs", () => {
    const detailHtml = `
      <div class="anthology-tab"><a data-form="cht">繁中<span class="badge">12</span></a></div>
      <ul class="anthology-list-play">
        <li><a href="/playGV27006-1-1/"><span>01</span></a></li>
        <li><a href="/playGV27006-1-2/"><span>02</span></a></li>
      </ul>
    `;
    const encoded = btoa(encodeURIComponent("https://giri.girigirilove.top/anime/playlist.m3u8"));

    expect(parseGiriEpisodes(detailHtml)).toEqual([
      expect.objectContaining({
        title: "01",
        sort: 1,
        url: "https://ani.girigirilove.com/playGV27006-1-1/"
      }),
      expect.objectContaining({
        title: "02",
        sort: 2,
        url: "https://ani.girigirilove.com/playGV27006-1-2/"
      })
    ]);
    expect(decodeGiriPlayerUrl(encoded)).toBe("https://giri.girigirilove.top/anime/playlist.m3u8");
  });
});
