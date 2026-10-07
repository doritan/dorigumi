import { bangumiFetch, asPagedData } from "../_lib/bangumi";
import { apiError, cacheHeaders, json, readSearchParam } from "../_lib/http";
import { normalizeSubject } from "../../src/lib/bangumi/normalize";
import { sortAnimeCards } from "../../src/lib/bangumi/sort";
import type { SortMode } from "../../src/types/anime";

function normalizeSort(value: string): SortMode {
  return value === "heat" || value === "score" || value === "match" ? value : "match";
}

export const onRequestGet: PagesFunction<{ BANGUMI_TOKEN?: string }> = async ({ request, env }) => {
  const q = readSearchParam(request, "q");
  const sort = normalizeSort(readSearchParam(request, "sort"));
  const order = readSearchParam(request, "order") === "asc" ? "asc" : "desc";

  if (!q) {
    return json({ data: [] }, { headers: cacheHeaders(300) });
  }

  try {
    const raw = await bangumiFetch(
      `/v0/search/subjects?limit=40`,
      {
        method: "POST",
        body: JSON.stringify({
          keyword: q,
          sort,
          filter: { type: [2, 6], nsfw: true }
        }),
        headers: { "content-type": "application/json" }
      },
      env
    );
    const items = sortAnimeCards(asPagedData(raw).map(normalizeSubject), sort, order);
    return json({ data: items }, { headers: cacheHeaders(300) });
  } catch {
    return apiError("搜索失败，请稍后重试。", 502);
  }
};
