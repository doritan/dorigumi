import { getVideoResourceEpisodes } from "../../api/client";
import type { VideoEpisodeSource } from "../../types/video";

// Only explicitly numbered regular episodes can establish update progress.
export function sourceEpisodeNumber(episode: VideoEpisodeSource): number | null {
  const title = episode.title.trim();
  if (/预告|特典|花絮|特别|总集|総集|OVA|OAD|SP\b|PV\b|trailer/i.test(title)) return null;
  const match = title.match(/^(?:第\s*|EP(?:ISODE)?\s*)?(\d+(?:\.\d+)?)(?=\s|集|话|話|期|$|[.：:、-])/i);
  if (!match) return null;
  const number = Number(match[1]);
  return Number.isInteger(number) && number > 0 ? number : null;
}

export function sourceUpdateSummary(episodes: VideoEpisodeSource[], target: number): string {
  if (!episodes.length) return "暂无分集";
  const numbers = episodes.map(sourceEpisodeNumber).filter((value): value is number => value !== null);
  if (!numbers.length) return "更新进度未知";
  const latest = Math.max(...numbers);
  return `更新至第 ${latest} 集${numbers.includes(target) ? "" : ` · 该源暂无第 ${target} 集`}`;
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
