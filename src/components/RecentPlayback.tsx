import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { getRecentPlayback, type PlaybackProgress } from "../lib/playback/progressService";
import { PlaybackCard } from "./PlaybackCard";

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
  if (auth.status !== "authenticated") return null;
  if (!state || state.userId !== auth.user?.id) return null;
  if (state.error) return <button className="load-more-retry" type="button" onClick={() => setRetry((value) => value + 1)}>最近观看加载失败，点击重试</button>;
  if (!state.items.length) return null;
  return <section className="recent-playback" aria-label="最近观看">
    <div className="recent-playback-heading"><h2>继续观看</h2><Link to="/history">查看全部 <span aria-hidden="true">›</span></Link></div>
    <div className="recent-playback-list">
      {state.items.map((item) => <PlaybackCard key={item.subject_id} item={item} onDeleted={() => {
        setState((previous) => previous?.userId === item.user_id
          ? { ...previous, items: previous.items.filter((row) => row.subject_id !== item.subject_id) } : previous);
      }} />)}
    </div>
  </section>;
}
