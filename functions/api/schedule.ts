import { bangumiFetch } from "../_lib/bangumi";
import { apiError, cacheHeaders, json, readSearchParam } from "../_lib/http";
import { normalizeSubject } from "../../src/lib/bangumi/normalize";
import { sortAnimeCards } from "../../src/lib/bangumi/sort";
import type { ScheduleDay, SortMode } from "../../src/types/anime";

const SCHEDULE_CACHE_MS = 30 * 60 * 1000;
const SCHEDULE_FETCH_ATTEMPTS = 3;

let scheduleCache: { expiresAt: number; days: ScheduleDay[] } | null = null;
let scheduleRequest: Promise<ScheduleDay[]> | null = null;

function normalizeSort(value: string): SortMode {
  return value === "heat" || value === "score" || value === "match" ? value : "match";
}

function normalizeSchedule(raw: unknown): ScheduleDay[] {
  const days = Array.isArray(raw) ? raw : [];
  return days.map((day) => {
    const record = day as { weekday?: { id?: number; cn?: string; en?: string; ja?: string }; items?: unknown };
    const items = Array.isArray(record.items) ? record.items : [];
    return {
      weekday: {
        id: record.weekday?.id ?? 0,
        cn: record.weekday?.cn ?? "",
        en: record.weekday?.en,
        ja: record.weekday?.ja
      },
      items: items.map(normalizeSubject)
    };
  });
}

async function loadSchedule(env: { BANGUMI_TOKEN?: string }): Promise<ScheduleDay[]> {
  const now = Date.now();
  if (scheduleCache && scheduleCache.expiresAt > now) return scheduleCache.days;

  if (!scheduleRequest) {
    const staleCache = scheduleCache;
    scheduleRequest = fetchScheduleWithRetry(env)
      .then((raw) => {
        const days = normalizeSchedule(raw);
        scheduleCache = { days, expiresAt: Date.now() + SCHEDULE_CACHE_MS };
        return days;
      })
      .catch((error: unknown) => {
        if (staleCache) return staleCache.days;
        throw error;
      })
      .finally(() => {
        scheduleRequest = null;
      });
  }

  return scheduleRequest;
}

async function fetchScheduleWithRetry(env: { BANGUMI_TOKEN?: string }): Promise<unknown> {
  let lastError: unknown;
  for (let attempt = 0; attempt < SCHEDULE_FETCH_ATTEMPTS; attempt += 1) {
    try {
      return await bangumiFetch("/calendar", {}, env);
    } catch (error: unknown) {
      lastError = error;
    }
  }
  throw lastError;
}

export function resetScheduleCacheForTests() {
  scheduleCache = null;
  scheduleRequest = null;
}

export const onRequestGet: PagesFunction<{ BANGUMI_TOKEN?: string }> = async ({ request, env }) => {
  const weekday = Number(readSearchParam(request, "weekday"));
  const sort = normalizeSort(readSearchParam(request, "sort"));
  const order = readSearchParam(request, "order") === "asc" ? "asc" : "desc";

  try {
    const normalized = (await loadSchedule(env)).map((day) => ({
      ...day,
      items: sortAnimeCards(day.items, sort, order)
    }));

    const filtered = weekday ? normalized.filter((day) => day.weekday.id === weekday) : normalized;
    return json({ data: filtered }, { headers: cacheHeaders(1800) });
  } catch {
    return apiError("时间表加载失败，请稍后重试。", 502);
  }
};
