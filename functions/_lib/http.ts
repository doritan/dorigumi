export type JsonValue = Record<string, unknown> | unknown[];

export function json(data: JsonValue, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(data), { ...init, headers });
}

export function apiError(message: string, status = 500): Response {
  return json({ error: { message } }, { status });
}

export function cacheHeaders(seconds: number): Headers {
  return new Headers({
    "cache-control": `public, max-age=${seconds}`
  });
}

export function noStoreHeaders(): Headers {
  return new Headers({
    "cache-control": "no-store"
  });
}

export function readSearchParam(request: Request, key: string): string {
  return new URL(request.url).searchParams.get(key)?.trim() ?? "";
}
