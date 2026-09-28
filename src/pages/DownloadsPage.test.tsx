import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { listDownloadJobs } from "../api/downloads";
import { useAuth } from "../contexts/AuthContext";
import type { DownloadJob } from "../types/download";
import { DownloadsPage } from "./DownloadsPage";

vi.mock("../api/downloads", () => ({
  listDownloadJobs: vi.fn(),
  cancelDownloadJob: vi.fn(),
  retryDownloadJob: vi.fn(),
  deleteDownloadJob: vi.fn(),
  downloadJobFile: vi.fn()
}));
vi.mock("../contexts/AuthContext", () => ({ useAuth: vi.fn() }));

describe("DownloadsPage", () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue({ status: "authenticated", client: {} } as ReturnType<typeof useAuth>);
    vi.mocked(listDownloadJobs).mockReset();
  });

  it("shows all account tasks, live progress and cache expiry", async () => {
    const jobs: DownloadJob[] = [
      {
        id: "running", sourceId: "dmbus", title: "死亡笔记", status: "running", error: null,
        expiresAt: null, progress: { episodeTitle: "第 1 集", receivedBytes: 512, totalBytes: 1024 },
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
    expect(screen.getByText(/服务器缓存至/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "取消" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "保存到本地" })).toBeInTheDocument();
    expect(screen.getByText(/默认使用动漫巴士下载 MP4/)).toBeInTheDocument();
    expect(screen.queryByText(/AGE 当前暂不可用/)).not.toBeInTheDocument();
  });
});
