const BANGUMI_BASE = "https://api.bgm.tv";

export type BangumiEnv = {
  BANGUMI_TOKEN?: string;
  BANGUMI_FALLBACK_URL?: string;
};

export class BangumiHttpError extends Error {
  constructor(public readonly status: number) {
    super(`Bangumi request failed: ${status}`);
  }
}

export async function bangumiFetch(path: string, init: RequestInit = {}, env: BangumiEnv = {}): Promise<unknown> {
  const headers = new Headers(init.headers);
  headers.set("accept", "application/json");
  headers.set("user-agent", "dorigumi/0.1 (https://github.com/tianranxiaowang/dorigumi)");

  if (env.BANGUMI_TOKEN) {
    headers.set("authorization", `Bearer ${env.BANGUMI_TOKEN}`);
  }

  const response = await fetch(`${BANGUMI_BASE}${path}`, {
    ...init,
    headers
  });

  if (!response.ok) {
    throw new BangumiHttpError(response.status);
  }

  return response.json();
}

export function asPagedData(raw: unknown): unknown[] {
  if (raw && typeof raw === "object" && Array.isArray((raw as { data?: unknown }).data)) {
    return (raw as { data: unknown[] }).data;
  }
  return [];
}
