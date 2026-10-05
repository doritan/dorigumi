import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { PlaybackCard } from "../components/PlaybackCard";
import { getPlaybackHistoryPage, PLAYBACK_HISTORY_PAGE_SIZE, type PlaybackProgress } from "../lib/playback/progressService";

function HistoryList({ userId }: { userId: string }) {
  const { client } = useAuth();
  const [items, setItems] = useState<PlaybackProgress[]>([]);
  const [offset, setOffset] = useState(0);
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const nextOffset = useRef(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setFailed(false);
    void getPlaybackHistoryPage(client, userId, offset).then((rows) => {
      if (!active) return;
      nextOffset.current = offset + rows.length;
      setItems((previous) => {
        const seen = new Set(previous.map((row) => row.subject_id));
        return [...previous, ...rows.filter((row) => {
          if (seen.has(row.subject_id)) return false;
          seen.add(row.subject_id);
          return true;
        })];
      });
      setHasMore(rows.length === PLAYBACK_HISTORY_PAGE_SIZE);
    }).catch(() => { if (active) setFailed(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [client, userId, offset, retry]);
  return <>
    <div className="playback-history-grid">{items.map((item) => <PlaybackCard key={item.subject_id} item={item}
      deleteDisabled={loading || deleting} onDeletePendingChange={setDeleting} onDeleted={(deletedRows) => {
        nextOffset.current = Math.max(0, nextOffset.current - deletedRows);
        setItems((previous) => previous.filter((row) => row.subject_id !== item.subject_id));
      }} />)}</div>
    {loading ? <p role="status" className="load-more-status">正在读取观看记录…</p> : null}
    {!loading && failed ? <button type="button" className="load-more-retry" disabled={deleting} onClick={() => { setLoading(true); setOffset(nextOffset.current); setRetry((value) => value + 1); }}>加载失败，点击重试</button> : null}
    {!loading && !failed && !items.length ? <p className="following-updates-empty">还没有观看记录，选一部喜欢的番开始吧。</p> : null}
    {!loading && !failed && hasMore ? <button type="button" className="load-more-retry" disabled={deleting} onClick={() => { setLoading(true); setOffset(nextOffset.current); setRetry((value) => value + 1); }}>加载更多</button> : null}
  </>;
}

export function PlaybackHistoryPage() {
  const auth = useAuth();
  return <main className="page-stack playback-history-page">
    <Link className="history-back" to="/"><ArrowLeft size={18} aria-hidden="true" />返回首页</Link>
    <header className="page-heading"><h1>继续观看</h1><p>按最近观看排序，每部番剧保留最近一次播放记录。</p></header>
    {auth.status === "loading" ? <p role="status">正在确认登录状态…</p> : auth.status === "authenticated" && auth.user
      ? <HistoryList key={auth.user.id} userId={auth.user.id} />
      : <Link className="primary-action center-action" to="/user">登录后查看观看记录</Link>}
  </main>;
}
