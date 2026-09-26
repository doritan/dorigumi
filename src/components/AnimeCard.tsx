import { Link, useLocation } from "react-router-dom";
import { bangumiImageUrl } from "../lib/bangumi/imageUrl";
import type { AnimeCard as AnimeCardType } from "../types/anime";

export function AnimeCard({ anime, showHeat = true }: { anime: AnimeCardType; showHeat?: boolean }) {
  const location = useLocation();

  return (
    <Link
      className="anime-card"
      to={`/subject/${anime.id}`}
      state={{ backgroundLocation: location }}
      aria-label={`查看${anime.title}`}
    >
      <div className="anime-card__cover">
        {anime.cover ? <img src={bangumiImageUrl(anime.cover)} alt={anime.title} loading="lazy" /> : <span>暂无封面</span>}
      </div>
      <strong>{anime.title}</strong>
      <div className="anime-card__meta">
        <span>评分 {anime.score != null ? anime.score.toFixed(1) : "暂无"}</span>
        {showHeat ? <span>热度 {anime.heat ?? 0}</span> : null}
      </div>
    </Link>
  );
}
