import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, RefreshCw } from "lucide-react";
import Hls from "hls.js";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  getSubject,
  getVideoResourceEpisodes,
  resolveVideoEpisodeSource
} from "../api/client";
import { StateBlock } from "../components/StateBlock";
import { useAuth } from "../contexts/AuthContext";
import {
  getSubjectUserState,
  markEpisodeWatched
} from "../lib/following/followingService";
import type { AnimeDetail, Episode } from "../types/anime";
import type { VideoEpisodeSource, VideoPlaybackResolution } from "../types/video";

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
  return (
    episodes.find((episode) => episode.sort === currentEpisode.sort) ??
    episodes[currentEpisode.sort - 1] ??
    episodes[0] ??
    null
  );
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

  const params = new URLSearchParams({ sourceId, episodeUrl });
  return `/api/video-sources/proxy?${params}`;
}

function HlsVideo({ isHls, videoUrl }: { isHls: boolean; videoUrl: string }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !videoUrl) return;

    if (isHls && Hls.isSupported() && !video.canPlayType("application/vnd.apple.mpegurl")) {
      const hls = new Hls();
      hls.loadSource(videoUrl);
      hls.attachMedia(video);
      return () => {
        hls.destroy();
        video.removeAttribute("src");
      };
    }

    video.src = videoUrl;
    return () => {
      video.removeAttribute("src");
    };
  }, [isHls, videoUrl]);

  return <video ref={videoRef} className="watch-video" controls playsInline autoPlay />;
}

export function WatchPage() {
  const { subjectId = "", episodeId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const auth = useAuth();
  const sourceId = searchParams.get("sourceId") ?? "";
  const detailUrl = searchParams.get("detailUrl") ?? "";
  const sourceLabel = searchParams.get("sourceLabel") ?? sourceId;
  const resourceTitle = searchParams.get("resourceTitle") ?? "";
  const [subjectState, setSubjectState] = useState<LoadState<AnimeDetail>>(() => loadingState());
  const [sourceEpisodesState, setSourceEpisodesState] = useState<LoadState<VideoEpisodeSource[]>>(() => idleState());
  const [playbackState, setPlaybackState] = useState<LoadState<VideoPlaybackResolution>>(() => idleState());
  const [playbackReloadKey, setPlaybackReloadKey] = useState(0);
  const [watchedEpisodeIds, setWatchedEpisodeIds] = useState<Set<number>>(() => new Set());
  const [watchStatusMessage, setWatchStatusMessage] = useState<string | null>(null);
  const markedEpisodeRef = useRef<string | null>(null);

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

    void getVideoResourceEpisodes(sourceId, detailUrl)
      .then((data) => {
        if (active) setSourceEpisodesState({ status: "success", data, error: null });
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
    if (sourceEpisodesState.status !== "success" || !currentEpisode) return null;
    return pickSourceEpisode(sourceEpisodesState.data, currentEpisode);
  }, [currentEpisode, sourceEpisodesState]);

  useEffect(() => {
    if (auth.status !== "authenticated" || !sourceId || !sourceEpisode) {
      setPlaybackState(idleState());
      return;
    }

    let active = true;
    setPlaybackState(loadingState());

    void resolveVideoEpisodeSource(sourceId, sourceEpisode.url)
      .then((data) => {
        if (active) setPlaybackState({ status: "success", data, error: null });
      })
      .catch((error: unknown) => {
        const normalized = error instanceof Error ? error : new Error(String(error));
        if (active) setPlaybackState({ status: "error", data: null, error: normalized });
      });

    return () => {
      active = false;
    };
  }, [auth.status, playbackReloadKey, sourceEpisode, sourceId]);

  useEffect(() => {
    if (
      auth.status !== "authenticated" ||
      !auth.user ||
      subjectState.status !== "success" ||
      playbackState.status !== "success" ||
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
  }, [auth.client, auth.status, auth.user, currentEpisode, playbackState, subjectState]);

  function openEpisode(nextEpisode: Episode) {
    if (subjectState.status !== "success") {
      return;
    }

    const params = new URLSearchParams(searchParams);
    navigate(`/watch/${subjectState.data.id}/${nextEpisode.id}?${params}`, { replace: true });
  }

  function goToSubject() {
    navigate(`/subject/${subjectId}`);
  }

  function refreshPlayback() {
    if (!sourceEpisode || playbackState.status === "loading") {
      return;
    }

    setPlaybackReloadKey((currentKey) => currentKey + 1);
  }

  if (auth.status === "loading") {
    return <StateBlock title="正在确认登录状态" />;
  }

  if (auth.status !== "authenticated") {
    return <StateBlock title="未登录无法观看" detail="请先登录后再进入播放页面。" />;
  }

  if (!sourceId || !detailUrl) {
    return <StateBlock title="请选择视频源" detail="请从番剧详情页点击开始播放后选择资源。" />;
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
        <button
          type="button"
          className="watch-refresh-button"
          onClick={refreshPlayback}
          disabled={!sourceEpisode || playbackState.status === "loading"}
        >
          <RefreshCw size={18} aria-hidden="true" />
          <span>刷新播放器</span>
        </button>
      </div>
      <section className="watch-player-panel" aria-label="视频播放器">
        {sourceEpisodesState.status === "loading" || playbackState.status === "loading" ? (
          <div className="watch-player-placeholder">正在加载视频...</div>
        ) : null}

        {sourceEpisodesState.status === "error" ? (
          <div className="watch-player-placeholder">视频源集数加载失败，请稍后重试。</div>
        ) : null}

        {sourceEpisodesState.status === "success" && !sourceEpisode ? (
          <div className="watch-player-placeholder">当前视频源没有匹配到这一集。</div>
        ) : null}

        {playbackState.status === "error" ? (
          <div className="watch-player-placeholder">播放地址解析失败，请稍后重试。</div>
        ) : null}

        {playbackState.status === "success" && playbackState.data.kind === "video" ? (
          <HlsVideo key={playbackElementKey} isHls={isHlsPlayback} videoUrl={videoUrl} />
        ) : null}

        {playbackState.status === "success" && playbackState.data.kind === "iframe" ? (
          <iframe
            key={playbackElementKey}
            className="watch-iframe"
            src={playbackState.data.iframeUrl}
            title={`${anime.title} ${episodeLabel(currentEpisode)}`}
            allow="autoplay; fullscreen; picture-in-picture"
            referrerPolicy="no-referrer"
            allowFullScreen
          />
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
    </main>
  );
}
