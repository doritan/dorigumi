import { AGE_PLAYER_ROUTES, isPublicHttpsUrl, type DownloadMedia } from "./videoDownloadResolver";

export type AgeFeature = { media: DownloadMedia; video: { duration: number; width: number } };
export type AgeResolverResult = AgeFeature & { version: 1; sourceId: "age"; episodeUrl: string };
export const AGE_PLAYER_ORIGIN = "https://jx.wuzhoupai.com:8443";
export function validResolverToken(token: string): boolean { return /^[A-Za-z0-9_-]{32,256}$/.test(token); }

export async function readLimitedText(response: Pick<Response, "body">, limit: number): Promise<string> {
  if (!response.body) throw new Error("Missing response");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new RangeError("Payload too large");
      chunks.push(value);
    }
    return Buffer.concat(chunks).toString("utf8");
  } finally { await reader.cancel().catch(() => {}); }
}

export async function validateAgeFeature(value: unknown, publicUrl = isPublicHttpsUrl, playerOrigin?: string): Promise<AgeFeature> {
  const feature = value as AgeFeature | undefined;
  const media = feature?.media;
  if (!media || typeof media.url !== "string" || media.url.length > 8192 ||
      typeof media.userAgent !== "string" || !/^[\x20-\x7e]{1,512}$/.test(media.userAgent) ||
      !Object.keys(AGE_PLAYER_ROUTES).some(origin => media.referer === `${origin}/`) ||
      (playerOrigin !== undefined && media.referer !== `${playerOrigin}/`) || !Number.isFinite(feature.video?.duration) ||
      feature.video.duration < 180 || !Number.isSafeInteger(feature.video.width) || feature.video.width < 1) {
    throw new Error("Invalid AGE feature media");
  }
  const url = new URL(media.url);
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443") ||
      !url.hostname.endsWith(".tc.qq.com") || !/\.mp4$/i.test(url.pathname) || !await publicUrl(url.href)) {
    throw new Error("Invalid AGE media address");
  }
  return { media: { url: media.url, referer: media.referer, userAgent: media.userAgent },
    video: { duration: feature.video.duration, width: feature.video.width } };
}
