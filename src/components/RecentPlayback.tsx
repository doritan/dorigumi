import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { formatPosition, getRecentPlayback, progressWatchUrl, type PlaybackProgress } from "../lib/playback/progressService";

export function RecentPlayback() {
  const auth = useAuth();
  const [state, setState] = useState<{ userId: string; items: PlaybackProgress[]; error: boolean } | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const userId = auth.status === "authenticated" ? auth.user?.id : undefined;
    if (!userId) { setState(null); return; }
    let active = true;
    void getRecentPlayback(auth.client, userId)
      .then((items) => { if (active) setState({ userId, items, error: false }); })
      .catch(() => { if (active) setState({ userId, items: [], error: true }); });
    return () => { active = false; };
  }, [auth.client, auth.status, auth.user?.id, retry]);
  if (auth.status !== "authenticated" || !state || state.userId !== auth.user?.id) return null;
  if (state.error) return <button className="load-more-retry" type="button" onClick={() => setRetry((value) => value + 1)}>最近观看加载失败，点击重试</button>;
  if (!state.items.length) return null;
  return <section className="recent-playback" aria-label="最近观看">
    <h2>继续观看</h2>
    <div className="recent-playback-list">
      {state.items.map((item) => <Link key={`${item.subject_id}:${item.episode_id}`} className="recent-playback-card" to={progressWatchUrl(item)}>
        {item.cover ? <img src={item.cover} alt="" loading="lazy" /> : null}
        <div><strong>{item.title}</strong><span>第 {item.episode_sort} 集{item.position_seconds !== null ? ` · ${formatPosition(item.position_seconds)}` : " · 最近打开"}</span><small>{item.source_label}</small></div>
      </Link>)}
    </div>
  </section>;
}
