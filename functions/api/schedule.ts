import { bangumiFetch } from "../_lib/bangumi";
import { apiError, cacheHeaders, json, readSearchParam } from "../_lib/http";
import { normalizeSubject } from "../../src/lib/bangumi/normalize";
import { sortAnimeCards } from "../../src/lib/bangumi/sort";
import type { ScheduleDay, SortMode } from "../../src/types/anime";

function normalizeSort(value: string): SortMode {
  return value === "heat" || value === "score" || value === "match" ? value : "match";
}

export const onRequestGet: PagesFunction<{ BANGUMI_TOKEN?: string }> = async ({ request, env }) => {
  const weekday = Number(readSearchParam(request, "weekday"));
  const sort = normalizeSort(readSearchParam(request, "sort"));

  try {
    const raw = await bangumiFetch("/calendar", {}, env);
    const days = Array.isArray(raw) ? raw : [];
    const normalized: ScheduleDay[] = days.map((day) => {
      const record = day as { weekday?: { id?: number; cn?: string; en?: string; ja?: string }; items?: unknown };
      const items = Array.isArray(record.items) ? record.items : [];
      return {
        weekday: {
          id: record.weekday?.id ?? 0,
          cn: record.weekday?.cn ?? "",
          en: record.weekday?.en,
          ja: record.weekday?.ja
        },
        items: sortAnimeCards(items.map(normalizeSubject), sort)
      };
    });

    const filtered = weekday ? normalized.filter((day) => day.weekday.id === weekday) : normalized;
    return json({ data: filtered }, { headers: cacheHeaders(1800) });
  } catch {
    return apiError("时间表加载失败，请稍后重试。", 502);
  }
};
