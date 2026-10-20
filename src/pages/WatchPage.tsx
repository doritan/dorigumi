import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, Download, MoreHorizontal, RefreshCw, Repeat2 } from "lucide-react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  getSubject,
  getVideoEpisodeLines,
  searchVideoResources,
  resolveVideoEpisodeSource
} from "../api/client";
import { StateBlock } from "../components/StateBlock";
import { createDownloadJob } from "../api/downloads";
import { resolveNativePlayback } from "../api/nativePlayback";
import { ResumePlayer } from "../components/ResumePlayer";
import { WatchSourcePicker } from "../components/WatchSourcePicker";
import { loadSourceEpisodes, matchSourceEpisodes, sourceEpisodeNumber, sourceLineId, sourceLineLabel, pickSourceEpisode } from "../lib/playback/sourceEpisodes";
import { useAuth } from "../contexts/AuthContext";
import {
  getSubjectUserState,
  markEpisodeWatched
} from "../lib/following/followingService";
import type { AnimeDetail, Episode } from "../types/anime";
import type { VideoEpisodeSource, VideoPlaybackResolution, VideoSourceGroup, VideoSourceResult } from "../types/video";
import { VIDEO_SOURCE_CATALOG, type VideoEpisodeLine } from "../types/video";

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

function episodeLabel(episode: Episode): string {
  return `${episode.sort}. ${episode.nameCn || episode.name || "未命名"}`;
}

function comparableTitle(title: string): string {
  return title.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{S}\s]/gu, "");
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
  const ageDownloadEnabled = import.meta.env.VITE_AGE_DOWNLOAD_ENABLED !== "false";
  const detailUrl = searchParams.get("detailUrl") ?? "";
  const sourceLabel = searchParams.get("sourceLabel") ?? sourceId;
  const resourceTitle = searchParams.get("resourceTitle") ?? "";
  const [subjectState, setSubjectState] = useState<LoadState<AnimeDetail>>(() => loadingState());
  const [sourceEpisodesState, setSourceEpisodesState] = useState<LoadState<VideoEpisodeSource[]>>(() => idleState());
  const [episodeLinesState, setEpisodeLinesState] = useState<LoadState<{ key: string; lines: VideoEpisodeLine[] }>>(() => idleState());
  const [playbackState, setPlaybackState] = useState<LoadState<VideoPlaybackResolution>>(() => idleState());
  const [playbackReloadKey, setPlaybackReloadKey] = useState(0);
  const [watchedEpisodeIds, setWatchedEpisodeIds] = useState<Set<number>>(() => new Set());
  const [watchStatusMessage, setWatchStatusMessage] = useState<string | null>(null);
  const [downloadMessage, setDownloadMessage] = useState<string | null>(null);
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [downloadChoice, setDownloadChoice] = useState<{ wholeSeason: boolean; group: VideoSourceGroup } | null>(null);
  const [showMoreActions, setShowMoreActions] = useState(false);
  const markedEpisodeRef = useRef<string | null>(null);
  const episodeRailRef = useRef<HTMLDivElement | null>(null);
  const [showSourcePicker, setShowSourcePicker] = useState(false);
  const [loadedSourceKey, setLoadedSourceKey] = useState("");
  const [resolvedKey, setResolvedKey] = useState("");
  const positionRef = useRef<number | undefined>(undefined);
  const nativeRetries = useRef({ key: "", count: 0 });
  const [iframeFallbackKey, setIframeFallbackKey] = useState("");
  const sourceKey = `${sourceId}:${detailUrl}`;
  const manualSourceUrl = searchParams.get("sourceEpisodeUrl");
  const preferredLineId = searchParams.get("sourceLineId");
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
  const subjectEpisodes = subjectState.status === "success" ? subjectState.data.episodes : undefined;

  useEffect(() => {
    if (!showMoreActions) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setShowMoreActions(false);
    }
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [showMoreActions]);

  useEffect(() => {
    const currentButton = episodeRailRef.current?.querySelector<HTMLButtonElement>('[aria-current="true"]');
    currentButton?.scrollIntoView?.({ block: "nearest", inline: "center" });
  }, [currentEpisode?.id]);

  const defaultSourceEpisode = useMemo(() => {
    if (sourceEpisodesState.status !== "success" || !currentEpisode || loadedSourceKey !== sourceKey) return null;
    return pickSourceEpisode(sourceEpisodesState.data, currentEpisode, null, subjectEpisodes);
  }, [currentEpisode, subjectEpisodes, sourceEpisodesState, loadedSourceKey, sourceKey]);
  const hasEpisodeLines = Boolean(VIDEO_SOURCE_CATALOG.find(source => source.sourceId === sourceId)?.episodeLines);
  const episodeLinesKey = `${sourceKey}:${defaultSourceEpisode?.url}`;
  const episodeLinesLoading = hasEpisodeLines && defaultSourceEpisode &&
    (episodeLinesState.status === "idle" || episodeLinesState.status === "loading" ||
      episodeLinesState.status === "success" && episodeLinesState.data.key !== episodeLinesKey);

  useEffect(() => {
    if (auth.status !== "authenticated" || !hasEpisodeLines || !defaultSourceEpisode) {
      setEpisodeLinesState(idleState());
      return;
    }
    let active = true;
    const abort = new AbortController();
    setEpisodeLinesState(loadingState());
    void getVideoEpisodeLines(sourceId, defaultSourceEpisode.url, abort.signal).then(lines => {
      if (active) setEpisodeLinesState({ status: "success", data: { key: episodeLinesKey, lines }, error: null });
    }).catch((error: unknown) => {
      if (active) setEpisodeLinesState({ status: "error", data: null, error: error instanceof Error ? error : new Error(String(error)) });
    });
    return () => { active = false; abort.abort(); };
  }, [auth.status, hasEpisodeLines, sourceId, defaultSourceEpisode, episodeLinesKey, playbackReloadKey]);

  const currentEpisodeLines = useMemo(() => {
    if (!currentEpisode || sourceEpisodesState.status !== "success" || loadedSourceKey !== sourceKey) return [];
    if (hasEpisodeLines && defaultSourceEpisode && episodeLinesState.status === "success" &&
        episodeLinesState.data.key === episodeLinesKey && episodeLinesState.data.lines.length) {
      return episodeLinesState.data.lines.map(line => ({ ...defaultSourceEpisode, ...line }));
    }
    return matchSourceEpisodes(sourceEpisodesState.data, currentEpisode, subjectEpisodes);
  }, [currentEpisode, subjectEpisodes, sourceEpisodesState, loadedSourceKey, sourceKey, hasEpisodeLines, defaultSourceEpisode, episodeLinesState, episodeLinesKey]);

  const sourceEpisode = useMemo(() => {
    if (sourceEpisodesState.status !== "success" || !currentEpisode || loadedSourceKey !== sourceKey || episodeLinesLoading) return null;
    if (manualSourceUrl) {
      const selected = (hasEpisodeLines && manualSourceUrl === defaultSourceEpisode?.url ? currentEpisodeLines[0]
        : currentEpisodeLines.find(episode => episode.url === manualSourceUrl)) ??
        sourceEpisodesState.data.find(episode => episode.url === manualSourceUrl);
      if (selected) return selected;
      // A failed line-list request must not discard a saved provider selection.
      if (hasEpisodeLines && defaultSourceEpisode && episodeLinesState.status === "error") {
        try {
          const url = new URL(manualSourceUrl);
          const lineId = url.searchParams.get("dorigumiLine");
          url.searchParams.delete("dorigumiLine");
          if (url.href === defaultSourceEpisode.url) return { ...defaultSourceEpisode, url: manualSourceUrl, lineId: lineId ?? undefined };
        } catch { /* An invalid saved URL remains unmatched. */ }
      }
      return null;
    }
    return currentEpisodeLines.find(episode => preferredLineId && sourceLineId(episode) === preferredLineId) ?? currentEpisodeLines[0] ?? null;
  }, [currentEpisode, sourceEpisodesState, loadedSourceKey, sourceKey, episodeLinesLoading, manualSourceUrl,
    currentEpisodeLines, preferredLineId, hasEpisodeLines, defaultSourceEpisode, episodeLinesState]);
  const playbackRequestKey = `${sourceKey}:${currentEpisode?.id}:${sourceEpisode?.url}:${playbackReloadKey}`;
  const playbackSelectionKey = `${auth.user?.id}:${sourceKey}:${currentEpisode?.id}:${sourceEpisode?.url}`;
  const supportsNativeResume = sourceId === "age" || sourceId === "dmbus";
  const playbackReady = playbackState.status === "success" && resolvedKey === playbackRequestKey;

  useEffect(() => {
    if (auth.status !== "authenticated" || !sourceId || !sourceEpisode) {
      setPlaybackState(idleState());
      return;
    }

    let active = true;
    const abort = new AbortController();
    setPlaybackState(loadingState());

    const request = supportsNativeResume && iframeFallbackKey !== playbackSelectionKey
      ? resolveNativePlayback(auth.client, sourceId, sourceEpisode.url, abort.signal)
      : resolveVideoEpisodeSource(sourceId, sourceEpisode.url);
    void request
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
      abort.abort();
    };
  }, [auth.client, auth.status, playbackReloadKey, sourceEpisode, sourceId, playbackRequestKey, playbackSelectionKey, supportsNativeResume, iframeFallbackKey]);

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
    if ((manualSourceUrl || preferredLineId) && sourceEpisode && sourceEpisodesState.status === "success") {
      const lineId = preferredLineId ?? sourceLineId(sourceEpisode);
      if (lineId) params.set("sourceLineId", lineId);
      if (!hasEpisodeLines) {
        const nextLine = pickSourceEpisode(sourceEpisodesState.data, nextEpisode, lineId, subjectEpisodes);
        if (nextLine) params.set("sourceEpisodeUrl", nextLine.url);
      }
    }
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
    const selected = currentEpisodeLines.find(episode => episode.url === url) ??
      (sourceEpisodesState.status === "success" ? sourceEpisodesState.data.find(episode => episode.url === url) : undefined);
    const lineId = selected ? sourceLineId(selected) : null;
    if (lineId) params.set("sourceLineId", lineId);
    else params.delete("sourceLineId");
    navigate(`/watch/${subjectId}/${episodeId}?${params}`, { replace: true, state: { resumeAt: positionRef.current } });
  }

  function goToSubject() {
    navigate(`/subject/${subjectId}`);
  }

  function refreshPlayback() {
    nativeRetries.current = { key: playbackSelectionKey, count: 0 };
    setIframeFallbackKey("");
    reloadPlayback();
  }

  function reloadPlayback() {
    if ((!sourceEpisode && !(hasEpisodeLines && episodeLinesState.status === "error")) || playbackState.status === "loading") {
      return;
    }

    setShowMoreActions(false);
    setPlaybackReloadKey((currentKey) => currentKey + 1);
    navigate(`${location.pathname}${location.search}`, { replace: true, state: { resumeAt: positionRef.current } });
  }

  function retryNativePlayback() {
    if (nativeRetries.current.key !== playbackSelectionKey) nativeRetries.current = { key: playbackSelectionKey, count: 0 };
    nativeRetries.current.count++;
    if (nativeRetries.current.count >= 2) setIframeFallbackKey(playbackSelectionKey);
    reloadPlayback();
  }

  async function queueDownload(
    targetSourceId: "age" | "dmbus",
    targetDetailUrl: string,
    targetTitle: string,
    available: VideoEpisodeSource[],
    anchor: VideoEpisodeSource | null,
    wholeSeason: boolean
  ) {
    if (!anchor) throw new Error(`动漫巴士暂无第 ${currentEpisode?.sort ?? "当前"} 集，请确认下载资源。`);
    const line = available.filter((episode) =>
      episode.lineName === anchor.lineName && episode.sourceOrder === anchor.sourceOrder
    );
    const regular = line.filter((episode) => sourceEpisodeNumber(episode) !== null);
    const selected = wholeSeason
      ? Array.from(new Map(regular.map((episode) => [sourceEpisodeNumber(episode), episode])).values())
      : [anchor];
    if (selected.length === 0) throw new Error("当前线路没有可批量下载的常规分集");
    await createDownloadJob(auth.client, {
      sourceId: targetSourceId, detailUrl: targetDetailUrl, title: targetTitle,
      episodeUrls: selected.map((episode) => episode.url)
    });
    navigate("/downloads");
  }

  async function startDownload(wholeSeason: boolean, useCurrentSource = false) {
    if (subjectState.status !== "success" || !currentEpisode || downloadBusy) return;
    setShowMoreActions(false);
    setDownloadBusy(true);
    setDownloadMessage(null);
    try {
      if (useCurrentSource || sourceId === "dmbus") {
        if ((sourceId !== "age" && sourceId !== "dmbus") ||
          sourceEpisodesState.status !== "success" || !sourceEpisode) {
          throw new Error("当前视频源的分集尚未准备好，请稍后重试。");
        }
        await queueDownload(sourceId, detailUrl, resourceTitle || subjectState.data.title,
          sourceEpisodesState.data, sourceEpisode, wholeSeason);
        return;
      }

      const [group] = await searchVideoResources(subjectState.data.title, subjectState.data.originalTitle, "dmbus");
      if (!group?.results.length) throw new Error(group?.message || "动漫巴士暂未找到可下载资源。");
      const titles = [subjectState.data.title, subjectState.data.originalTitle]
        .filter((title): title is string => Boolean(title)).map(comparableTitle);
      const exact = group.results.filter((resource) => titles.includes(comparableTitle(resource.title)));
      if (exact.length !== 1) {
        setDownloadChoice({ wholeSeason, group });
        return;
      }
      const resource = exact[0];
      const available = await loadSourceEpisodes("dmbus", resource.detailUrl, true);
      await queueDownload("dmbus", resource.detailUrl, resource.title, available,
        pickSourceEpisode(available, currentEpisode, null, subjectEpisodes), wholeSeason);
    } catch (error) {
      setDownloadMessage(error instanceof Error ? error.message : "创建下载任务失败");
    } finally {
      setDownloadBusy(false);
    }
  }

  async function downloadChosenResource(resource: VideoSourceResult) {
    if (resource.sourceId !== "dmbus" || !downloadChoice || !currentEpisode || downloadBusy) return;
    const { wholeSeason } = downloadChoice;
    setDownloadChoice(null);
    setDownloadBusy(true);
    setDownloadMessage(null);
    try {
      const available = await loadSourceEpisodes("dmbus", resource.detailUrl, true);
      await queueDownload("dmbus", resource.detailUrl, resource.title, available,
        pickSourceEpisode(available, currentEpisode, null, subjectEpisodes), wholeSeason);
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
  const episodeName = currentEpisode.nameCn || currentEpisode.name || "未命名";
  const canDownloadCurrentSource = sourceId === "age" && ageDownloadEnabled && sourceEpisode;

  return (
    <main className="page-stack watch-page">
      <div className="watch-topline">
        <button type="button" className="watch-back-button" onClick={goToSubject}>
          <ArrowLeft size={18} aria-hidden="true" />
          <span>返回详情</span>
        </button>
        <div className="watch-more-control">
          <button type="button" className="watch-more-trigger" aria-expanded={showMoreActions}
            aria-controls="watch-more-panel" onClick={() => setShowMoreActions((value) => !value)}>
            <MoreHorizontal size={20} aria-hidden="true" /><span>更多操作</span>
          </button>
          {showMoreActions ? (
            <>
              <button type="button" className="watch-more-backdrop" aria-label="关闭更多操作" onClick={() => setShowMoreActions(false)} />
              <div id="watch-more-panel" className="watch-more-panel" role="group" aria-label="播放与下载操作">
                <button type="button" className="watch-refresh-button" onClick={refreshPlayback}
                  disabled={!sourceEpisode || playbackState.status === "loading"}>
                  <RefreshCw size={18} aria-hidden="true" />刷新播放器
                </button>
                <button type="button" className="watch-refresh-button" disabled={downloadBusy} onClick={() => void startDownload(false)}>
                  <Download size={18} aria-hidden="true" />下载本集 · 动漫巴士
                </button>
                <button type="button" className="watch-refresh-button" disabled={downloadBusy} onClick={() => void startDownload(true)}>
                  <Download size={18} aria-hidden="true" />整季下载 · 动漫巴士
                </button>
                {canDownloadCurrentSource ? (
                  <>
                    <button type="button" className="watch-refresh-button" disabled={downloadBusy} onClick={() => void startDownload(false, true)}>
                      <Download size={18} aria-hidden="true" />使用当前源下载本集
                    </button>
                    <button type="button" className="watch-refresh-button" disabled={downloadBusy} onClick={() => void startDownload(true, true)}>
                      <Download size={18} aria-hidden="true" />使用当前源整季下载
                    </button>
                  </>
                ) : null}
                <button type="button" className="watch-refresh-button" onClick={() => navigate("/downloads")}>
                  <Download size={18} aria-hidden="true" />下载管理
                </button>
              </div>
            </>
          ) : null}
        </div>
      </div>
      <div className="watch-layout">
        <div className="watch-viewer">
          <header className="watch-heading">
            <h1>{anime.title}</h1>
            <p>第 {currentEpisode.sort} 集 · {episodeName}</p>
          </header>
          {downloadBusy ? <p className="form-message" role="status">正在准备下载资源…</p> : null}
          {downloadMessage ? <p className="form-message" role="alert">{downloadMessage}</p> : null}
          <section className="watch-player-panel" aria-label="视频播放器">
            {sourceEpisodesState.status === "loading" || episodeLinesLoading || playbackState.status === "loading" ? (
              <div className="watch-player-placeholder">正在加载视频...</div>
            ) : null}

            {sourceEpisodesState.status === "error" ? (
              <div className="watch-player-placeholder">视频源集数加载失败，请稍后重试。</div>
            ) : null}

            {sourceEpisodesState.status === "success" && !sourceEpisode && !episodeLinesLoading ? (
              <div className="watch-player-placeholder">
                <p>{manualSourceUrl && currentEpisodeLines.length ? "所选线路已失效，请选择本集其他线路。"
                  : `当前视频源没有匹配到这一集。请切换视频源，或确认下面的资源对应第 ${currentEpisode.sort} 集后手动选择。`}</p>
                {!currentEpisodeLines.length ? <div className="source-manual-episodes">
                  {sourceEpisodesState.data.map((episode) => <button type="button" key={episode.url} onClick={() => selectSourceEpisode(episode.url)}>
                    {episode.title}{episode.lineName ? ` · ${episode.lineName}` : ""}
                  </button>)}
                </div> : null}
              </div>
            ) : null}

            {playbackState.status === "error" ? (
              <div className="watch-player-placeholder" role="alert">{playbackState.error.message.includes("登录")
                ? playbackState.error.message : "播放地址解析失败，请稍后重试。"}</div>
            ) : null}

            {playbackReady && playbackState.status === "success" && auth.user && sourceEpisode ? (
              <ResumePlayer key={`${auth.user.id}:${currentEpisode.id}:${sourceKey}:${playbackElementKey}`}
                client={auth.client} record={{ user_id: auth.user.id, subject_id: anime.id, episode_id: currentEpisode.id,
                  episode_sort: currentEpisode.sort, title: anime.title, cover: anime.cover, source_id: sourceId,
                  detail_url: detailUrl, source_label: sourceLabel, resource_title: resourceTitle,
                  source_episode_url: sourceEpisode.url }}
                isHls={isHlsPlayback} videoUrl={videoUrl} title={`${anime.title} ${episodeLabel(currentEpisode)}`}
                iframeUrl={playbackState.data.kind === "iframe" ? playbackState.data.iframeUrl : undefined}
                resumeAt={resumeAt} allowLegacyResume={!manualSourceUrl}
                onPlaybackError={supportsNativeResume && playbackState.data.kind === "video" ? retryNativePlayback : undefined}
                onPosition={(position) => { positionRef.current = position; }} />
            ) : null}
            {playbackReady && playbackState.status === "success" && supportsNativeResume && playbackState.data.kind === "iframe"
              ? <p className="playback-sync-note" role="status">此线路仅记录集数，暂不支持按时间续播。</p> : null}
            {hasEpisodeLines && episodeLinesState.status === "error"
              ? <p className="playback-sync-note" role="status">线路列表暂时无法加载，仍可尝试当前线路或刷新播放器。</p> : null}
            {preferredLineId && sourceEpisode && sourceLineId(sourceEpisode) !== preferredLineId
              ? <p className="playback-sync-note" role="status">所选线路暂无本集，已使用{sourceLineLabel(sourceEpisode, currentEpisodeLines)}。</p> : null}
            {currentEpisodeLines.length > 1 ? (
              <div className="source-manual-episodes" role="group" aria-label="当前集播放线路">
                {currentEpisodeLines.map(episode => <button type="button" key={episode.url}
                  aria-pressed={episode.url === sourceEpisode?.url} onClick={() => selectSourceEpisode(episode.url)}>
                  {sourceLineLabel(episode, currentEpisodeLines)}
                </button>)}
              </div>
            ) : null}
          </section>
          <div className="watch-source-bar">
            <div>
              <span>当前视频源</span>
              <strong>{sourceLabel || sourceId}</strong>
              {resourceTitle ? <small>{resourceTitle}</small> : null}
            </div>
            <button type="button" className="watch-refresh-button watch-source-button" onClick={() => setShowSourcePicker(true)}>
              <Repeat2 size={18} aria-hidden="true" />切换视频源<ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        </div>

        <section className="watch-detail" aria-label="集数列表">
          <div className="watch-episodes-heading">
            <h2>选集</h2>
            <span className="watch-episodes-count">共 {episodes.length} 集</span>
          </div>
          <div ref={episodeRailRef} className="watch-episode-rail" aria-label="快速选集">
            {episodes.map((episode) => (
              <button type="button" key={episode.id}
                className={[
                  episode.id === currentEpisode.id ? "current" : "",
                  watchedEpisodeIds.has(episode.id) ? "watched" : ""
                ].filter(Boolean).join(" ")}
                aria-current={episode.id === currentEpisode.id ? "true" : undefined}
                aria-label={`${episode.sort} ${episode.nameCn || episode.name || "未命名"}${watchedEpisodeIds.has(episode.id) ? " 已看" : ""}`}
                onClick={() => openEpisode(episode)}>
                <strong>{episode.sort}</strong>
                {watchedEpisodeIds.has(episode.id) ? <span aria-hidden="true">已看</span> : null}
              </button>
            ))}
          </div>
          <p className="watch-current-episode">
            第 {currentEpisode.sort} 集 · {episodeName}
            {watchedEpisodeIds.has(currentEpisode.id) ? <span>已看</span> : null}
          </p>
          <button type="button" className="watch-more-card" aria-label="打开播放与下载选项"
            aria-expanded={showMoreActions} aria-controls="watch-more-panel" onClick={() => setShowMoreActions((value) => !value)}>
            <MoreHorizontal size={20} aria-hidden="true" />
            <span><strong>更多操作</strong><small>刷新播放器、动漫巴士下载、下载管理</small></span>
            <ChevronRight size={20} aria-hidden="true" />
          </button>
          {watchStatusMessage ? <p className="form-message" role="status">{watchStatusMessage}</p> : null}
          <div className="watch-episode-grid" aria-label="全部集数">
            {episodes.map((episode) => (
              <button type="button" key={episode.id}
                className={[
                  episode.id === currentEpisode.id ? "current" : "",
                  watchedEpisodeIds.has(episode.id) ? "watched" : ""
                ].filter(Boolean).join(" ")}
                aria-current={episode.id === currentEpisode.id ? "true" : undefined}
                aria-label={`${episode.sort} ${episode.nameCn || episode.name || "未命名"}${watchedEpisodeIds.has(episode.id) ? " 已看" : ""}`}
                onClick={() => openEpisode(episode)}>
                <strong>{episode.sort}</strong>
                <span>{episode.nameCn || episode.name || "未命名"}</span>
              </button>
            ))}
          </div>
        </section>
      </div>
      {showSourcePicker ? <WatchSourcePicker anime={anime} episode={currentEpisode} sourceId={sourceId}
        onSelect={switchSource} onClose={() => setShowSourcePicker(false)} /> : null}
      {downloadChoice ? <WatchSourcePicker anime={anime} episode={currentEpisode} sourceId="dmbus"
        purpose="download" initialGroup={downloadChoice.group}
        onSelect={(resource) => void downloadChosenResource(resource)} onClose={() => setDownloadChoice(null)} /> : null}
    </main>
  );
}
