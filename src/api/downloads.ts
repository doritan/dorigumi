import type { AppSupabaseClient } from "../lib/supabase/client";
import type { DownloadJob } from "../types/download";

async function request<T>(client: AppSupabaseClient, path: string, method = "GET", body?: unknown): Promise<T> {
  const { data } = await client.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("请先登录");
  const response = await fetch(path, {
    method,
    cache: "no-store",
    headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const payload = await response.json().catch(() => ({})) as { data?: T; error?: { message?: string } };
  if (!response.ok) throw new Error(payload.error?.message || "下载请求失败，请稍后重试");
  return payload.data as T;
}

export function createDownloadJob(client: AppSupabaseClient, input: {
  sourceId: string; detailUrl: string; title: string; episodeUrls: string[];
}): Promise<DownloadJob> {
  return request(client, "/api/downloads", "POST", input);
}

export function listDownloadJobs(client: AppSupabaseClient): Promise<DownloadJob[]> {
  return request(client, "/api/downloads");
}

export function cancelDownloadJob(client: AppSupabaseClient, id: string): Promise<DownloadJob> {
  return request(client, `/api/downloads/${id}/cancel`, "POST");
}

export function retryDownloadJob(client: AppSupabaseClient, id: string): Promise<DownloadJob> {
  return request(client, `/api/downloads/${id}/retry`, "POST");
}

export async function deleteDownloadJob(client: AppSupabaseClient, id: string): Promise<void> {
  const { data } = await client.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("请先登录");
  const response = await fetch(`/api/downloads/${id}`, { method: "DELETE", headers: { authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error("删除任务失败");
}

export async function downloadJobFile(client: AppSupabaseClient, id: string): Promise<void> {
  const { url } = await request<{ url: string }>(client, `/api/downloads/${id}/ticket`, "POST");
  const link = document.createElement("a");
  link.href = url;
  link.rel = "noreferrer";
  document.body.appendChild(link);
  link.click();
  link.remove();
}
