import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AnimeCard } from "../components/AnimeCard";
import { StateBlock } from "../components/StateBlock";
import { useAuth } from "../contexts/AuthContext";
import {
  getFollowedSubjects,
  type FollowedSubject,
  type FollowStatus
} from "../lib/following/followingService";
import { FOLLOWING_REFRESH_EVENT } from "../lib/following/followingRefresh";
import type { AnimeCard as AnimeCardType } from "../types/anime";

type LoadStatus = "loading" | "success" | "error";

const tabs: Array<{ id: FollowStatus; label: string }> = [
  { id: "wish", label: "想看" },
  { id: "watching", label: "追番" },
  { id: "completed", label: "已看完" }
];

function emptyStateForStatus(status: FollowStatus) {
  if (status === "wish") {
    return {
      title: "暂无想看",
      detail: "想看的番剧会显示在这里"
    };
  }

  if (status === "watching") {
    return {
      title: "暂无追番",
      detail: "追番后会显示在这里"
    };
  }

  return {
    title: "暂无已看完",
    detail: "看完的番剧会显示在这里"
  };
}

function toAnimeCard(subject: FollowedSubject): AnimeCardType {
  return {
    id: subject.subject_id,
    title: subject.title,
    originalTitle: subject.original_title ?? subject.title,
    cover: subject.cover ?? "",
    score: subject.score ?? undefined,
    rank: subject.rank ?? undefined,
    heat: subject.heat ?? undefined,
    tags: []
  };
}

export function FollowingPage() {
  const auth = useAuth();
  const [followStatus, setFollowStatus] = useState<FollowStatus>("watching");
  const [items, setItems] = useState<FollowedSubject[]>([]);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>("loading");
  const [refreshKey, setRefreshKey] = useState(0);
  const emptyState = emptyStateForStatus(followStatus);

  useEffect(() => {
    const userId = auth.user?.id;

    if (auth.status !== "authenticated" || !userId) {
      setItems([]);
      return;
    }

    let active = true;
    setLoadStatus("loading");

    void (async () => {
      try {
        const nextItems = await getFollowedSubjects(auth.client, userId, followStatus);
        if (!active) return;

        setItems(nextItems);
        setLoadStatus("success");
      } catch {
        if (active) {
          setItems([]);
          setLoadStatus("error");
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [auth.client, auth.status, auth.user?.id, followStatus, refreshKey]);

  useEffect(() => {
    function refreshFollowingList() {
      setRefreshKey((currentKey) => currentKey + 1);
    }

    window.addEventListener(FOLLOWING_REFRESH_EVENT, refreshFollowingList);
    return () => {
      window.removeEventListener(FOLLOWING_REFRESH_EVENT, refreshFollowingList);
    };
  }, []);

  if (auth.status === "loading") {
    return <StateBlock title="加载中" detail="正在确认登录状态" />;
  }

  if (auth.status !== "authenticated" || !auth.user) {
    return (
      <main className="page-stack">
        <header className="page-heading">
          <h1>追番</h1>
          <p>登录后可以同步追番和已看集数</p>
        </header>
        <Link className="primary-action center-action" to="/user">
          去登录
        </Link>
      </main>
    );
  }

  return (
    <main className="page-stack">
      <header className="page-heading">
        <h1>追番</h1>
        <p>同步追番和已看完列表，换设备也能继续管理观看进度。</p>
      </header>

      <nav className="status-tabs" role="tablist" aria-label="追番列表">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={followStatus === tab.id}
            className={followStatus === tab.id ? "active" : ""}
            onClick={() => setFollowStatus(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {loadStatus === "loading" ? <StateBlock title="加载中" detail="正在读取追番列表" /> : null}
      {loadStatus === "error" ? <StateBlock title="加载失败，请重试" detail="追番列表暂时不可用" /> : null}
      {loadStatus === "success" && items.length === 0 ? (
        <StateBlock title={emptyState.title} detail={emptyState.detail} />
      ) : null}
      {loadStatus === "success" && items.length > 0 ? (
        <section className="following-library" aria-label="番剧列表">
          {followStatus === "watching" ? <h2 className="following-library-title">全部追番 <span>{items.length}</span></h2> : null}
          <div className="anime-grid">
          {items.map((subject) => (
            <AnimeCard anime={toAnimeCard(subject)} key={subject.id} showHeat={false} />
          ))}
          </div>
        </section>
      ) : null}
    </main>
  );
}
