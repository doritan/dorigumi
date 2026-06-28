import { bangumiFetch, asPagedData } from "../_lib/bangumi";
import { apiError, cacheHeaders, json } from "../_lib/http";
import { normalizeSubject } from "../../src/lib/bangumi/normalize";
import { sortRecommendations } from "../../src/lib/bangumi/sort";

export const onRequestGet: PagesFunction<{ BANGUMI_TOKEN?: string }> = async ({ env }) => {
  try {
    const raw = await bangumiFetch("/v0/subjects?type=2&sort=date&limit=60", {}, env);
    const items = sortRecommendations(asPagedData(raw).map(normalizeSubject))
      .filter((item) => item.id > 0 && item.cover)
      .slice(0, 36);
    return json({ data: items }, { headers: cacheHeaders(1800) });
  } catch {
    return apiError("推荐番剧加载失败，请稍后重试。", 502);
  }
};
