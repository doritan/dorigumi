export type VideoSourceId = "age" | "dmbus" | "yhdm" | "sotvla" | "moonci";

export const VIDEO_SOURCE_CATALOG: ReadonlyArray<{ sourceId: VideoSourceId; sourceLabel: string }> = [
  { sourceId: "age", sourceLabel: "AGE 动漫" },
  { sourceId: "dmbus", sourceLabel: "动漫巴士" },
  { sourceId: "yhdm", sourceLabel: "樱花动漫" },
  { sourceId: "sotvla", sourceLabel: "SOTVLA" },
  { sourceId: "moonci", sourceLabel: "月之祠" }
];

export type VideoSourceResult = {
  id: string;
  sourceId: VideoSourceId;
  sourceLabel: string;
  title: string;
  detailUrl: string;
  cover?: string;
  description?: string;
};

export type VideoSourceGroupStatus = "ready" | "empty" | "blocked" | "error";

export type VideoSourceGroup = {
  sourceId: VideoSourceId;
  sourceLabel: string;
  status: VideoSourceGroupStatus;
  message?: string;
  results: VideoSourceResult[];
};

export type VideoEpisodeSource = {
  title: string;
  sort: number;
  url: string;
  lineName?: string;
  sourceOrder?: number;
};

export type VideoPlaybackResolution =
  | {
      kind: "video";
      pageUrl: string;
      videoUrl: string;
      iframeUrl?: string;
      headers?: Record<string, string>;
    }
  | {
      kind: "iframe";
      pageUrl: string;
      iframeUrl: string;
      videoUrl?: string;
    };
