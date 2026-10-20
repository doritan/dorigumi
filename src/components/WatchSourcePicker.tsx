import { useEffect, useRef, useState } from "react";
import { searchVideoResources } from "../api/client";
import type { AnimeDetail, Episode } from "../types/anime";
import { VIDEO_SOURCE_CATALOG, type VideoSourceGroup, type VideoSourceResult } from "../types/video";
import { SourceResourceButton } from "./SourceResourceButton";

const DOWNLOAD_SOURCES = VIDEO_SOURCE_CATALOG.filter((source) => source.sourceId === "dmbus");

export function WatchSourcePicker({ anime, episode, sourceId, onSelect, onClose, purpose = "playback", initialGroup }: {
  anime: AnimeDetail;
  episode: Episode;
  sourceId: string;
  onSelect: (resource: VideoSourceResult) => void;
  onClose: () => void;
  purpose?: "playback" | "download";
  initialGroup?: VideoSourceGroup;
}) {
  const sources = purpose === "download" ? DOWNLOAD_SOURCES : VIDEO_SOURCE_CATALOG;
  const [selected, setSelected] = useState(sourceId || sources[0].sourceId);
  const [groups, setGroups] = useState<Record<string, VideoSourceGroup>>(
    () => initialGroup ? { [initialGroup.sourceId]: initialGroup } : {}
  );
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    closeRef.current?.focus();
    return () => { if (previous instanceof HTMLElement) previous.focus(); };
  }, []);
  useEffect(() => {
    let active = true;
    for (const source of sources) {
      if (initialGroup?.sourceId === source.sourceId) continue;
      void searchVideoResources(anime.title, anime.originalTitle, source.sourceId)
        .then(([group]) => {
          if (active) setGroups((current) => ({ ...current, [source.sourceId]: group ?? { ...source, status: "empty", results: [] } }));
        })
        .catch(() => {
          if (active) setGroups((current) => ({ ...current, [source.sourceId]: { ...source, status: "error", results: [], message: "片源搜索失败，请重新打开重试。" } }));
        });
    }
    return () => { active = false; };
  }, [anime.id, anime.title, anime.originalTitle, purpose, initialGroup]);
  const group = groups[selected];
  return (
    <div className="sheet-backdrop" onClick={onClose} onKeyDown={(event) => {
      if (event.key === "Escape") onClose();
      if (event.key === "Tab") {
        const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button"));
        const first = buttons[0];
        const last = buttons.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    }}>
      <div className="source-picker-sheet" role="dialog" aria-modal="true"
        aria-label={purpose === "download" ? "选择动漫巴士下载资源" : "切换视频源"}
        onClick={(event) => event.stopPropagation()}>
        <div className="source-picker-header">
          <div>
            <h2>{purpose === "download" ? "选择下载资源" : "切换视频源"}</h2>
            <p>{purpose === "download" ? "请确认对应的动漫巴士作品" : `继续播放第 ${episode.sort} 集`}</p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose}>关闭</button>
        </div>
        <div className="source-tabs" role="tablist" aria-label="视频源">
          {sources.map((source) => (
            <button key={source.sourceId} role="tab" type="button" aria-selected={selected === source.sourceId}
              className={selected === source.sourceId ? "active" : undefined} onClick={() => setSelected(source.sourceId)}>
              <span>{source.sourceLabel}</span><strong>{groups[source.sourceId]?.results.length ?? "…"}</strong>
            </button>
          ))}
        </div>
        <div className="source-results">
          {!group ? <p>正在搜索该视频源…</p> : group.results.length ? group.results.map((resource) => (
            <SourceResourceButton key={`${resource.sourceId}:${resource.id}`} resource={resource} episode={episode} subjectEpisodes={anime.episodes} onSelect={onSelect} />
          )) : <p>{group.message ?? "该视频源暂未搜索到匹配资源。"}</p>}
        </div>
      </div>
    </div>
  );
}
