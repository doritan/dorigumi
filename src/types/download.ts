export type DownloadJobStatus = "queued" | "running" | "complete" | "failed" | "cancelled";

export type DownloadEpisodeStatus = "pending" | "complete" | "failed";

export type DownloadEpisode = {
  title: string;
  sort: number;
  status: DownloadEpisodeStatus;
  bytes: number;
};

export type DownloadJob = {
  id: string;
  sourceId: "age" | "dmbus";
  title: string;
  status: DownloadJobStatus;
  error: string | null;
  expiresAt: string | null;
  progress: {
    episodeTitle: string;
    receivedBytes: number;
    totalBytes: number | null;
    phase: "resolving" | "transferring" | "retry_wait";
    attempt: number;
    maxAttempts: number;
    speedBytesPerSecond: number;
    retryAt: string | null;
    lastError: string | null;
  } | null;
  episodes: DownloadEpisode[];
  createdAt: string;
  updatedAt: string;
};
