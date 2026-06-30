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
  if (["www.agedm.io", "eacg1.com", "ani.girigirilove.com"].includes(url.hostname)) {
    url.protocol = "https:";
  }
  return url.toString();
}

function htmlDecode(value: string): string {
  return value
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

function parseGiriSearchResults(html: string): VideoSourceResult[] {
  const results: VideoSourceResult[] = [];
  const regex = /<a[^>]+class="[^"]*time-title[^"]*"[^>]+href="([^"]+)"[^>]+title="([^"]+)"/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(html))) {
    const title = htmlDecode(match[2]);
    const detailUrl = absoluteUrl("https://ani.girigirilove.com/", match[1]);
    if (!title) continue;
    results.push({
      id: sourceIdFromUrl(detailUrl),
      sourceId: "girigiri",
      sourceLabel: "GiriGiri",
      title,
      detailUrl
    });
  }

  return uniqueByUrl(results);
}

export function parseGiriEpisodes(html: string): VideoEpisodeSource[] {
  const episodes: VideoEpisodeSource[] = [];
  const regex = /<a[^>]+href="([^"]*\/playGV[^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  let match: RegExpExecArray | null;
  let fallbackSort = 1;

  while ((match = regex.exec(html))) {
    const title = stripTags(match[2]);
    const pathParts = match[1].match(/playGV\d+-(\d+)-(\d+)/);
    const sourceOrder = pathParts ? Number(pathParts[1]) : undefined;
    const sort = parseEpisodeSort(title, pathParts ? Number(pathParts[2]) : fallbackSort);
    if (!title) continue;
    episodes.push({
      title,
      sort,
      sourceOrder,
      url: absoluteUrl("https://ani.girigirilove.com/", match[1])
    });
    fallbackSort += 1;
  }

  return episodes;
}

export function decodeGiriPlayerUrl(encoded: string): string {
  const decoded = decodeBase64(encoded);
  const maybeUrl = /^https?:\/\//.test(decoded) ? decoded : decodeURIComponent(decoded);
  const url = maybeUrl.match(/https?:\/\/[^\s"'<>]+/)?.[0];
  if (!url) throw new Error("GiriGiri video URL not found");
  return url;
}

function parseGiriPlayback(html: string, pageUrl: string): VideoPlaybackResolution {
  const playerMatch = html.match(/var\s+player_aaaa=(\{[\s\S]*?\})<\/script>/);
  if (!playerMatch) {
    return {
      kind: "iframe",
      pageUrl,
      iframeUrl: pageUrl
    };
  }

  const payload = JSON.parse(playerMatch[1]) as { url?: string };
  if (!payload.url) throw new Error("GiriGiri playback URL missing");
  return {
    kind: "video",
    pageUrl,
    videoUrl: decodeGiriPlayerUrl(payload.url),
    iframeUrl: pageUrl,
    headers: {
      referer: "https://ani.girigirilove.com/"
    }
  };
}

const rules: VideoSourceRule[] = [
  {
    id: "girigiri",
    label: "GiriGiri",
    origin: "https://ani.girigirilove.com",
    async search(keyword, fetcher) {
      const url = `https://ani.girigirilove.com/search/${encodeURIComponent(keyword)}-------------/`;
      const html = await fetchText(fetcher, url);
      if (/verify-submit|请输入验证码|系统提示/.test(html)) {
        return group("girigiri", "GiriGiri", [], "站点要求验证码，暂时无法自动搜索。", "blocked");
      }
      return group("girigiri", "GiriGiri", parseGiriSearchResults(html));
    },
    async loadEpisodes(detailUrl, fetcher) {
      return parseGiriEpisodes(await fetchText(fetcher, detailUrl));
    },
    async resolve(episodeUrl, fetcher) {
      return parseGiriPlayback(await fetchText(fetcher, episodeUrl), episodeUrl);
    }
  },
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
