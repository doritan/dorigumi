import { Link } from "react-router-dom";
import type { AnimeCard as AnimeCardType } from "../types/anime";

export function AnimeCard({ anime }: { anime: AnimeCardType }) {
  return (
    <Link className="anime-card" to={`/subject/${anime.id}`} aria-label={`查看${anime.title}`}>
      <div className="anime-card__cover">
        {anime.cover ? <img src={anime.cover} alt={anime.title} loading="lazy" /> : <span>暂无封面</span>}
      </div>
      <strong>{anime.title}</strong>
      <div className="anime-card__meta">
        <span>评分 {anime.score != null ? anime.score.toFixed(1) : "暂无"}</span>
        <span>热度 {anime.heat ?? 0}</span>
      </div>
    </Link>
  );
}
