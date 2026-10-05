import type { AppSupabaseClient } from "../lib/supabase/client";
import type { VideoPlaybackResolution } from "../types/video";
import { resolveVideoEpisodeSource } from "./client";

export async function resolveNativePlayback(client: AppSupabaseClient, sourceId: string, episodeUrl: string,
  signal?: AbortSignal): Promise<VideoPlaybackResolution> {
  const { data, error } = await client.auth.getSession();
  const token = data.session?.access_token;
  if (error || !token) throw new Error("登录状态已失效，请重新登录");
  const response = await fetch("/api/video-sources/native/resolve", { method: "POST", cache: "no-store", signal,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ sourceId, episodeUrl }) });
  // Pages deployments have no Node/Chromium endpoint; retain their existing path.
  if (response.status === 404 || response.status === 405) return resolveVideoEpisodeSource(sourceId, episodeUrl);
  if (response.status === 401 || response.status === 403) throw new Error("登录状态已失效，请重新登录");
  const payload = await response.json() as { data?: VideoPlaybackResolution; error?: { message?: string } };
  if (!response.ok || !payload.data) throw new Error(payload.error?.message || "视频暂时无法解析，请稍后重试");
  return payload.data;
}
