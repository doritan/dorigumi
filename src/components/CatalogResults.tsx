import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCatalogPage } from "../api/client";
import type { AnimeCard as AnimeCardType, AnimePlatform, SortOrder } from "../types/anime";
import { AnimeCard } from "./AnimeCard";
import { StateBlock } from "./StateBlock";
import { normalizeSearchTags } from "../lib/searchTags";

export function CatalogResults({ sort, order, tags: tagFilters = [], platform = "", query = "", reloadKey = 0 }: {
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
  const [total, setTotal] = useState(0);
  const [progress, setProgress] = useState({ loaded: 0, total: 0 });
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const controllerRef = useRef<AbortController | null>(null);
  const nextOffset = useRef(0);
  const snapshotRef = useRef(0);
  const morePending = useRef(false);
  const activeQuery = useRef("");
  const sentinel = useRef<HTMLDivElement>(null);
  const queryKey = JSON.stringify([sort, order, tags, platform, query, retry, reloadKey]);

  useEffect(() => {
    document.scrollingElement?.scrollTo({ top: 0, behavior: "instant" });
    const controller = new AbortController();
    controllerRef.current = controller;
    activeQuery.current = queryKey;
    morePending.current = false;
    nextOffset.current = 0;
    setItems([]);
    setStatus("loading");
    setProgress({ loaded: 0, total: 0 });
    setLoadingMore(false);
    setMoreFailed(false);
    setHasMore(false);
    void getCatalogPage({ sort, order, tags, platform, q: query }, controller.signal, setProgress)
      .then((page) => {
        if (controller.signal.aborted) return;
        setItems(page.data);
        setTotal(page.total);
        snapshotRef.current = page.updatedAt;
        nextOffset.current = page.data.length;
        setHasMore(page.data.length < page.total);
        setStatus("success");
      })
      .catch(() => { if (!controller.signal.aborted) setStatus("error"); });
    return () => controller.abort();
  }, [sort, order, tags, platform, query, retry, reloadKey, queryKey]);

  const loadMore = useCallback(async () => {
    const controller = controllerRef.current;
    if (!controller || controller.signal.aborted || activeQuery.current !== queryKey || morePending.current || !hasMore || status !== "success") return;
    morePending.current = true;
    setLoadingMore(true);
    setMoreFailed(false);
    try {
      const page = await getCatalogPage({ sort, order, tags, platform, q: query, offset: nextOffset.current, snapshot: snapshotRef.current }, controller.signal);
      if (controller.signal.aborted) return;
      setItems((previous) => [...previous, ...page.data]);
      nextOffset.current += page.data.length;
      setHasMore(page.data.length > 0 && nextOffset.current < page.total);
    } catch {
      if (!controller.signal.aborted) setMoreFailed(true);
    } finally {
      if (!controller.signal.aborted) { morePending.current = false; setLoadingMore(false); }
    }
  }, [hasMore, status, sort, order, tags, platform, query, queryKey]);

  useEffect(() => {
    if (!hasMore || status !== "success" || moreFailed || !sentinel.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void loadMore();
    }, { rootMargin: "320px" });
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [hasMore, status, moreFailed, loadMore]);

  return (
    <>
      {status === "loading" ? <StateBlock title="加载中" detail={progress.total ?
        `正在准备番剧列表 ${progress.loaded.toLocaleString()} / ${progress.total.toLocaleString()}` : "正在获取番剧列表"} /> : null}
      {status === "error" ? <div><StateBlock title="加载失败，请重试" detail="番剧数据暂时不可用" />
        <button type="button" className="load-more-retry" onClick={() => setRetry((value) => value + 1)}>重新加载</button></div> : null}
      {status === "success" ? <>
        <p className="catalog-count" role="status">共 {total.toLocaleString()} 部番剧</p>
        {items.length === 0 ? <StateBlock title="暂无结果" detail="试试其他类型、标签或关键词" /> : null}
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
