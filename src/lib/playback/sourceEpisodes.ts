import { getVideoResourceEpisodes } from "../../api/client";
import type { Episode } from "../../types/anime";
import type { VideoEpisodeSource } from "../../types/video";

type EpisodeTarget = Pick<Episode, "sort" | "ep">;

function seasonEpisodeNumber(target: EpisodeTarget, firstSort?: number): number {
  if (target.ep !== undefined && Number.isInteger(target.ep) && target.ep > 0) return target.ep;
  return firstSort !== undefined ? target.sort - firstSort + 1 : target.sort;
}

// Only explicitly numbered regular episodes can establish update progress.
export function sourceEpisodeNumber(episode: VideoEpisodeSource): number | null {
  const title = episode.title.trim();
  if (/预告|特典|花絮|特别|总集|総集|OVA|OAD|SP\b|PV\b|trailer/i.test(title)) return null;
  const match = title.match(/^(?:第\s*|EP(?:ISODE)?\s*)?(\d+(?:\.\d+)?)(?=\s|集|话|話|期|$|[.：:、-])/i);
  if (!match) return null;
  const number = Number(match[1]);
  return Number.isInteger(number) && number > 0 ? number : null;
}

export function sourceLineId(episode: VideoEpisodeSource): string | null {
  return episode.lineId ?? (episode.sourceOrder !== undefined ? `order:${episode.sourceOrder}`
    : episode.lineName ? `name:${episode.lineName}` : null);
}

export function sourceLineLabel(episode: VideoEpisodeSource, lines: VideoEpisodeSource[]): string {
  const order = episode.sourceOrder ?? lines.indexOf(episode) + 1;
  if (!episode.lineName) return `线路${order}`;
  return lines.filter(line => line.lineName === episode.lineName).length > 1 ? `${episode.lineName} · 线路${order}` : episode.lineName;
}

export function matchSourceEpisodes(episodes: VideoEpisodeSource[], target: EpisodeTarget, subjectEpisodes: EpisodeTarget[] = []): VideoEpisodeSource[] {
  if (!Number.isInteger(target.sort) || target.sort <= 0) return [];
  const regularEpisodes = subjectEpisodes.filter(episode => Number.isInteger(episode.sort) && episode.sort > 0);
  const firstSort = Math.min(...regularEpisodes.map(episode => episode.sort));
  const fallbackStart = firstSort > 1 && Number.isFinite(firstSort) ? firstSort : undefined;
  const seasonNumber = seasonEpisodeNumber(target, regularEpisodes.some(episode => episode.sort === target.sort) ? fallbackStart : undefined);
  const seasonStart = target.sort - seasonNumber + 1;
  if (seasonStart <= 1 || seasonNumber <= 0) return episodes.filter(episode => sourceEpisodeNumber(episode) === target.sort);

  // Choose one numbering scheme per line, even when season and continuous
  // numbers overlap. A missing season episode must not fall through to another.
  const ranges = new Map<string | null, { first: number; last: number }>();
  for (const episode of episodes) {
    const number = sourceEpisodeNumber(episode);
    if (number === null) continue;
    const key = sourceLineId(episode);
    const previous = ranges.get(key);
    ranges.set(key, { first: Math.min(previous?.first ?? number, number), last: Math.max(previous?.last ?? number, number) });
  }
  const seasonLast = Math.max(...regularEpisodes.map(episode => seasonEpisodeNumber(episode, fallbackStart)));
  return episodes.filter(episode => {
    const range = ranges.get(sourceLineId(episode));
    // A complete-series playlist can start at 1 and also contain this season's
    // continuous numbers; the season boundary distinguishes it from a local list.
    const seasonal = range && range.first < seasonStart && (!regularEpisodes.length || range.last <= seasonLast);
    return sourceEpisodeNumber(episode) === (seasonal ? seasonNumber : target.sort);
  });
}

export function pickSourceEpisode(episodes: VideoEpisodeSource[], target: EpisodeTarget, lineId?: string | null, subjectEpisodes: EpisodeTarget[] = []): VideoEpisodeSource | null {
  const matches = matchSourceEpisodes(episodes, target, subjectEpisodes);
  return matches.find(episode => lineId && sourceLineId(episode) === lineId) ?? matches[0] ?? null;
}

export function sourceUpdateSummary(episodes: VideoEpisodeSource[], target: EpisodeTarget, subjectEpisodes: EpisodeTarget[] = []): string {
  if (!episodes.length) return "暂无分集";
  const numbers = episodes.map(sourceEpisodeNumber).filter((value): value is number => value !== null);
  if (!numbers.length) return "更新进度未知";
  const latest = Math.max(...numbers);
  return `更新至第 ${latest} 集${pickSourceEpisode(episodes, target, null, subjectEpisodes) ? "" : ` · 该源暂无第 ${target.sort} 集`}`;
}

const cache = new Map<string, { expires: number; request: Promise<VideoEpisodeSource[]> }>();
const waiting: Array<{ key: string; resume: () => void }> = [];
let active = 0;

export function loadSourceEpisodes(sourceId: string, detailUrl: string, priority = false): Promise<VideoEpisodeSource[]> {
  const key = JSON.stringify([sourceId, detailUrl]);
  const previous = cache.get(key);
  if (previous && previous.expires > Date.now()) {
    if (priority) {
      const index = waiting.findIndex((item) => item.key === key);
      if (index > 0) waiting.unshift(waiting.splice(index, 1)[0]);
    }
    return previous.request;
  }
  const request = (async () => {
    if (active >= 3) await new Promise<void>((resolve) => {
      const item = { key, resume: resolve };
      if (priority) waiting.unshift(item);
      else waiting.push(item);
    });
    else active += 1;
    try {
      return await getVideoResourceEpisodes(sourceId, detailUrl);
    } finally {
      const next = waiting.shift();
      if (next) next.resume();
      else active -= 1;
    }
  })();
  cache.set(key, { expires: Date.now() + 120_000, request });
  if (cache.size > 100) cache.delete(cache.keys().next().value!);
  void request.catch(() => { if (cache.get(key)?.request === request) cache.delete(key); });
  return request;
}
