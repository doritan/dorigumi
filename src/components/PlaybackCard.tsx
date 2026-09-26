import { Link } from "react-router-dom";
import { bangumiImageUrl } from "../lib/bangumi/imageUrl";
import { formatPosition, progressWatchUrl, type PlaybackProgress } from "../lib/playback/progressService";

export function PlaybackCard({ item }: { item: PlaybackProgress }) {
  return <Link className="recent-playback-card" to={progressWatchUrl(item)}>
    {item.cover ? <img src={bangumiImageUrl(item.cover)} alt="" loading="lazy" /> : <span className="recent-playback-cover-placeholder" aria-hidden="true">番</span>}
    <div className="recent-playback-info"><strong>{item.title}</strong><span>第 {item.episode_sort} 集{item.position_seconds !== null ? ` · ${formatPosition(item.position_seconds)}` : " · 最近打开"}</span>
      {item.position_seconds !== null && item.duration_seconds !== null && item.duration_seconds > 0 ?
        <progress className="recent-playback-progress" value={Math.max(0, Math.min(item.position_seconds, item.duration_seconds))} max={item.duration_seconds} aria-label={`${item.title}观看进度`} /> : null}
    </div>
    <span className="recent-playback-play" aria-hidden="true">▶</span>
  </Link>;
}
