import { Link, useLocation } from "react-router-dom";
import { Bookmark, Check, Play, Plus } from "lucide-react";
import { useOptionalFollowStatus } from "../contexts/FollowStatusContext";
import { bangumiImageUrl } from "../lib/bangumi/imageUrl";
import type { AnimeCard as AnimeCardType } from "../types/anime";

export function AnimeCard({ anime, showHeat = true }: { anime: AnimeCardType; showHeat?: boolean }) {
  const location = useLocation();
  const following = useOptionalFollowStatus();
  const status = following?.statuses?.get(anime.id) ?? null;
  const saving = following?.busyIds.has(anime.id) ?? false;
  const loading = Boolean(following && !following.statuses && !following.loadError);
  const error = Boolean(following?.loadError);
  const label = loading
    ? "加载中"
    : error
      ? "重试"
      : status === "wish"
        ? "想看"
        : status === "watching"
          ? "在看"
          : status === "completed"
            ? "看过"
            : "添加";
  const Icon = status === "wish" ? Bookmark : status === "watching" ? Play : status === "completed" ? Check : Plus;

  return (
    <article className="anime-card-shell">
      <Link
        className="anime-card"
        to={`/subject/${anime.id}`}
        state={{ backgroundLocation: location }}
        aria-label={`查看${anime.title}`}
      >
        <div className="anime-card__cover">
          {anime.cover ? <img src={bangumiImageUrl(anime.cover, "card")} alt={anime.title} loading="lazy" decoding="async" /> : <span>暂无封面</span>}
        </div>
        <strong>{anime.title}</strong>
        <div className="anime-card__meta">
          <span>评分 {anime.score != null ? anime.score.toFixed(1) : "暂无"}</span>
          {showHeat ? <span>热度 {anime.heat ?? 0}</span> : null}
        </div>
      </Link>
      {following ? (
        <button
          type="button"
          className={`anime-card__follow${status ? " is-following" : ""}${saving ? " is-saving" : ""}`}
          aria-label={`${anime.title}追番状态：${loading ? "加载中" : error ? "加载失败，点击重试" : status ? label : "未添加，点击设置"}${saving ? "，保存中" : ""}`}
          aria-busy={saving}
          disabled={loading || saving}
          onClick={() => { if (error) following.retry(); else following.open(anime); }}
        >
          <span className="anime-card__follow-pill">
            {!loading && !error ? <Icon size={status ? 14 : 18} strokeWidth={status ? 2.5 : 3} aria-hidden="true" /> : null}
            <span>{label}</span>
            {saving ? <span className="anime-card__follow-spinner" aria-hidden="true" /> : null}
          </span>
        </button>
      ) : null}
    </article>
  );
}
