import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { FOLLOWING_REFRESH_EVENT } from "../lib/following/followingRefresh";
import { getFollowedSubjects, type FollowedSubject } from "../lib/following/followingService";
import { broadcastDate, loadFollowingUpdates, type FollowingUpdate } from "../lib/following/followingUpdates";
import { bangumiImageUrl } from "../lib/bangumi/imageUrl";

export function FollowingUpdates({ subjects }: { subjects?: FollowedSubject[] }) {
  const auth = useAuth();
  const [refresh, setRefresh] = useState(0);
  const [day, setDay] = useState(broadcastDate);
  const [state, setState] = useState<{ userId: string; items: FollowingUpdate[]; failed: number; error: boolean } | null>(null);
  useEffect(() => {
    const update = () => { setDay(broadcastDate()); setRefresh((value) => value + 1); };
    const onVisible = () => { if (document.visibilityState === "visible") update(); };
    const timer = window.setInterval(() => setDay(broadcastDate()), 60_000);
    window.addEventListener(FOLLOWING_REFRESH_EVENT, update);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(FOLLOWING_REFRESH_EVENT, update);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  useEffect(() => {
    const userId = auth.status === "authenticated" ? auth.user?.id : undefined;
    setState(null);
    if (!userId) return;
    let active = true;
    void (async () => {
      try {
        const following = subjects ?? await getFollowedSubjects(auth.client, userId, "watching");
        if (!active) return;
        const result = await loadFollowingUpdates(auth.client, userId, following, day, () => active);
        if (active) setState({ userId, ...result, error: false });
      } catch {
        if (active) setState({ userId, items: [], failed: 0, error: true });
      }
    })();
    return () => { active = false; };
  }, [auth.client, auth.status, auth.user?.id, subjects, refresh, day]);
  if (auth.status !== "authenticated" || !auth.user) return null;
  const current = state?.userId === auth.user.id ? state : null;
  if (!current) return <p role="status" className="following-updates-empty">正在检查今日排期…</p>;
  const todayItems = current.items.filter((item) => item.todayEpisodes.length > 0);
  return <section className="following-updates" aria-label="追番更新提醒">
    <div className="following-updates-heading">
      <span className="following-updates-total">{todayItems.length} 部追番有排期</span>
      <span className="following-updates-note">仅看我追的番</span>
    </div>
    {current.error || current.failed ? <div role="status" className="following-updates-note">
      {current.error ? "追番提醒暂时加载失败。" : `${current.failed} 部番剧暂时无法检查，未计入提醒。`}
      <button className="load-more-retry" type="button" onClick={() => setRefresh((value) => value + 1)}>重新检查</button>
    </div> : null}
    {!todayItems.length && !current.error && !current.failed ? <p className="following-updates-empty">今天没有追番排期，可以继续补番。</p> : null}
    <div className="following-updates-grid">
      {todayItems.map((item) => <Link className="following-update-card" key={item.subject.subject_id} to={`/subject/${item.subject.subject_id}`}>
        <span className="following-update-cover">
          {item.subject.cover ? <img src={bangumiImageUrl(item.subject.cover, "card")} alt="" loading="lazy" decoding="async" /> : <span>番剧</span>}
        </span>
        <div className="following-update-content">
          <strong className="following-update-title">{item.subject.title}</strong>
          <span className="following-update-status">预计第 {item.todayEpisodes.map((episode) => episode.sort).join("、")} 集</span>
        </div>
        <span className="following-update-arrow" aria-hidden="true">›</span>
      </Link>)}
    </div>
    {todayItems.length > 0 ? <p className="following-updates-note following-updates-footnote">日本时间 · 预计播出，片源更新以实际为准</p> : null}
  </section>;
}
