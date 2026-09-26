import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Download, RefreshCw } from "lucide-react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  getSubject,
  resolveVideoEpisodeSource
} from "../api/client";
import { StateBlock } from "../components/StateBlock";
import { createDownloadJob } from "../api/downloads";
import { ResumePlayer } from "../components/ResumePlayer";
import { WatchSourcePicker } from "../components/WatchSourcePicker";
import { loadSourceEpisodes, sourceEpisodeNumber } from "../lib/playback/sourceEpisodes";
import { useAuth } from "../contexts/AuthContext";
import {
  getSubjectUserState,
  markEpisodeWatched
} from "../lib/following/followingService";
import type { AnimeDetail, Episode } from "../types/anime";
import type { VideoEpisodeSource, VideoPlaybackResolution, VideoSourceResult } from "../types/video";

type LoadState<T> =
  | { status: "idle"; data: null; error: null }
  | { status: "loading"; data: null; error: null }
  | { status: "success"; data: T; error: null }
  | { status: "error"; data: null; error: Error };

function idleState<T>(): LoadState<T> {
  return { status: "idle", data: null, error: null };
}

function loadingState<T>(): LoadState<T> {
  return { status: "loading", data: null, error: null };
}

function findCurrentEpisode(anime: AnimeDetail, episodeId: string | undefined): Episode | null {
  return anime.episodes.find((episode) => String(episode.id) === episodeId) ?? null;
}

function pickSourceEpisode(episodes: VideoEpisodeSource[], currentEpisode: Episode): VideoEpisodeSource | null {
  return episodes.find((episode) => sourceEpisodeNumber(episode) === currentEpisode.sort) ?? null;
}

function episodeLabel(episode: Episode): string {
  return `${episode.sort}. ${episode.nameCn || episode.name || "未命名"}`;
}

function isHlsVideoUrl(url: string): boolean {
  return /\.m3u8(?:[?#]|$)/i.test(url);
}

function playableVideoUrl(sourceId: string, episodeUrl: string, playback: VideoPlaybackResolution): string {
  if (playback.kind !== "video" || !isHlsVideoUrl(playback.videoUrl)) {
    return playback.kind === "video" ? playback.videoUrl : "";
  }

  if (playback.proxyUrl) return playback.proxyUrl;

  const params = new URLSearchParams({ sourceId, episodeUrl });
  return `/api/video-sources/proxy?${params}`;
}

export function WatchPage() {
  const { subjectId = "", episodeId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const auth = useAuth();
  const sourceId = searchParams.get("sourceId") ?? "";
  const ageDownloadUnavailable = sourceId === "age" && import.meta.env.VITE_AGE_DOWNLOAD_ENABLED === "false";
  const detailUrl = searchParams.get("detailUrl") ?? "";
  const sourceLabel = searchParams.get("sourceLabel") ?? sourceId;
  const resourceTitle = searchParams.get("resourceTitle") ?? "";
  const [subjectState, setSubjectState] = useState<LoadState<AnimeDetail>>(() => loadingState());
  const [sourceEpisodesState, setSourceEpisodesState] = useState<LoadState<VideoEpisodeSource[]>>(() => idleState());
  const [playbackState, setPlaybackState] = useState<LoadState<VideoPlaybackResolution>>(() => idleState());
  const [playbackReloadKey, setPlaybackReloadKey] = useState(0);
  const [watchedEpisodeIds, setWatchedEpisodeIds] = useState<Set<number>>(() => new Set());
  const [watchStatusMessage, setWatchStatusMessage] = useState<string | null>(null);
  const [downloadMessage, setDownloadMessage] = useState<string | null>(null);
  const [downloadBusy, setDownloadBusy] = useState(false);
  const markedEpisodeRef = useRef<string | null>(null);
  const [showSourcePicker, setShowSourcePicker] = useState(false);
  const [loadedSourceKey, setLoadedSourceKey] = useState("");
  const [resolvedKey, setResolvedKey] = useState("");
  const positionRef = useRef<number | undefined>(undefined);
  const sourceKey = `${sourceId}:${detailUrl}`;
  const manualSourceUrl = searchParams.get("sourceEpisodeUrl");
  const resumeAtValue = (location.state as { resumeAt?: number } | null)?.resumeAt;
  const resumeAt = typeof resumeAtValue === "number" && Number.isFinite(resumeAtValue) && resumeAtValue >= 0 ? resumeAtValue : undefined;

  useEffect(() => {
    if (auth.status !== "authenticated" || !subjectId) {
      return;
    }

    let active = true;
    setSubjectState(loadingState());

    void getSubject(subjectId)
      .then((data) => {
        if (active) setSubjectState({ status: "success", data, error: null });
      })
      .catch((error: unknown) => {
        const normalized = error instanceof Error ? error : new Error(String(error));
        if (active) setSubjectState({ status: "error", data: null, error: normalized });
      });

    return () => {
      active = false;
    };
  }, [auth.status, subjectId]);

  useEffect(() => {
    if (auth.status !== "authenticated" || !auth.user || subjectState.status !== "success") {
      setWatchedEpisodeIds(new Set());
      return;
    }

    let active = true;

    void getSubjectUserState(auth.client, auth.user.id, subjectState.data.id)
      .then((state) => {
        if (active) setWatchedEpisodeIds(new Set(state.watchedEpisodeIds));
      })
      .catch(() => {
        if (active) setWatchedEpisodeIds(new Set());
      });

    return () => {
      active = false;
    };
  }, [auth.client, auth.status, auth.user, subjectState]);

  useEffect(() => {
    if (auth.status !== "authenticated" || !sourceId || !detailUrl) {
      setSourceEpisodesState(idleState());
      return;
    }

    let active = true;
    setSourceEpisodesState(loadingState());

    void loadSourceEpisodes(sourceId, detailUrl, true)
      .then((data) => {
        if (active) {
          setLoadedSourceKey(`${sourceId}:${detailUrl}`);
          setSourceEpisodesState({ status: "success", data, error: null });
        }
      })
      .catch((error: unknown) => {
        const normalized = error instanceof Error ? error : new Error(String(error));
        if (active) setSourceEpisodesState({ status: "error", data: null, error: normalized });
      });

    return () => {
      active = false;
    };
  }, [auth.status, detailUrl, sourceId]);

  const currentEpisode =
    subjectState.status === "success" ? findCurrentEpisode(subjectState.data, episodeId) : null;
  const sourceEpisode = useMemo(() => {
    if (sourceEpisodesState.status !== "success" || !currentEpisode || loadedSourceKey !== sourceKey) return null;
    if (manualSourceUrl) return sourceEpisodesState.data.find((episode) => episode.url === manualSourceUrl) ?? null;
    return pickSourceEpisode(sourceEpisodesState.data, currentEpisode);
  }, [currentEpisode, sourceEpisodesState, loadedSourceKey, sourceKey, manualSourceUrl]);
  const playbackRequestKey = `${sourceKey}:${currentEpisode?.id}:${sourceEpisode?.url}:${playbackReloadKey}`;
  const playbackReady = playbackState.status === "success" && resolvedKey === playbackRequestKey;

  useEffect(() => {
    if (auth.status !== "authenticated" || !sourceId || !sourceEpisode) {
      setPlaybackState(idleState());
      return;
    }

    let active = true;
    setPlaybackState(loadingState());

    void resolveVideoEpisodeSource(sourceId, sourceEpisode.url)
      .then((data) => {
        if (active) {
          setResolvedKey(playbackRequestKey);
          setPlaybackState({ status: "success", data, error: null });
        }
      })
      .catch((error: unknown) => {
        const normalized = error instanceof Error ? error : new Error(String(error));
        if (active) setPlaybackState({ status: "error", data: null, error: normalized });
      });

    return () => {
      active = false;
    };
  }, [auth.status, playbackReloadKey, sourceEpisode, sourceId, playbackRequestKey]);

  useEffect(() => {
    if (
      auth.status !== "authenticated" ||
      !auth.user ||
      subjectState.status !== "success" ||
      playbackState.status !== "success" ||
      !playbackReady ||
      !currentEpisode
    ) {
      return;
    }

    const markerKey = `${subjectState.data.id}:${currentEpisode.id}`;
    if (markedEpisodeRef.current === markerKey) {
      return;
    }

    markedEpisodeRef.current = markerKey;
    void markEpisodeWatched(auth.client, auth.user.id, subjectState.data.id, currentEpisode)
      .then(() => {
        setWatchedEpisodeIds((current) => {
          const next = new Set(current);
          next.add(currentEpisode.id);
          return next;
        });
        setWatchStatusMessage(null);
      })
      .catch(() => {
        markedEpisodeRef.current = null;
        setWatchStatusMessage("保存观看记录失败，请稍后重试。");
      });
  }, [auth.client, auth.status, auth.user, currentEpisode, playbackState, subjectState, playbackReady]);

  function openEpisode(nextEpisode: Episode) {
    if (subjectState.status !== "success") {
      return;
    }

    const params = new URLSearchParams(searchParams);
    params.delete("sourceEpisodeUrl");
    positionRef.current = undefined;
    navigate(`/watch/${subjectState.data.id}/${nextEpisode.id}?${params}`, { replace: true, state: null });
  }

  function switchSource(resource: VideoSourceResult) {
    const params = new URLSearchParams({ sourceId: resource.sourceId, detailUrl: resource.detailUrl,
      sourceLabel: resource.sourceLabel, resourceTitle: resource.title });
    setShowSourcePicker(false);
    navigate(`/watch/${subjectId}/${episodeId}?${params}`, { replace: true, state: { resumeAt: positionRef.current } });
  }

  function selectSourceEpisode(url: string) {
    const params = new URLSearchParams(searchParams);
    params.set("sourceEpisodeUrl", url);
    navigate(`/watch/${subjectId}/${episodeId}?${params}`, { replace: true, state: { resumeAt: positionRef.current } });
  }

  function goToSubject() {
    navigate(`/subject/${subjectId}`);
  }

  function refreshPlayback() {
    if (!sourceEpisode || playbackState.status === "loading") {
      return;
    }

    setPlaybackReloadKey((currentKey) => currentKey + 1);
    navigate(`${location.pathname}${location.search}`, { replace: true, state: { resumeAt: positionRef.current } });
  }

  async function startDownload(wholeSeason: boolean) {
    if (!sourceEpisode || sourceEpisodesState.status !== "success" || subjectState.status !== "success") return;
    const line = sourceEpisodesState.data.filter((episode) =>
      episode.lineName === sourceEpisode.lineName && episode.sourceOrder === sourceEpisode.sourceOrder
    );
    const regular = line.filter((episode) => sourceEpisodeNumber(episode) !== null);
    const selected = wholeSeason
      ? Array.from(new Map(regular.map((episode) => [sourceEpisodeNumber(episode), episode])).values())
      : [sourceEpisode];
    if (selected.length === 0) {
      setDownloadMessage("当前线路没有可批量下载的常规分集");
      return;
    }
    setDownloadBusy(true);
    setDownloadMessage(null);
    try {
      await createDownloadJob(auth.client, {
        sourceId, detailUrl, title: resourceTitle || subjectState.data.title,
        episodeUrls: selected.map((episode) => episode.url)
      });
      navigate("/downloads");
    } catch (error) {
      setDownloadMessage(error instanceof Error ? error.message : "创建下载任务失败");
    } finally {
      setDownloadBusy(false);
    }
  }

  if (auth.status === "loading") {
    return <StateBlock title="正在确认登录状态" />;
  }

  if (auth.status !== "authenticated") {
    return <StateBlock title="未登录无法观看" detail="请先登录后再进入播放页面。" />;
  }

  if (subjectState.status === "loading") {
    return <StateBlock title="加载中" detail="正在读取播放信息" />;
  }

  if (subjectState.status === "error") {
    return <StateBlock title="加载失败，请重试" />;
  }

  if (subjectState.status !== "success") {
    return <StateBlock title="加载中" detail="正在读取播放信息" />;
  }

  if (!currentEpisode) {
    return <StateBlock title="集数不存在" detail="请回到详情页重新选择集数。" />;
  }

  const anime = subjectState.data;
  if (!sourceId || !detailUrl) {
    return <main className="page-stack watch-page">
      <StateBlock title={`选择片源 · 第 ${currentEpisode.sort} 集`} detail={anime.title} />
      <WatchSourcePicker anime={anime} episode={currentEpisode} sourceId=""
        onSelect={switchSource} onClose={goToSubject} />
    </main>;
  }
  const episodes = Array.isArray(anime.episodes) ? anime.episodes : [];
  const playbackElementKey = `${sourceEpisode?.url ?? currentEpisode.id}:${playbackReloadKey}`;
  const videoUrl =
    playbackState.status === "success" && playbackState.data.kind === "video" && sourceEpisode
      ? playableVideoUrl(sourceId, sourceEpisode.url, playbackState.data)
      : "";
  const isHlsPlayback =
    playbackState.status === "success" && playbackState.data.kind === "video"
      ? isHlsVideoUrl(playbackState.data.videoUrl)
      : false;

  return (
    <main className="page-stack watch-page">
      <div className="watch-toolbar">
        <button type="button" className="watch-back-button" onClick={goToSubject}>
          <ArrowLeft size={18} aria-hidden="true" />
          <span>返回详情</span>
        </button>
        <button type="button" className="watch-refresh-button" onClick={() => setShowSourcePicker(true)}>切换视频源</button>
        <button
          type="button"
          className="watch-refresh-button"
          onClick={refreshPlayback}
          disabled={!sourceEpisode || playbackState.status === "loading"}
        >
          <RefreshCw size={18} aria-hidden="true" />
          <span>刷新播放器</span>
        </button>
        {(sourceId === "dmbus" || (sourceId === "age" && !ageDownloadUnavailable)) && sourceEpisode ? (
          <>
            <button type="button" className="watch-refresh-button" disabled={downloadBusy} onClick={() => void startDownload(false)}>
              <Download size={18} aria-hidden="true" />下载本集
            </button>
            <button type="button" className="watch-refresh-button" disabled={downloadBusy} onClick={() => void startDownload(true)}>
              <Download size={18} aria-hidden="true" />整季下载
            </button>
          </>
        ) : null}
        <button type="button" className="watch-refresh-button" onClick={() => navigate("/downloads")}>下载管理</button>
      </div>
      {ageDownloadUnavailable ? <p className="form-message" role="status">AGE 播放器在本站服务器暂不可达，下载暂不可用。可以切换到动漫巴士线路。</p> : null}
      {downloadMessage ? <p className="form-message" role="alert">{downloadMessage}</p> : null}
      <section className="watch-player-panel" aria-label="视频播放器">
        {sourceEpisodesState.status === "loading" || playbackState.status === "loading" ? (
          <div className="watch-player-placeholder">正在加载视频...</div>
        ) : null}

        {sourceEpisodesState.status === "error" ? (
          <div className="watch-player-placeholder">视频源集数加载失败，请稍后重试。</div>
        ) : null}

        {sourceEpisodesState.status === "success" && !sourceEpisode ? (
          <div className="watch-player-placeholder">
            <p>当前视频源没有匹配到这一集。请切换视频源，或确认下面的资源对应第 {currentEpisode.sort} 集后手动选择。</p>
            <div className="source-manual-episodes">
              {sourceEpisodesState.data.map((episode) => <button type="button" key={episode.url} onClick={() => selectSourceEpisode(episode.url)}>
                {episode.title}{episode.lineName ? ` · ${episode.lineName}` : ""}
              </button>)}
            </div>
          </div>
        ) : null}

        {playbackState.status === "error" ? (
          <div className="watch-player-placeholder">播放地址解析失败，请稍后重试。</div>
        ) : null}

        {playbackReady && playbackState.status === "success" && auth.user && sourceEpisode ? (
          <ResumePlayer key={`${auth.user.id}:${currentEpisode.id}:${sourceKey}:${playbackElementKey}`}
            client={auth.client} record={{ user_id: auth.user.id, subject_id: anime.id, episode_id: currentEpisode.id,
              episode_sort: currentEpisode.sort, title: anime.title, cover: anime.cover, source_id: sourceId,
              detail_url: detailUrl, source_label: sourceLabel, resource_title: resourceTitle,
              source_episode_url: manualSourceUrl ? sourceEpisode.url : null }}
            isHls={isHlsPlayback} videoUrl={videoUrl} title={`${anime.title} ${episodeLabel(currentEpisode)}`}
            iframeUrl={playbackState.data.kind === "iframe" ? playbackState.data.iframeUrl : undefined}
            resumeAt={resumeAt} onPosition={(position) => { positionRef.current = position; }} />
        ) : null}
      </section>

      <section className="watch-detail">
        <div className="watch-title-row">
          <div>
            <h1>{anime.title}</h1>
            <p>
              第 {currentEpisode.sort} 集
              {resourceTitle ? ` · ${resourceTitle}` : ""}
              {sourceLabel ? ` · ${sourceLabel}` : ""}
            </p>
          </div>
          {watchStatusMessage ? <span role="status">{watchStatusMessage}</span> : null}
        </div>

        <div className="watch-episode-grid" aria-label="集数列表">
          {episodes.map((episode) => (
            <button
              type="button"
              key={episode.id}
              className={[
                episode.id === currentEpisode.id ? "current" : "",
                watchedEpisodeIds.has(episode.id) ? "watched" : ""
              ]
                .filter(Boolean)
                .join(" ")}
              aria-current={episode.id === currentEpisode.id ? "true" : undefined}
              onClick={() => openEpisode(episode)}
            >
              <strong>{episode.sort}</strong>
              <span>{episode.nameCn || episode.name || "未命名"}</span>
            </button>
          ))}
        </div>
      </section>
      {showSourcePicker ? <WatchSourcePicker anime={anime} episode={currentEpisode} sourceId={sourceId}
        onSelect={switchSource} onClose={() => setShowSourcePicker(false)} /> : null}
    </main>
  );
}
