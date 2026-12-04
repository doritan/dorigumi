import { useEffect, useState } from "react";
import { ArrowLeft, Download, RotateCcw, Trash2, X } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { cancelDownloadJob, deleteDownloadJob, getDownloadFileLink, listDownloadJobs, retryDownloadJob } from "../api/downloads";
import { StateBlock } from "../components/StateBlock";
import { useAuth } from "../contexts/AuthContext";
import type { DownloadJob } from "../types/download";

const statusLabels: Record<DownloadJob["status"], string> = {
  queued: "排队中", running: "下载中", complete: "已完成", failed: "失败", cancelled: "已取消"
};
const phaseLabels = { resolving: "解析中", transferring: "下载中", retry_wait: "等待重试" };

function sizeLabel(bytes: number): string {
  if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

export function DownloadsPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [jobs, setJobs] = useState<DownloadJob[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [saveLinks, setSaveLinks] = useState<Record<string, { url: string; expiresAt: string; userId: string | null }>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    window.matchMedia?.("(display-mode: standalone)").matches === true;
  const appleMobile = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  useEffect(() => {
    setJobs([]);
    setSaveLinks({});
    setNotice(null);
    if (auth.status !== "authenticated") return;
    let active = true;
    let timeout: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try {
        const data = await listDownloadJobs(auth.client);
        if (active) { setJobs(data); setError(null); }
      } catch (caught) {
        if (active) setError(caught instanceof Error ? caught.message : "无法读取下载任务");
      } finally {
        if (active) timeout = setTimeout(() => void refresh(), 3000);
      }
    };
    void refresh();
    return () => { active = false; clearTimeout(timeout); };
  }, [auth.client, auth.status, auth.user?.id]);

  async function action(job: DownloadJob, kind: "save" | "cancel" | "retry" | "delete") {
    if (kind === "delete" && !window.confirm("删除这个任务及服务器上的下载文件？本地已保存的文件不受影响。")) return;
    setBusyId(job.id);
    setError(null);
    try {
      if (kind === "save") {
        const link = await getDownloadFileLink(auth.client, job.id);
        setSaveLinks(links => ({ ...links, [job.id]: { ...link, userId: auth.user?.id ?? null } }));
      }
      if (kind === "cancel") await cancelDownloadJob(auth.client, job.id);
      if (kind === "retry") await retryDownloadJob(auth.client, job.id);
      if (kind === "delete") await deleteDownloadJob(auth.client, job.id);
      setJobs(await listDownloadJobs(auth.client));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "操作失败，请稍后重试");
    } finally {
      setBusyId(null);
    }
  }

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(new URL(url, window.location.origin).href);
      setNotice(`保存链接已复制。请粘贴到 ${appleMobile ? "Safari" : "浏览器"} 地址栏下载；链接有效期间也可用于恢复下载，请勿转发。`);
    } catch {
      setNotice(`无法复制，请长按“开始保存到设备”链接，选择拷贝链接后粘贴到 ${appleMobile ? "Safari" : "浏览器"}。`);
    }
  }

  if (auth.status === "loading") return <StateBlock title="正在确认登录状态" />;
  if (auth.status !== "authenticated") return <StateBlock title="请先登录" detail="登录后可管理下载任务。" />;

  return (
    <main className="page-stack downloads-page">
      <header className="page-heading">
        <button type="button" className="watch-back-button" onClick={() => navigate(-1)}>
          <ArrowLeft size={18} aria-hidden="true" />返回
        </button>
        <h1>下载管理</h1>
        <p>默认使用动漫巴士下载 MP4。整季完成后保存 TAR 文件，解压即可获得逐集 MP4。已完成任务的服务器缓存保留 7 天，到期自动删除任务和文件。</p>
        <p>服务器拉取与保存到设备是两步。离开页面不会取消服务器任务；保存到 iPad 时若系统暂停传输，请返回 Safari 的下载列表继续。</p>
        {standalone && appleMobile ? <p>主屏幕网页 App 的保存体验可能受系统限制。建议获取保存链接后，复制到 Safari 地址栏下载。</p> : null}
      </header>
      {error ? <p className="form-message" role="alert">{error}</p> : null}
      {notice ? <p className="download-job-note" role="status">{notice}</p> : null}
      {jobs.length === 0 && !error ? <StateBlock title="暂无下载任务" detail="在播放页选择下载本集或整季。" /> : null}
      <div className="download-job-list">
        {jobs.map((job) => {
          const done = job.episodes.filter((episode) => episode.status === "complete").length;
          const bytes = job.episodes.reduce((sum, episode) => sum + episode.bytes, 0);
          const currentRatio = job.progress?.totalBytes
            ? Math.min(1, job.progress.receivedBytes / job.progress.totalBytes)
            : 0;
          const currentPercent = job.progress?.totalBytes
            ? Math.round(currentRatio * 100)
            : null;
          const phase = job.progress?.phase ?? "transferring";
          const savedLink = saveLinks[job.id];
          const saveLink = savedLink && savedLink.userId === (auth.user?.id ?? null) && Date.parse(savedLink.expiresAt) > Date.now() ? savedLink : null;
          return (
            <article key={job.id} className="download-job">
              <div className="download-job-heading">
                <div>
                  <h2>{job.title}</h2>
                  <p>{job.sourceId === "age" ? "AGE 动漫" : "动漫巴士"} · {job.episodes.length} 集 · {job.status === "running" && job.progress ? phaseLabels[phase] : statusLabels[job.status]}</p>
                </div>
                <strong>{done}/{job.episodes.length}</strong>
              </div>
              <progress value={done + currentRatio} max={job.episodes.length} aria-label={`${job.title} 下载进度`} />
              {job.progress ? <p className="download-job-note">
                {phase === "resolving" ? "正在解析" : phase === "retry_wait" ? "等待重试" : "正在下载"} {job.progress.episodeTitle}
                {` · ${sizeLabel(job.progress.receivedBytes)}`}{job.progress.totalBytes ? ` / ${sizeLabel(job.progress.totalBytes)} · ${currentPercent}%` : ""}
                {phase === "transferring" ? ` · ${sizeLabel(job.progress.speedBytesPerSecond ?? 0)}/s` : ""}
                {job.progress.attempt ? ` · 第 ${job.progress.attempt}/${job.progress.maxAttempts} 次尝试` : ""}
                {phase === "retry_wait" && job.progress.retryAt ? ` · ${Math.max(0, Math.ceil((Date.parse(job.progress.retryAt) - Date.now()) / 1000))} 秒后重试` : ""}
                {phase === "retry_wait" && job.progress.lastError ? ` · ${job.progress.lastError}` : ""}
              </p> : null}
              <p className="download-job-note">已保存 {sizeLabel(bytes)} 到服务器临时任务目录{job.error ? ` · ${job.error}` : ""}</p>
              {job.status === "complete" && job.expiresAt ? <p className="download-job-note">服务器缓存至 {new Date(job.expiresAt).toLocaleString("zh-CN")}；到期自动删除，本地已保存的文件不受影响。</p> : null}
              <div className="download-job-actions">
                {job.status === "complete" ? saveLink ? <>
                  <a href={saveLink.url} download target="_blank" rel="noopener noreferrer"><Download size={16} aria-hidden="true" />开始保存到设备</a>
                  <button type="button" onClick={() => void copyLink(saveLink.url)}>复制保存链接</button>
                </> : <button type="button" disabled={busyId === job.id} onClick={() => void action(job, "save")}><Download size={16} aria-hidden="true" />保存到本地</button> : null}
                {(job.status === "queued" || job.status === "running") ? <button type="button" disabled={busyId === job.id} onClick={() => void action(job, "cancel")}><X size={16} aria-hidden="true" />取消</button> : null}
                {(job.status === "failed" || job.status === "cancelled") ? <button type="button" disabled={busyId === job.id} onClick={() => void action(job, "retry")}><RotateCcw size={16} aria-hidden="true" />重试</button> : null}
                {(job.status === "complete" || job.status === "failed" || job.status === "cancelled") ? <button type="button" disabled={busyId === job.id} onClick={() => void action(job, "delete")}><Trash2 size={16} aria-hidden="true" />删除任务</button> : null}
              </div>
              {job.status === "complete" && saveLink ? <p className="download-job-note">请点击“开始保存到设备”，或复制链接到 Safari。此链接有效至 {new Date(saveLink.expiresAt).toLocaleString("zh-CN")}，支持中断后续传；系统是否能后台继续取决于 iPadOS。</p> : null}
            </article>
          );
        })}
      </div>
    </main>
  );
}
