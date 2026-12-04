import { apiError, json, noStoreHeaders } from "../functions/_lib/http";
import type { SupabaseAdminEnv } from "../functions/_lib/supabaseAdmin";
import { authenticatedUser } from "./authenticatedUser";
import { downloadManager } from "./downloadManager";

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
  if ((request.method === "GET" || request.method === "HEAD") && fileMatch) {
    const token = searchParams.get("ticket") ?? "";
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return apiError("下载链接已失效，请返回下载管理重新获取", 403);
    try {
      return await downloadManager().fileWithTicket(fileMatch[1], token, request.headers.get("range"), {
        head: request.method === "HEAD", ifRange: request.headers.get("if-range")
      }) ?? apiError("下载链接已失效，请返回下载管理重新获取", 403);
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
      const ticket = await manager.issueFileTicket(userId, id);
      if (!ticket) return apiError("任务不存在", 404);
      return json({ data: { url: `/api/downloads/${id}/file?ticket=${ticket.token}`, expiresAt: ticket.expiresAt } }, { headers: noStoreHeaders() });
    }
    return apiError("下载接口不存在", 404);
  } catch (error) {
    return taskError(error);
  }
}
