import { useState } from "react";
import { Link } from "react-router-dom";
import { Trash2 } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { bangumiImageUrl } from "../lib/bangumi/imageUrl";
import { deleteSubjectPlayback, formatPosition, progressWatchUrl, type PlaybackProgress } from "../lib/playback/progressService";

export function PlaybackCard({ item, onDeleted, onDeletePendingChange, deleteDisabled = false }: {
  item: PlaybackProgress;
  onDeleted?: (deletedRows: number) => void;
  onDeletePendingChange?: (pending: boolean) => void;
  deleteDisabled?: boolean;
}) {
  const auth = useAuth();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function deleteRecord() {
    if (!onDeleted || deleting || deleteDisabled || auth.status !== "authenticated" || auth.user?.id !== item.user_id) return;
    if (!window.confirm(`删除《${item.title}》的观看记录？这会清除该番剧各集的续播进度。`)) return;
    setDeleting(true);
    setError(null);
    onDeletePendingChange?.(true);
    try {
      const deletedRows = await deleteSubjectPlayback(auth.client, auth.user.id, item.subject_id);
      onDeleted(deletedRows);
    } catch {
      setError("删除观看记录失败，请重试");
    } finally {
      setDeleting(false);
      onDeletePendingChange?.(false);
    }
  }
  return <div className="playback-record">
    <div className="playback-record-row">
      <Link className="recent-playback-card" to={progressWatchUrl(item)}>
        {item.cover ? <img src={bangumiImageUrl(item.cover, "card")} alt="" loading="lazy" decoding="async" /> : <span className="recent-playback-cover-placeholder" aria-hidden="true">番</span>}
        <div className="recent-playback-info"><strong>{item.title}</strong><span>第 {item.episode_sort} 集{item.position_seconds !== null ? ` · ${formatPosition(item.position_seconds)}` : " · 最近打开"}</span>
          {item.position_seconds !== null && item.duration_seconds !== null && item.duration_seconds > 0 ?
            <progress className="recent-playback-progress" value={Math.max(0, Math.min(item.position_seconds, item.duration_seconds))} max={item.duration_seconds} aria-label={`${item.title}观看进度`} /> : null}
        </div>
        <span className="recent-playback-play" aria-hidden="true">▶</span>
      </Link>
      {onDeleted ? <button type="button" className="playback-record-delete" aria-label={`删除《${item.title}》的观看记录`}
        disabled={deleting || deleteDisabled} onClick={() => void deleteRecord()}>
        <Trash2 size={16} aria-hidden="true" /><span>{deleting ? "删除中…" : "删除"}</span>
      </button> : null}
    </div>
    {error ? <p role="alert" className="playback-record-error">{error}</p> : null}
  </div>;
}
