import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCatalogPage } from "../api/client";
import type { AnimeCard as AnimeCardType, AnimePlatform, SortOrder } from "../types/anime";
import { AnimeCard } from "./AnimeCard";
import { StateBlock } from "./StateBlock";
import { normalizeSearchTags } from "../lib/searchTags";
import type { ScoreRange } from "../lib/scoreRange";

export function CatalogResults({ sort, order, tags: tagFilters = [], platform = "", query = "", minScore, maxScore, reloadKey = 0 }: ScoreRange & {
  sort: "heat" | "score";
  order: SortOrder;
  tags?: string[];
  platform?: AnimePlatform | "";
  query?: string;
  reloadKey?: number;
}) {
  // Depend on tag values so typing a draft or rerendering cannot reset pagination.
  const tagsKey = JSON.stringify(normalizeSearchTags(tagFilters));
  const tags = useMemo(() => JSON.parse(tagsKey) as string[], [tagsKey]);
  const [items, setItems] = useState<AnimeCardType[]>([]);
  const [status, setStatus] = useState<"loading" | "success" | "error">("loading");
  const [total, setTotal] = useState<number | null>(0);
  const [source, setSource] = useState<"catalog" | "search">("catalog");
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const controllerRef = useRef<AbortController | null>(null);
  const nextOffset = useRef(0);
  const snapshotRef = useRef(0);
  const sourceRef = useRef<"catalog" | "search">("catalog");
  const morePending = useRef(false);
  const activeQuery = useRef("");
  const sentinel = useRef<HTMLDivElement>(null);
  const queryKey = JSON.stringify([sort, order, tags, platform, query, minScore, maxScore, retry, reloadKey]);

  useEffect(() => {
    document.scrollingElement?.scrollTo({ top: 0, behavior: "instant" });
    const controller = new AbortController();
    controllerRef.current = controller;
    activeQuery.current = queryKey;
    morePending.current = false;
    nextOffset.current = 0;
    setItems([]);
    setStatus("loading");
    setLoadingMore(false);
    setMoreFailed(false);
    setHasMore(false);
    void getCatalogPage({ sort, order, tags, platform, q: query, ...(minScore !== undefined ? { minScore } : {}), ...(maxScore !== undefined ? { maxScore } : {}) }, controller.signal)
      .then((page) => {
        if (controller.signal.aborted) return;
        setItems(page.data);
        setTotal(page.total);
        setSource(page.source);
        sourceRef.current = page.source;
        snapshotRef.current = page.updatedAt;
        nextOffset.current = page.nextOffset;
        setHasMore(page.hasMore);
        setStatus("success");
      })
      .catch(() => { if (!controller.signal.aborted) setStatus("error"); });
    return () => controller.abort();
  }, [sort, order, tags, platform, query, minScore, maxScore, retry, reloadKey, queryKey]);

  const loadMore = useCallback(async () => {
    const controller = controllerRef.current;
    if (!controller || controller.signal.aborted || activeQuery.current !== queryKey || morePending.current || !hasMore || status !== "success") return;
    morePending.current = true;
    setLoadingMore(true);
    setMoreFailed(false);
    try {
      const page = await getCatalogPage({ sort, order, tags, platform, q: query, offset: nextOffset.current,
        ...(minScore !== undefined ? { minScore } : {}), ...(maxScore !== undefined ? { maxScore } : {}),
        ...(sourceRef.current === "search" ? { source: "search" } : { snapshot: snapshotRef.current }) }, controller.signal);
      if (controller.signal.aborted) return;
      setItems((previous) => {
        const seen = new Set(previous.map((item) => item.id));
        return [...previous, ...page.data.filter((item) => {
          if (seen.has(item.id)) return false;
          seen.add(item.id);
          return true;
        })];
      });
      nextOffset.current = page.nextOffset;
      setHasMore(page.hasMore);
    } catch {
      if (!controller.signal.aborted) setMoreFailed(true);
    } finally {
      if (!controller.signal.aborted) { morePending.current = false; setLoadingMore(false); }
    }
  }, [hasMore, status, sort, order, tags, platform, query, minScore, maxScore, queryKey]);

  useEffect(() => {
    if (!hasMore || status !== "success" || loadingMore || moreFailed || !sentinel.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void loadMore();
    }, { rootMargin: "320px" });
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [hasMore, status, loadingMore, moreFailed, loadMore]);

  return (
    <>
      {status === "loading" ? <StateBlock title="加载中" detail="正在获取番剧列表" /> : null}
      {status === "error" ? <div><StateBlock title="加载失败，请重试" detail="番剧数据暂时不可用" />
        <button type="button" className="load-more-retry" onClick={() => setRetry((value) => value + 1)}>重新加载</button></div> : null}
      {status === "success" ? <>
        <p className="catalog-count" role="status">{total === null ? `已加载 ${items.length.toLocaleString()} 部番剧` : `共 ${total.toLocaleString()} 部番剧`}</p>
        {source === "search" ? <div className="catalog-preview-note">
          <p>当前为快速预览。完整列表就绪后，可刷新查看全部结果和完整排序。</p>
          <button type="button" className="load-more-retry" onClick={() => setRetry((value) => value + 1)}>刷新完整列表</button>
        </div> : null}
        {items.length === 0 && !hasMore ? <StateBlock title="暂无结果" detail="试试调整评分区间、类型、标签或关键词" /> : null}
        <section className="anime-grid" aria-label="番剧列表">{items.map((anime) => <AnimeCard anime={anime} key={anime.id} />)}</section>
      </> : null}
      <div ref={sentinel} className="load-more-sentinel" aria-hidden="true" />
      {loadingMore ? <p className="load-more-status" role="status">正在加载更多</p> : null}
      {hasMore && !loadingMore ? <button type="button" className="load-more-retry" onClick={() => void loadMore()}>
        {moreFailed ? "加载失败，点击重试" : "加载更多"}
      </button> : null}
    </>
  );
}
