import { useEffect, useState } from "react";
import { loadSourceEpisodes, sourceUpdateSummary } from "../lib/playback/sourceEpisodes";
import type { Episode } from "../types/anime";
import type { VideoSourceResult } from "../types/video";

export function SourceResourceButton({ resource, episode, subjectEpisodes, onSelect, preferred = false }: {
  resource: VideoSourceResult;
  episode: Episode;
  subjectEpisodes: Episode[];
  onSelect: (resource: VideoSourceResult) => void;
  preferred?: boolean;
}) {
  const [summary, setSummary] = useState("正在读取更新进度…");
  useEffect(() => {
    let active = true;
    setSummary("正在读取更新进度…");
    void loadSourceEpisodes(resource.sourceId, resource.detailUrl)
      .then((episodes) => { if (active) setSummary(sourceUpdateSummary(episodes, episode, subjectEpisodes)); })
      .catch(() => { if (active) setSummary("更新进度未知 · 读取失败"); });
    return () => { active = false; };
  }, [resource.sourceId, resource.detailUrl, episode, subjectEpisodes]);
  return (
    <button type="button" onClick={() => onSelect(resource)}>
      <strong>{resource.title}</strong>
      {preferred ? <span>上次使用</span> : null}
      <span className="source-update-progress" role="status">{summary}</span>
      {resource.description ? <span>{resource.description}</span> : null}
    </button>
  );
}
