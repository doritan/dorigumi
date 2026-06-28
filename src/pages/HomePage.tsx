import { getRecommendations } from "../api/client";
import { AnimeCard } from "../components/AnimeCard";
import { StateBlock } from "../components/StateBlock";
import { useAsyncResource } from "../hooks/useAsyncResource";

export function HomePage() {
  const state = useAsyncResource(getRecommendations, []);

  if (state.status === "loading") return <StateBlock title="加载中" detail="正在获取推荐番剧" />;
  if (state.status === "error") return <StateBlock title="加载失败，请重试" detail="Bangumi 数据暂时不可用" />;

  return (
    <main className="page-stack">
      <header className="page-heading">
        <h1>推荐</h1>
        <p>当前热门与近期放送番剧</p>
      </header>
      <section className="anime-grid">
        {state.data.map((anime) => (
          <AnimeCard anime={anime} key={anime.id} />
        ))}
      </section>
    </main>
  );
}
