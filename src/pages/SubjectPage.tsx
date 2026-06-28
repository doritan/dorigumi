import { Link, useParams } from "react-router-dom";
import { getSubject } from "../api/client";
import { StateBlock } from "../components/StateBlock";
import { useAsyncResource } from "../hooks/useAsyncResource";

export function SubjectPage() {
  const { id = "" } = useParams();
  const state = useAsyncResource(() => getSubject(id), [id]);

  if (state.status === "loading") return <StateBlock title="加载中" detail="正在读取番剧详情" />;
  if (state.status === "error") return <StateBlock title="加载失败，请重试" />;

  const anime = state.data;
  const episodes = Array.isArray(anime.episodes) ? anime.episodes : [];
  const tags = Array.isArray(anime.tags) ? anime.tags : [];
  const characters = Array.isArray(anime.characters) ? anime.characters : [];
  const totalEpisodes = anime.totalEpisodes ?? episodes.length;

  return (
    <main className="page-stack subject-page">
      <section className="subject-hero">
        <div className="subject-cover">
          {anime.cover ? <img src={anime.cover} alt={anime.title} /> : <span>暂无封面</span>}
        </div>
        <div className="subject-info">
          <h1>{anime.title}</h1>
          {anime.originalTitle && anime.originalTitle !== anime.title ? <p>{anime.originalTitle}</p> : null}
          <div className="subject-meta">
            <span>评分 {anime.score != null ? anime.score.toFixed(1) : "暂无"}</span>
            <span>排名 {anime.rank ?? "暂无"}</span>
            <span>热度 {anime.heat ?? 0}</span>
          </div>
          <p className="summary">{anime.summary || "暂无简介"}</p>
        </div>
      </section>

      <section className="detail-section">
        <h2>集数</h2>
        <p className="detail-note">{totalEpisodes ? `目前共有 ${totalEpisodes} 集` : "目前集数未知"}</p>
        {episodes.length ? (
          <div className="episode-grid">
            {episodes.map((episode) => (
              <Link to={`/watch/${anime.id}/${episode.id}`} key={episode.id}>
                {episode.sort}. {episode.nameCn || episode.name || "未命名"}
              </Link>
            ))}
          </div>
        ) : (
          <p className="empty-detail">暂无集数信息</p>
        )}
      </section>

      {tags.length ? (
        <section className="detail-section">
          <h2>标签</h2>
          <div className="tag-list">
            {tags.map((tag) => (
              <span key={tag}>{tag}</span>
            ))}
          </div>
        </section>
      ) : null}

      {characters.length ? (
        <section className="detail-section">
          <h2>角色</h2>
          <div className="character-grid">
            {characters.map((character) => (
              <article key={character.id}>
                {character.image ? <img src={character.image} alt={character.name} /> : null}
                <strong>{character.name}</strong>
                {character.relation ? <span>{character.relation}</span> : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}
    </main>
  );
}
