import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { getRecommendations } from "../api/client";
import { AnimeCard } from "../components/AnimeCard";
import { StateBlock } from "../components/StateBlock";
import { RecentPlayback } from "../components/RecentPlayback";
import { CatalogResults } from "../components/CatalogResults";
import { SortButton } from "../components/SortButton";
import { ScoreRangeFilter } from "../components/ScoreRangeFilter";
import { parseScoreRange, type ScoreRange } from "../lib/scoreRange";
import type { AnimeCard as AnimeCardType, SortMode, SortOrder } from "../types/anime";

const PAGE_SIZE = 24;

export function HomePage() {
  const [params, setParams] = useSearchParams();
  const all = params.get("view") === "all";
  const sort = params.get("sort") === "score" ? "score" : "heat";
  const order = params.get("order") === "asc" ? "asc" : "desc";
  const minScoreParam = params.get("minScore");
  const maxScoreParam = params.get("maxScore");
  const { range: scoreRange, error: scoreRangeError } = parseScoreRange(minScoreParam, maxScoreParam);

  function changeScoreRange(range: ScoreRange) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      for (const key of ["minScore", "maxScore"] as const) {
        if (range[key] === undefined) next.delete(key);
        else next.set(key, String(range[key]));
      }
      return next;
    });
  }

  function changeSort(mode: SortMode, direction: SortOrder) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.set("sort", mode);
      next.set("order", direction);
      return next;
    });
  }

  return (
    <main className="page-stack">
      <RecentPlayback />
      <header className="page-heading">
        <div className="browse-heading">
          <h1>{all ? "全部番剧" : "推荐"}</h1>
          <div className="browse-mode-switch" role="group" aria-label="番剧浏览方式">
            {[["recommend", "推荐"], ["all", "全部"]].map(([mode, label]) => (
              <button type="button" key={mode} aria-pressed={(mode === "all") === all} onClick={() => setParams((previous) => {
                const next = new URLSearchParams(previous);
                if (mode === "all") next.set("view", "all");
                else next.delete("view");
                return next;
              })}>{label}</button>
            ))}
          </div>
        </div>
        <p>{all ? "按热度和评分，发现更多番剧" : "当前热门番剧"}</p>
      </header>
      {all ? <>
        <section className="search-filters" aria-label="番剧筛选">
          <ScoreRangeFilter min={minScoreParam} max={maxScoreParam} onApply={changeScoreRange} />
          {minScoreParam || maxScoreParam ? <button type="button" className="search-filter-reset" onClick={() => changeScoreRange({})}>清除评分区间</button> : null}
        </section>
        {scoreRangeError ? null : <CatalogResults sort={sort} order={order} {...scoreRange} />}
        <SortButton value={sort} order={order} modes={["heat", "score"]} onChange={changeSort} />
      </> : <RecommendationResults />}
    </main>
  );
}

function RecommendationResults() {
  const [items, setItems] = useState<AnimeCardType[]>([]);
  const [status, setStatus] = useState<"loading" | "success" | "error">("loading");
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [loadMoreFailed, setLoadMoreFailed] = useState(false);
  const nextOffsetRef = useRef(0);
  const loadingMoreRef = useRef(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;

    async function loadInitial() {
      setStatus("loading");
      try {
        const nextItems = await getRecommendations(0, PAGE_SIZE);
        if (!active) return;
        setItems(nextItems);
        nextOffsetRef.current = PAGE_SIZE;
        setHasMore(nextItems.length === PAGE_SIZE);
        setStatus("success");
      } catch {
        if (active) setStatus("error");
      }
    }

    void loadInitial();
    return () => {
      active = false;
    };
  }, []);

  const loadMore = useCallback(async () => {
    if (!hasMore || loadingMoreRef.current || status !== "success") return;

    loadingMoreRef.current = true;
    setIsLoadingMore(true);
    setLoadMoreFailed(false);
    const offset = nextOffsetRef.current;

    try {
      const nextItems = await getRecommendations(offset, PAGE_SIZE);
      setItems((current) => [...current, ...nextItems]);
      nextOffsetRef.current = offset + PAGE_SIZE;
      setHasMore(nextItems.length === PAGE_SIZE);
    } catch {
      setLoadMoreFailed(true);
    } finally {
      loadingMoreRef.current = false;
      setIsLoadingMore(false);
    }
  }, [hasMore, status]);

  useEffect(() => {
    if (status !== "success" || !hasMore || !sentinelRef.current || typeof IntersectionObserver === "undefined") {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadMore();
      },
      { rootMargin: "320px" }
    );
    observer.observe(sentinelRef.current);
    return () => observer.disconnect();
  }, [hasMore, loadMore, status]);

  return (
    <>
      {status === "loading" ? <StateBlock title="加载中" detail="正在获取推荐番剧" /> : null}
      {status === "error" ? <StateBlock title="加载失败，请重试" detail="Bangumi 数据暂时不可用" /> : null}
      <section className="anime-grid">
        {items.map((anime) => (
          <AnimeCard anime={anime} key={anime.id} showHeat={false} />
        ))}
      </section>
      <div ref={sentinelRef} className="load-more-sentinel" aria-hidden="true" />
      {isLoadingMore ? <p className="load-more-status">正在加载更多</p> : null}
      {loadMoreFailed ? (
        <button type="button" className="load-more-retry" onClick={() => void loadMore()}>
          加载失败，点击重试
        </button>
      ) : null}
    </>
  );
}
