import { randomUUID } from "node:crypto";

import { apiError, json, noStoreHeaders } from "../functions/_lib/http";
import { createSupabaseAdmin, type SupabaseAdminEnv } from "../functions/_lib/supabaseAdmin";
import { downloadManager } from "./downloadManager";

const tickets = new Map<string, { jobId: string; userId: string; expires: number }>();

async function authenticatedUser(request: Request, env: SupabaseAdminEnv): Promise<string | null> {
  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return null;
  try {
    const { data, error } = await createSupabaseAdmin(env).auth.getUser(token);
    return error ? null : data.user?.id ?? null;
  } catch {
    return null;
  }
}

function taskError(error: unknown): Response {
  const message = error instanceof Error ? error.message : "下载任务处理失败";
  if (message === "下载服务尚未配置" || message === "DORIGUMI_DOWNLOAD_DIR 必须是绝对路径") return apiError("下载服务尚未配置", 503);
  if (/^AGE 当前服务器|^此视频源|^每次可选择|^分集|^资源详情|^所选分集|^最多同时|^下载空间|^此任务不能|^请先取消|^文件正在传输|^任务尚未/.test(message)) {
    return apiError(message, 400);
  }
  return apiError("下载任务处理失败，请稍后重试", 502);
}

export async function handleDownloadRoute(request: Request, env: SupabaseAdminEnv): Promise<Response> {
  const { pathname, searchParams } = new URL(request.url);
  const fileMatch = /^\/api\/downloads\/([a-f\d-]+)\/file$/.exec(pathname);
  if (request.method === "GET" && fileMatch) {
    const token = searchParams.get("ticket") ?? "";
    const ticket = tickets.get(token);
    tickets.delete(token);
    if (!ticket || ticket.expires < Date.now() || ticket.jobId !== fileMatch[1]) return apiError("下载链接已失效", 403);
    try {
      return await downloadManager().file(ticket.userId, ticket.jobId, request.headers.get("range")) ?? apiError("任务不存在", 404);
    } catch {
      return apiError("下载文件暂不可用", 503);
    }
  }

  const userId = await authenticatedUser(request, env);
  if (!userId) return apiError("请先登录", 401);

  try {
    const manager = downloadManager();
    await manager.init();
    if (pathname === "/api/downloads") {
      if (request.method === "GET") return json({ data: manager.list(userId) }, { headers: noStoreHeaders() });
      if (request.method === "POST") {
        const input = await request.json() as { sourceId?: string; detailUrl?: string; title?: string; episodeUrls?: string[] };
        if (!input || typeof input.sourceId !== "string" || typeof input.detailUrl !== "string" || typeof input.title !== "string") {
          return apiError("下载参数无效", 400);
        }
        const job = await manager.create(userId, {
          sourceId: input.sourceId, detailUrl: input.detailUrl, title: input.title, episodeUrls: input.episodeUrls ?? []
        });
        return json({ data: job }, { status: 201, headers: noStoreHeaders() });
      }
    }

    const action = /^\/api\/downloads\/([a-f\d-]+)(?:\/(cancel|retry|ticket))?$/.exec(pathname);
    if (!action) return apiError("下载接口不存在", 404);
    const [, id, verb] = action;
    if (request.method === "GET" && !verb) {
      const job = manager.get(userId, id);
      return job ? json({ data: job }, { headers: noStoreHeaders() }) : apiError("任务不存在", 404);
    }
    if (request.method === "DELETE" && !verb) {
      return await manager.delete(userId, id) ? new Response(null, { status: 204 }) : apiError("任务不存在", 404);
    }
    if (request.method === "POST" && verb === "cancel") {
      const job = await manager.cancel(userId, id);
      return job ? json({ data: job }, { headers: noStoreHeaders() }) : apiError("任务不存在", 404);
    }
    if (request.method === "POST" && verb === "retry") {
      const job = await manager.retry(userId, id);
      return job ? json({ data: job }, { headers: noStoreHeaders() }) : apiError("任务不存在", 404);
    }
    if (request.method === "POST" && verb === "ticket") {
      if (manager.get(userId, id)?.status !== "complete") return apiError("任务尚未完成", 400);
      for (const [key, value] of tickets) {
        if (value.expires < Date.now() || (value.userId === userId && value.jobId === id)) tickets.delete(key);
      }
      const token = randomUUID();
      tickets.set(token, { jobId: id, userId, expires: Date.now() + 60_000 });
      return json({ data: { url: `/api/downloads/${id}/file?ticket=${token}` } }, { headers: noStoreHeaders() });
    }
    return apiError("下载接口不存在", 404);
  } catch (error) {
    return taskError(error);
  }
}
