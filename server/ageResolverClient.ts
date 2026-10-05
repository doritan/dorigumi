import { assertDownloadEpisodeUrl, isPublicHttpsUrl, resolveEpisodeMedia, type DownloadMedia } from "./videoDownloadResolver";
import { readLimitedText, validResolverToken, validateAgeFeature, type AgeResolverResult } from "./ageResolverProtocol";

type RemoteConfig = { endpoint: string; token: string; fetcher?: typeof fetch; publicUrl?: typeof isPublicHttpsUrl };
export async function resolveRemoteAgeMedia(episodeUrl: string, signal?: AbortSignal, config?: RemoteConfig): Promise<DownloadMedia> {
  signal?.throwIfAborted();
  const episode = assertDownloadEpisodeUrl("age", episodeUrl);
  const { endpoint, token, fetcher = fetch, publicUrl = isPublicHttpsUrl } = config ?? {
    endpoint: process.env.DORIGUMI_AGE_RESOLVER_URL ?? "", token: process.env.DORIGUMI_AGE_RESOLVER_TOKEN ?? "",
  };
  let response: Response | undefined;
  try {
    const url = new URL(endpoint);
    const loopback = url.protocol === "http:" && url.hostname === "127.0.0.1";
    if (url.username || url.password || url.search || url.hash || !validResolverToken(token) ||
        (!loopback && (url.protocol !== "https:" || !await publicUrl(url.href)))) throw new Error();
    const timeout = AbortSignal.any([AbortSignal.timeout(45_000), ...(signal ? [signal] : [])]);
    timeout.throwIfAborted();
    response = await fetcher(url.href, { method: "POST", redirect: "error", cache: "no-store", signal: timeout,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ sourceId: "age", episodeUrl: episode }) });
    if (!response.ok || !/application\/json/i.test(response.headers.get("content-type") ?? "")) throw new Error();
    const result = JSON.parse(await readLimitedText(response, 16_384)) as AgeResolverResult;
    timeout.throwIfAborted();
    if (result.version !== 1 || result.sourceId !== "age" || result.episodeUrl !== episode) throw new Error();
    return (await validateAgeFeature(result, publicUrl)).media;
  } catch {
    if (!response?.body?.locked) await response?.body?.cancel().catch(() => {});
    // Do not return transport errors, service tokens, or signed upstream URLs.
    throw new Error("AGE 远程解析暂不可用");
  }
}

export const resolvePlaybackMedia: typeof resolveEpisodeMedia = (sourceId, episodeUrl, signal, options) => {
  if (sourceId === "age" && (process.env.DORIGUMI_AGE_RESOLVER_URL || process.env.DORIGUMI_AGE_RESOLVER_TOKEN)) {
    return resolveRemoteAgeMedia(episodeUrl, signal);
  }
  return resolveEpisodeMedia(sourceId, episodeUrl, signal, options);
};
