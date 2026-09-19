import { useCallback, useEffect, useRef, useState } from "react";
import { getRecommendations } from "../api/client";
import { AnimeCard } from "../components/AnimeCard";
import { StateBlock } from "../components/StateBlock";
import { RecentPlayback } from "../components/RecentPlayback";
import type { AnimeCard as AnimeCardType } from "../types/anime";

const PAGE_SIZE = 24;

export function HomePage() {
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
    <main className="page-stack">
      <RecentPlayback />
      <header className="page-heading">
        <h1>推荐</h1>
        <p>当前热门番剧</p>
      </header>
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
    </main>
  );
}
