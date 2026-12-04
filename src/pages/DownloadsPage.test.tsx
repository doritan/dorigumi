import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getDownloadFileLink, listDownloadJobs } from "../api/downloads";
import { useAuth } from "../contexts/AuthContext";
import type { DownloadJob } from "../types/download";
import { DownloadsPage } from "./DownloadsPage";

vi.mock("../api/downloads", () => ({
  listDownloadJobs: vi.fn(),
  cancelDownloadJob: vi.fn(),
  retryDownloadJob: vi.fn(),
  deleteDownloadJob: vi.fn(),
  getDownloadFileLink: vi.fn()
}));
vi.mock("../contexts/AuthContext", () => ({ useAuth: vi.fn() }));

describe("DownloadsPage", () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue({ status: "authenticated", client: {} } as ReturnType<typeof useAuth>);
    vi.mocked(listDownloadJobs).mockReset();
  });

  it("prepares a real user-clicked save link and a Safari copy fallback", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPad; CPU OS 26_0 like Mac OS X)");
    vi.mocked(listDownloadJobs).mockResolvedValue([{
      id: "ready", sourceId: "dmbus", title: "完成任务", status: "complete", error: null,
      expiresAt: "2099-01-01T00:00:00Z", progress: null, createdAt: "2026-01-01", updatedAt: "2026-01-01",
      episodes: [{ title: "第1集", sort: 1, status: "complete", bytes: 100 }]
    }]);
    vi.mocked(getDownloadFileLink).mockResolvedValue({ url: "/api/downloads/ready/file?ticket=test", expiresAt: "2099-01-01T00:00:00Z" });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    render(<MemoryRouter><DownloadsPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "保存到本地" }));
    const link = await screen.findByRole("link", { name: "开始保存到设备" });
    expect(link).toHaveAttribute("href", "/api/downloads/ready/file?ticket=test");
    expect(link).toHaveAttribute("download");
    expect(link).toHaveAttribute("target", "_blank");
    fireEvent.click(screen.getByRole("button", { name: "复制保存链接" }));
    expect(await screen.findByRole("status")).toHaveTextContent("粘贴到 Safari");
    expect(writeText).toHaveBeenCalledWith(new URL("/api/downloads/ready/file?ticket=test", window.location.origin).href);
  });

  it("distinguishes media resolution from retry backoff and keeps cancel available", async () => {
    const jobs: DownloadJob[] = ["resolving", "retry_wait"].map((phase, index) => ({
      id: String(index), sourceId: "dmbus", title: `任务${index}`, status: "running", error: null, expiresAt: null,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      episodes: [{ title: "第1集", sort: 1, status: "pending", bytes: 128 }],
      progress: { episodeTitle: "第1集", receivedBytes: 128, totalBytes: 1024,
        phase: phase as "resolving" | "retry_wait", attempt: 1, maxAttempts: 4, speedBytesPerSecond: 0,
        retryAt: new Date(Date.now() + 30_000).toISOString(), lastError: "视频文件传输无进展超时" }
    }));
    vi.mocked(listDownloadJobs).mockResolvedValue(jobs);
    render(<MemoryRouter><DownloadsPage /></MemoryRouter>);
    expect(await screen.findByText(/正在解析 第1集/)).toBeInTheDocument();
    expect(screen.getByText(/等待重试 第1集.*秒后重试.*无进展超时/)).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "取消" })).toHaveLength(2);
  });

  it("shows all account tasks, live progress and cache expiry", async () => {
    const jobs: DownloadJob[] = [
      {
        id: "running", sourceId: "dmbus", title: "死亡笔记", status: "running", error: null,
        expiresAt: null, progress: { episodeTitle: "第 1 集", receivedBytes: 512, totalBytes: 1024,
          phase: "transferring", attempt: 2, maxAttempts: 4, speedBytesPerSecond: 2048, retryAt: null, lastError: null },
        createdAt: "2026-09-27T00:00:00.000Z", updatedAt: "2026-09-27T00:00:00.000Z",
        episodes: [{ title: "第 1 集", sort: 1, status: "pending", bytes: 0 }]
      },
      {
        id: "complete", sourceId: "dmbus", title: "另一部番剧", status: "complete", error: null,
        expiresAt: "2026-10-04T00:00:00.000Z", progress: null,
        createdAt: "2026-09-27T00:00:00.000Z", updatedAt: "2026-09-27T00:00:00.000Z",
        episodes: [{ title: "第 1 集", sort: 1, status: "complete", bytes: 1024 }]
      }
    ];
    vi.mocked(listDownloadJobs).mockResolvedValue(jobs);
    render(<MemoryRouter initialEntries={["/downloads"]}>
      <Routes><Route path="/downloads" element={<DownloadsPage />} /></Routes>
    </MemoryRouter>);
    expect(await screen.findByRole("heading", { name: "死亡笔记" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "另一部番剧" })).toBeInTheDocument();
    expect(screen.getByText(/正在下载 第 1 集.*50%/)).toBeInTheDocument();
    expect(screen.getByText(/2 KB\/s.*第 2\/4 次尝试/)).toBeInTheDocument();
    expect(screen.getByText(/服务器缓存至/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "取消" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "保存到本地" })).toBeInTheDocument();
    expect(screen.getByText(/默认使用动漫巴士下载 MP4/)).toBeInTheDocument();
    expect(screen.queryByText(/AGE 当前暂不可用/)).not.toBeInTheDocument();
  });
});
