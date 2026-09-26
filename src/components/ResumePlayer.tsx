import { useEffect, useRef, useState } from "react";
import Hls from "hls.js";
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
  onPosition: (position: number) => void;
};

// The parent keys this component by episode, source and reload, so async work
// and media events always belong to a single playback session.
export function ResumePlayer(props: Props) {
  const [initial, setInitial] = useState<{ position: number | null; duration: number | null } | null>(null);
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
    const { client, record, resumeAt } = propsRef.current;
    void getPlaybackProgress(client, record.user_id, record.subject_id, record.episode_id)
      .then((saved) => {
        if (active) setInitial({ position: resumeAt ?? saved?.position_seconds ?? null, duration: saved?.duration_seconds ?? null });
      })
      .catch(() => {
        if (active) { setMessage("续播记录读取失败，本次从头播放。"); setInitial({ position: resumeAt ?? null, duration: null }); }
      });
    const flush = () => save();
    const hidden = () => { if (document.visibilityState === "hidden") save(); };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      active = false;
      mounted.current = false;
      save();
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !props.videoUrl) return;
    if (props.isHls && Hls.isSupported() && !video.canPlayType("application/vnd.apple.mpegurl")) {
      const hls = new Hls();
      hls.loadSource(props.videoUrl);
      hls.attachMedia(video);
      return () => { hls.destroy(); video.removeAttribute("src"); };
    }
    video.src = props.videoUrl;
    return () => { video.removeAttribute("src"); };
  }, [props.isHls, props.videoUrl]);

  useEffect(() => {
    if (initial && videoRef.current) startPlayback(videoRef.current);
  }, [initial]);

  function capture(video: HTMLVideoElement, force = false) {
    if (!restored.current || video.seeking || !Number.isFinite(video.duration) || video.duration <= 0 || !Number.isFinite(video.currentTime)) return;
    snapshot.current = { position: Math.max(0, video.currentTime), duration: video.duration };
    propsRef.current.onPosition(video.currentTime);
    dirty.current = true;
    if (force || Date.now() - lastSave.current >= 10_000) save();
  }

  function restore(video: HTMLVideoElement) {
    if (restored.current || !initial || !Number.isFinite(video.duration) || video.duration <= 0) return;
    video.currentTime = resumePosition(initial.position, video.duration);
    restored.current = true;
    propsRef.current.onPosition(video.currentTime);
  }

  function startPlayback(video: HTMLVideoElement) {
    if (!initial || started.current || !(metadataReady.current || video.readyState >= 1)) return;
    restore(video);
    started.current = true;
    void video.play().catch(() => undefined);
  }

  return <>
    {!initial ? <div className="watch-player-placeholder">正在读取续播记录…</div> : null}
    {props.iframeUrl ? initial ? <>
      <iframe className="watch-iframe" src={props.iframeUrl} title={props.title}
        allow="autoplay; fullscreen; picture-in-picture" referrerPolicy="no-referrer" allowFullScreen
        onLoad={() => { snapshot.current = initial; dirty.current = true; save(); }} />
      <p className="playback-sync-note">此播放器仅记录最近打开的集数，暂不支持精确断点续播。</p>
    </> : null : <video ref={videoRef} className="watch-video" controls playsInline preload="auto"
      style={initial ? undefined : { position: "absolute", visibility: "hidden" }}
      onLoadedMetadata={(event) => { metadataReady.current = true; startPlayback(event.currentTarget); }}
      onDurationChange={(event) => { metadataReady.current = true; startPlayback(event.currentTarget); }}
      onTimeUpdate={(event) => capture(event.currentTarget)}
      onPlay={(event) => capture(event.currentTarget, true)}
      onSeeked={(event) => capture(event.currentTarget, true)}
      onPause={(event) => capture(event.currentTarget, true)}
      onEnded={(event) => capture(event.currentTarget, true)} />}
    {message ? <p className="playback-sync-note" role="status">{message}</p> : null}
  </>;
}
