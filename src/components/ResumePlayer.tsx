import { useEffect, useRef, useState } from "react";
import type Hls from "hls.js";
import { loadHls } from "../lib/playback/hls";
import type { AppSupabaseClient } from "../lib/supabase/client";
import { getPlaybackProgress, resumePosition, savePlaybackProgress, type PlaybackProgress } from "../lib/playback/progressService";

type RecordInfo = Omit<PlaybackProgress, "position_seconds" | "duration_seconds" | "updated_at">;
type Props = {
  client: AppSupabaseClient;
  record: RecordInfo;
  videoUrl?: string;
  iframeUrl?: string;
  isHls: boolean;
  title: string;
  resumeAt?: number;
  allowLegacyResume?: boolean;
  onPosition: (position: number) => void;
  onPlaybackError?: () => void;
};

// The parent keys this component by episode, source and reload, so async work
// and media events always belong to a single playback session.
export function ResumePlayer(props: Props) {
  const [initial, setInitial] = useState<{ position: number | null; duration: number | null; canWriteVisit: boolean; notice?: string } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const snapshot = useRef<{ position: number | null; duration: number | null } | null>(null);
  const dirty = useRef(false);
  const lastSave = useRef(0);
  const restored = useRef(false);
  const metadataReady = useRef(false);
  const started = useRef(false);
  const mounted = useRef(true);
  const restoreTarget = useRef<number | null>(null);
  const restoreAttempts = useRef(0);
  const restoreTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const failed = useRef(false);

  function save() {
    if (!dirty.current || !snapshot.current) return;
    dirty.current = false;
    lastSave.current = Date.now();
    const { client, record } = propsRef.current;
    void savePlaybackProgress(client, { ...record, position_seconds: snapshot.current.position,
      duration_seconds: snapshot.current.duration, updated_at: new Date().toISOString() })
      .then(() => { if (mounted.current) setMessage(null); })
      .catch(() => {
        if (mounted.current) { dirty.current = true; setMessage("续播记录同步失败，将在下次保存时重试。"); }
      });
  }

  useEffect(() => {
    mounted.current = true;
    let active = true;
    const { client, record, resumeAt, allowLegacyResume = true } = propsRef.current;
    void getPlaybackProgress(client, record.user_id, record.subject_id, record.episode_id)
      .then((saved) => {
        if (!active) return;
        const precise = saved?.position_seconds !== null && saved?.position_seconds !== undefined &&
          Number.isFinite(saved.position_seconds) && saved.position_seconds >= 0;
        const sameResource = saved?.source_id === record.source_id && saved?.detail_url === record.detail_url;
        const legacy = sameResource && !saved?.source_episode_url && allowLegacyResume;
        const sameLine = sameResource && (legacy || saved?.source_episode_url === record.source_episode_url);
        const preciseSource = record.source_id === "age" || record.source_id === "dmbus";
        const approximate = resumeAt !== undefined && Number.isFinite(resumeAt) && resumeAt >= 0;
        setInitial({ position: approximate ? resumeAt : !preciseSource || sameLine ? saved?.position_seconds ?? null : null,
          duration: !preciseSource || sameLine ? saved?.duration_seconds ?? null : null, canWriteVisit: !precise,
          notice: approximate ? sameLine ? undefined : "已按切换前的时间近似接续，线路差异可能导致时间偏移。"
            : preciseSource && legacy && precise ? "旧记录未保存播放线路，按当前默认线路尝试续播。" : undefined });
      })
      .catch(() => {
        if (active) { setMessage("续播记录读取失败，本次从头播放。"); setInitial({ position: resumeAt ?? null, duration: null, canWriteVisit: false }); }
      });
    const flush = () => { if (videoRef.current) capture(videoRef.current, true); save(); };
    const hidden = () => { if (document.visibilityState === "hidden") flush(); };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      active = false;
      mounted.current = false;
      flush();
      if (restoreTimer.current) clearTimeout(restoreTimer.current);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !props.videoUrl) return;
    let active = true;
    let hls: Hls | undefined;
    if (props.isHls && !video.canPlayType("application/vnd.apple.mpegurl")) {
      void loadHls().then(Hls => {
        if (!active) return;
        if (Hls.isSupported()) {
          hls = new Hls();
          hls.loadSource(props.videoUrl!);
          hls.attachMedia(video);
        } else video.src = props.videoUrl!;
      }).catch(() => {
        if (!active) return;
        hls?.destroy();
        hls = undefined;
        setMessage("播放地址解析失败，请稍后重试。");
        playbackError();
      });
    } else video.src = props.videoUrl;
    return () => { active = false; hls?.destroy(); video.removeAttribute("src"); };
  }, [props.isHls, props.videoUrl]);

  useEffect(() => {
    if (initial && videoRef.current) startPlayback(videoRef.current);
  }, [initial]);

  function capture(video: HTMLVideoElement, force = false) {
    if (!restored.current || failed.current || video.seeking || !Number.isFinite(video.duration) || video.duration <= 0 || !Number.isFinite(video.currentTime)) return;
    snapshot.current = { position: Math.max(0, video.currentTime), duration: video.duration };
    propsRef.current.onPosition(video.currentTime);
    dirty.current = true;
    if (force || Date.now() - lastSave.current >= 10_000) save();
  }

  function confirmRestore(video: HTMLVideoElement) {
    if (failed.current || restoreTarget.current === null || video.seeking || Math.abs(video.currentTime - restoreTarget.current) > 1) return false;
    if (restoreTimer.current) clearTimeout(restoreTimer.current);
    restored.current = true;
    propsRef.current.onPosition(video.currentTime);
    if (!started.current) {
      started.current = true;
      void video.play().catch(() => undefined);
    }
    return true;
  }

  function startPlayback(video: HTMLVideoElement) {
    if (!initial || restored.current || failed.current || !(metadataReady.current || video.readyState >= 1)) return;
    const { record, isHls } = propsRef.current;
    if (isHls || (record.source_id !== "age" && record.source_id !== "dmbus")) {
      if (started.current) return;
      if (Number.isFinite(video.duration) && video.duration > 0) {
        video.currentTime = resumePosition(initial.position, video.duration);
        restored.current = true;
        propsRef.current.onPosition(video.currentTime);
      }
      started.current = true;
      void video.play().catch(() => undefined);
      return;
    }
    if (!Number.isFinite(video.duration) || video.duration <= 0) return;
    restoreTarget.current ??= resumePosition(initial.position, video.duration);
    if (restoreTarget.current === 0 && video.currentTime === 0 && confirmRestore(video)) return;
    // Metadata/canplay events may arrive together while the same network seek
    // is pending. Let that attempt finish instead of consuming all retries.
    if (restoreTimer.current) return;
    if (restoreAttempts.current >= 3) {
      failed.current = true;
      setMessage("未能跳转到保存的时间，请刷新播放器或切换线路。");
      propsRef.current.onPlaybackError?.();
      return;
    }
    restoreAttempts.current++;
    if (!video.seeking) {
      try { video.currentTime = restoreTarget.current; } catch { /* Retry when the media becomes seekable. */ }
    }
    restoreTimer.current = setTimeout(() => {
      restoreTimer.current = null;
      startPlayback(video);
    }, 8000);
  }

  function playbackError() {
    if (failed.current) return;
    failed.current = true;
    if (restoreTimer.current) clearTimeout(restoreTimer.current);
    propsRef.current.onPlaybackError?.();
  }

  return <>
    {!initial ? <div className="watch-player-placeholder">正在读取续播记录…</div> : null}
    {props.iframeUrl ? initial ?
      <iframe className="watch-iframe" src={props.iframeUrl} title={props.title}
        allow="autoplay; fullscreen; picture-in-picture" referrerPolicy="no-referrer" allowFullScreen
        onLoad={() => {
          if (!initial.canWriteVisit) return;
          snapshot.current = { position: null, duration: null }; dirty.current = true; save();
        }} />
      : null : <video ref={videoRef} className="watch-video" controls playsInline preload="auto"
      style={initial ? undefined : { position: "absolute", visibility: "hidden" }}
      onLoadedMetadata={(event) => { metadataReady.current = true; startPlayback(event.currentTarget); }}
      onDurationChange={(event) => { metadataReady.current = true; startPlayback(event.currentTarget); }}
      onCanPlay={(event) => { if (!event.currentTarget.seeking) startPlayback(event.currentTarget); }}
      onError={playbackError}
      onTimeUpdate={(event) => capture(event.currentTarget)}
      onPlay={(event) => capture(event.currentTarget, true)}
      onSeeked={(event) => {
        if (!restored.current) { if (!confirmRestore(event.currentTarget)) startPlayback(event.currentTarget); }
        else capture(event.currentTarget, true);
      }}
      onPause={(event) => capture(event.currentTarget, true)}
      onEnded={(event) => capture(event.currentTarget, true)} />}
    {!props.iframeUrl && initial?.notice ? <p className="playback-sync-note" role="status">{initial.notice}</p> : null}
    {message ? <p className="playback-sync-note" role="status">{message}</p> : null}
  </>;
}
