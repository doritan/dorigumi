import { bangumiFetch, BangumiHttpError, type BangumiEnv } from "./bangumi";

const TIMEOUT_MS = 6000;
const MAX_CACHE_ENTRIES = 256;
const MAX_STALE_MS = 24 * 60 * 60 * 1000;
const cache = new Map<string, { value: unknown; savedAt: number }>();
const inFlight = new Map<string, Promise<unknown>>();

function sharedProviderRequest(key: string, load: () => Promise<unknown>): Promise<unknown> {
  const existing = inFlight.get(key);
  if (existing) return existing;
  const request = load().finally(() => {
    if (inFlight.get(key) === request) inFlight.delete(key);
  });
  inFlight.set(key, request);
  return request;
}

export function resetSubjectDataCacheForTests() {
  cache.clear();
  inFlight.clear();
}

// Only used for public subject metadata, never account or collection requests.
export async function loadSubjectData(
  path: string,
  env: BangumiEnv,
  valid: (value: unknown) => boolean
): Promise<{ value: unknown; source: "primary" | "fallback" | "cache" }> {
  const key = JSON.stringify([env.BANGUMI_TOKEN ?? "", env.BANGUMI_FALLBACK_URL ?? "", path]);
  const remember = (value: unknown, source: "primary" | "fallback") => {
    if (!valid(value)) throw new Error("Invalid subject data");
    cache.delete(key);
    cache.set(key, { value, savedAt: Date.now() });
    if (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value!);
    return { value, source };
  };

  try {
    return remember(await sharedProviderRequest(`${key}:primary`, () =>
      bangumiFetch(path, { signal: AbortSignal.timeout(TIMEOUT_MS) }, env)), "primary");
  } catch (error) {
    // Authentication, not-found, and rate-limit responses must not be bypassed.
    if (error instanceof BangumiHttpError && error.status < 500) throw error;
    if (env.BANGUMI_FALLBACK_URL) {
      try {
        const base = new URL(env.BANGUMI_FALLBACK_URL);
        if (base.protocol !== "https:" || base.username || base.password || base.search || base.hash) {
          throw new Error("Invalid fallback URL");
        }
        const value = await sharedProviderRequest(`${key}:fallback`, async () => {
          const response = await fetch(`${base.href.replace(/\/$/, "")}${path}`, {
            headers: { accept: "application/json", "user-agent": "dorigumi/0.1" },
            signal: AbortSignal.timeout(TIMEOUT_MS),
            redirect: "error"
          });
          if (!response.ok) throw new Error("Fallback unavailable");
          return response.json();
        });
        return remember(value, "fallback");
      } catch {
        // Preserve the last successful response when both providers fail.
      }
    }
    const previous = cache.get(key);
    if (previous && Date.now() - previous.savedAt <= MAX_STALE_MS) {
      return { value: previous.value, source: "cache" };
    }
    cache.delete(key);
    throw error;
  }
}
