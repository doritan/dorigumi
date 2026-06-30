import type {
  VideoEpisodeSource,
  VideoPlaybackResolution,
  VideoSourceGroup,
  VideoSourceId,
  VideoSourceResult
} from "../../src/types/video";

type FetchLike = typeof fetch;

type VideoSourceRule = {
  id: VideoSourceId;
  label: string;
  origin: string;
  search: (keyword: string, fetcher: FetchLike) => Promise<VideoSourceGroup>;
  loadEpisodes: (detailUrl: string, fetcher: FetchLike) => Promise<VideoEpisodeSource[]>;
  resolve: (episodeUrl: string, fetcher: FetchLike) => Promise<VideoPlaybackResolution>;
};

const REQUEST_HEADERS = {
  accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "accept-language": "zh-CN,zh;q=0.9,en;q=0.6",
  "user-agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"
};

function sourceIdFromUrl(url: string): string {
  return encodeURIComponent(url);
}

function group(
  sourceId: VideoSourceId,
  sourceLabel: string,
  results: VideoSourceResult[],
  message?: string,
  status?: VideoSourceGroup["status"]
): VideoSourceGroup {
  return {
    sourceId,
    sourceLabel,
    status: status ?? (results.length ? "ready" : "empty"),
    message,
    results
  };
}

async function fetchText(fetcher: FetchLike, url: string): Promise<string> {
  const response = await fetcher(url, {
    headers: REQUEST_HEADERS,
    redirect: "follow"
  });
  if (!response.ok) throw new Error(`Video source request failed: ${response.status}`);
  return response.text();
}

function absoluteUrl(base: string, href: string): string {
  const url = new URL(htmlDecode(href), base);
  if (["www.agedm.io", "enlienli.link", "eacg1.com"].includes(url.hostname)) {
    url.protocol = "https:";
  }
  return url.toString();
}

function htmlDecode(value: string): string {
  return value
    .replace(/\\\//g, "/")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

function stripTags(value: string): string {
  return htmlDecode(value.replace(/<[^>]*>/g, "").replace(/\s+/g, " "));
}

function readAttribute(html: string, name: string): string | undefined {
  const pattern = new RegExp(`${name}=["']([^"']+)["']`, "i");
  return html.match(pattern)?.[1];
}

function readImageSource(img: string): string | undefined {
  return readAttribute(img, "data-original") ?? readAttribute(img, "data-src") ?? readAttribute(img, "src");
}

function titlePriority(title: string): number {
  const normalized = title.replace(/\s+/g, "");
  if (!normalized) return 0;
  if (/^(播放|详情|资源详情|在线播放)$/.test(normalized)) return 0;
  if (/^(更新至|连载|已完结|第\d+[集话]?$)/.test(normalized)) return 1;
  return 2;
}

function chooseBetterTitle(candidate: string, existing?: string): string {
  return titlePriority(candidate) > titlePriority(existing ?? "") ? candidate : existing ?? candidate;
}

function uniqueByUrl(results: VideoSourceResult[]): VideoSourceResult[] {
  const seen = new Set<string>();
  return results.filter((result) => {
    if (seen.has(result.detailUrl)) return false;
    seen.add(result.detailUrl);
    return true;
  });
}

function uniqueEpisodesByUrl(episodes: VideoEpisodeSource[]): VideoEpisodeSource[] {
  const byUrl = new Map<string, VideoEpisodeSource>();
  episodes.forEach((episode) => {
    const existing = byUrl.get(episode.url);
    if (!existing || (!/\d/.test(existing.title) && /\d/.test(episode.title))) {
      byUrl.set(episode.url, episode);
    }
  });
  return Array.from(byUrl.values());
}

function parseEpisodeSort(title: string, fallback: number): number {
  const match = title.replace(/\s+/g, "").match(/0*(\d+)/);
  if (!match) return fallback;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function decodeBase64(value: string): string {
  return atob(value);
}

function parsePlayerPayload(html: string): { url?: string } | null {
  const playerMatch = html.match(/var\s+player_aaaa=(\{[\s\S]*?\})\s*;?\s*<\/script>/);
  if (!playerMatch) return null;
  return JSON.parse(playerMatch[1]) as { url?: string };
}

export function parseAgeSearchResults(html: string): VideoSourceResult[] {
  const results: VideoSourceResult[] = [];
  const regex = /<h5[^>]*class="[^"]*card-title[^"]*"[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>\s*<\/h5>/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(html))) {
    const title = stripTags(match[2]);
    const detailUrl = absoluteUrl("https://www.agedm.io/", match[1]);
    if (!title) continue;
    results.push({
      id: sourceIdFromUrl(detailUrl),
      sourceId: "age",
      sourceLabel: "AGE 动漫",
      title,
      detailUrl
    });
  }

  return uniqueByUrl(results);
}

export function parseAgeEpisodes(html: string): VideoEpisodeSource[] {
  const lineNames = new Map<string, string>();
  const tabRegex = /<button[^>]+data-bs-target="#([^"]+)"[^>]*>([\s\S]*?)<\/button>/g;
  let tabMatch: RegExpExecArray | null;

  while ((tabMatch = tabRegex.exec(html))) {
    lineNames.set(tabMatch[1], stripTags(tabMatch[2]).replace(/^VIP\s*/, ""));
  }

  const episodes: VideoEpisodeSource[] = [];
  const paneRegex =
    /<div[^>]+id="([^"]*playlist-source[^"]+)"[^>]*>[\s\S]*?<ul[^>]+class="[^"]*video_detail_episode[^"]*"[^>]*>([\s\S]*?)<\/ul>/g;
  let paneMatch: RegExpExecArray | null;

  while ((paneMatch = paneRegex.exec(html))) {
    const lineName = lineNames.get(paneMatch[1]);
    const anchorRegex = /<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
    let anchorMatch: RegExpExecArray | null;
    let fallbackSort = 1;

    while ((anchorMatch = anchorRegex.exec(paneMatch[2]))) {
      const title = stripTags(anchorMatch[2]);
      if (!title) continue;
      const sort = parseEpisodeSort(title, fallbackSort);
      episodes.push({
        title,
        sort,
        url: absoluteUrl("https://www.agedm.io/", anchorMatch[1]),
        lineName
      });
      fallbackSort += 1;
    }
  }

  return uniqueEpisodesByUrl(episodes);
}

function parseAgePlayback(html: string, pageUrl: string): VideoPlaybackResolution {
  const iframe = html.match(/<iframe[^>]+id="iframeForVideo"[^>]+src="([^"]+)"/);
  if (!iframe) throw new Error("AGE playback iframe not found");
  return {
    kind: "iframe",
    pageUrl,
    iframeUrl: htmlDecode(iframe[1])
  };
}

export function parseEnlienliSearchResults(html: string): VideoSourceResult[] {
  const byUrl = new Map<string, VideoSourceResult>();
  const regex = /<a[^>]+href=["']([^"']*\/vod\/detail\/id\/\d+\.html)["'][^>]*>([\s\S]*?)<\/a>/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(html))) {
    const detailUrl = absoluteUrl("https://enlienli.link/", match[1]);
    const body = match[2];
    const img = body.match(/<img\b[^>]*>/i)?.[0] ?? "";
    const title = [stripTags(body), readAttribute(img, "alt"), readAttribute(match[0], "title")]
      .filter((value): value is string => Boolean(value))
      .sort((left, right) => titlePriority(right) - titlePriority(left))[0] ?? "";
    const cover = readImageSource(img);
    const existing = byUrl.get(detailUrl);
    const nextTitle = chooseBetterTitle(title, existing?.title);

    byUrl.set(detailUrl, {
      id: sourceIdFromUrl(detailUrl),
      sourceId: "enlienli",
      sourceLabel: "Enlienli",
      title: nextTitle || "未命名资源",
      detailUrl,
      cover: cover ? absoluteUrl("https://enlienli.link/", cover) : existing?.cover
    });
  }

  return Array.from(byUrl.values()).filter((result) => titlePriority(result.title) > 0);
}

export function parseEnlienliEpisodes(html: string): VideoEpisodeSource[] {
  const episodes: VideoEpisodeSource[] = [];
  const regex = /<a[^>]+class=["'][^"']*module-play-list-link[^"']*["'][^>]+href=["']([^"']*\/vod\/play\/id\/\d+\/sid\/(\d+)\/nid\/(\d+)\.html)["'][^>]*>([\s\S]*?)<\/a>/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(html))) {
    const title = stripTags(match[4]);
    if (!title) continue;
    const sourceOrder = Number(match[2]);
    const sort = parseEpisodeSort(title, Number(match[3]));
    episodes.push({
      title,
      sort,
      sourceOrder,
      url: absoluteUrl("https://enlienli.link/", match[1])
    });
  }

  return uniqueEpisodesByUrl(episodes);
}

export function parseEnlienliPlayback(html: string, pageUrl: string): VideoPlaybackResolution {
  const payload = parsePlayerPayload(html);
  const videoUrl = payload?.url ? htmlDecode(payload.url) : "";
  if (!videoUrl) throw new Error("Enlienli playback URL missing");

  return {
    kind: "video",
    pageUrl,
    videoUrl,
    headers: {
      referer: "https://enlienli.link/"
    }
  };
}

export function parseEacgSearchResults(html: string): VideoSourceResult[] {
  const results: VideoSourceResult[] = [];
  const regex = /<h1[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>\s*<\/h1>/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(html))) {
    const title = stripTags(match[2]);
    const detailUrl = absoluteUrl("https://eacg1.com/", match[1]);
    if (!title) continue;
    results.push({
      id: sourceIdFromUrl(detailUrl),
      sourceId: "eacg",
      sourceLabel: "E-ACG",
      title,
      detailUrl
    });
  }

  return uniqueByUrl(results);
}

function parseEacgEpisodes(html: string): VideoEpisodeSource[] {
  const episodes: VideoEpisodeSource[] = [];
  const regex = /<a[^>]+href="([^"]*\/Comicplay\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  let match: RegExpExecArray | null;
  let fallbackSort = 1;

  while ((match = regex.exec(html))) {
    const title = stripTags(match[2]);
    const pathParts = match[1].match(/Comicplay\/\d+-(\d+)-(\d+)\.html/);
    const sourceOrder = pathParts ? Number(pathParts[1]) : undefined;
    const sort = parseEpisodeSort(title, pathParts ? Number(pathParts[2]) : fallbackSort);
    if (!title) continue;
    episodes.push({
      title,
      sort,
      sourceOrder,
      url: absoluteUrl("https://eacg1.com/", match[1])
    });
    fallbackSort += 1;
  }

  return uniqueEpisodesByUrl(episodes);
}

export function parseEacgPlayback(html: string, pageUrl: string): VideoPlaybackResolution {
  const encoded = html.match(/data-play="([^"]+)"/)?.[1];
  if (!encoded) throw new Error("EACG playback data not found");
  const decoded = decodeBase64(encoded);
  const videoUrl = decoded.match(/https?:\/\/[^\s"'<>]+/)?.[0];
  if (!videoUrl) {
    return {
      kind: "iframe",
      pageUrl,
      iframeUrl: pageUrl
    };
  }

  return {
    kind: "video",
    pageUrl,
    videoUrl,
    iframeUrl: pageUrl,
    headers: {
      referer: "https://eacg1.com/"
    }
  };
}

const rules: VideoSourceRule[] = [
  {
    id: "age",
    label: "AGE 动漫",
    origin: "https://www.agedm.io",
    async search(keyword, fetcher) {
      const url = `https://www.agedm.io/search?query=${encodeURIComponent(keyword.slice(0, 16))}`;
      return group("age", "AGE 动漫", parseAgeSearchResults(await fetchText(fetcher, url)));
    },
    async loadEpisodes(detailUrl, fetcher) {
      return parseAgeEpisodes(await fetchText(fetcher, detailUrl));
    },
    async resolve(episodeUrl, fetcher) {
      return parseAgePlayback(await fetchText(fetcher, episodeUrl), episodeUrl);
    }
  },
  {
    id: "enlienli",
    label: "Enlienli",
    origin: "https://enlienli.link",
    async search(keyword, fetcher) {
      const url = `https://enlienli.link/vod/search.html?wd=${encodeURIComponent(keyword)}`;
      return group("enlienli", "Enlienli", parseEnlienliSearchResults(await fetchText(fetcher, url)));
    },
    async loadEpisodes(detailUrl, fetcher) {
      return parseEnlienliEpisodes(await fetchText(fetcher, detailUrl));
    },
    async resolve(episodeUrl, fetcher) {
      return parseEnlienliPlayback(await fetchText(fetcher, episodeUrl), episodeUrl);
    }
  },
  {
    id: "eacg",
    label: "E-ACG",
    origin: "https://eacg1.com",
    async search(keyword, fetcher) {
      const url = `https://eacg1.com/vodsearch/${encodeURIComponent(keyword)}-------------.html`;
      return group("eacg", "E-ACG", parseEacgSearchResults(await fetchText(fetcher, url)));
    },
    async loadEpisodes(detailUrl, fetcher) {
      return parseEacgEpisodes(await fetchText(fetcher, detailUrl));
    },
    async resolve(episodeUrl, fetcher) {
      return parseEacgPlayback(await fetchText(fetcher, episodeUrl), episodeUrl);
    }
  }
];

function getRule(sourceId: string): VideoSourceRule {
  const rule = rules.find((candidate) => candidate.id === sourceId);
  if (!rule) throw new Error("Unknown video source");
  return rule;
}

function assertSourceUrl(rule: VideoSourceRule, url: string): string {
  const parsed = new URL(url);
  const origin = new URL(rule.origin);
  if (parsed.hostname !== origin.hostname) throw new Error("Video source URL does not match source");
  return parsed.toString();
}

export async function searchVideoSources(
  keyword: string,
  fetcher: FetchLike = fetch
): Promise<VideoSourceGroup[]> {
  if (!keyword.trim()) {
    return rules.map((rule) => group(rule.id, rule.label, []));
  }

  const groups = await Promise.all(
    rules.map(async (rule) => {
      try {
        return await rule.search(keyword.trim(), fetcher);
      } catch {
        return group(rule.id, rule.label, [], "片源搜索失败，请稍后重试。", "error");
      }
    })
  );

  return groups;
}

export async function loadVideoEpisodes(
  sourceId: string,
  detailUrl: string,
  fetcher: FetchLike = fetch
): Promise<VideoEpisodeSource[]> {
  const rule = getRule(sourceId);
  return rule.loadEpisodes(assertSourceUrl(rule, detailUrl), fetcher);
}

export async function resolveVideoEpisode(
  sourceId: string,
  episodeUrl: string,
  fetcher: FetchLike = fetch
): Promise<VideoPlaybackResolution> {
  const rule = getRule(sourceId);
  return rule.resolve(assertSourceUrl(rule, episodeUrl), fetcher);
}
