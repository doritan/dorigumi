import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { searchAnimeImage } from "../api/client";
import { SearchPage } from "../pages/SearchPage";
import type { ImageSearchResult } from "../types/imageSearch";

vi.mock("../api/client", () => ({ searchAnime: vi.fn(), searchAnimeImage: vi.fn() }));
const imageSearchMock = vi.mocked(searchAnimeImage);
const result: ImageSearchResult = { truncated: false, works: [{
  name: "プラスティック・メモリーズ", characterNames: ["アイラ"], notConfident: false, matchStatus: "matched",
  subjects: [{ id: 114685, name: "プラスティック・メモリーズ", nameCn: "可塑性记忆", date: "2015-04-04", platform: "TV", totalEpisodes: 13, cover: null, url: "https://bgm.tv/subject/114685",
    characters: [{ originalName: "アイラ", nameCn: "艾拉", id: 29362, url: "https://bgm.tv/character/29362" }] }]
}] };

function renderImageSearch() {
  render(<MemoryRouter initialEntries={["/search?mode=image"]}><SearchPage /></MemoryRouter>);
}

function upload() {
  const file = new File(["test-image"], "screenshot.jpg", { type: "image/jpeg" });
  fireEvent.change(screen.getByLabelText("上传截图"), { target: { files: [file] } });
  return file;
}

describe("screenshot recognition experience", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    imageSearchMock.mockReset();
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = vi.fn(() => "blob:test-preview");
      static revokeObjectURL = vi.fn();
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("opens in image mode without focusing a text input and previews before uploading", async () => {
    renderImageSearch();
    expect(screen.getByRole("button", { name: "截图识番" })).toHaveAttribute("aria-pressed", "true");
    const file = upload();
    expect(await screen.findByAltText("待识别的截图")).toBeInTheDocument();
    expect(document.activeElement).not.toBe(screen.getByLabelText("搜索番剧"));
    expect(imageSearchMock).not.toHaveBeenCalled();
    imageSearchMock.mockResolvedValue(result);
    fireEvent.click(screen.getByRole("button", { name: "开始识别" }));
    expect(await screen.findByRole("heading", { name: "可塑性记忆" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "艾拉" })).toHaveAttribute("href", "https://bgm.tv/character/29362");
    expect(imageSearchMock).toHaveBeenCalledWith(file, expect.any(AbortSignal));
    expect(screen.getByRole("link", { name: "查看番剧" })).toHaveAttribute("href", "/subject/114685");
    expect(screen.getByRole("link", { name: "打开 Bangumi" })).toHaveAttribute("href", "https://bgm.tv/subject/114685");
  });

  it("prevents repeated submits and preserves the preview on usage-limit failure", async () => {
    let reject!: (reason: Error) => void;
    imageSearchMock.mockReturnValue(new Promise((_, fail) => { reject = fail; }));
    renderImageSearch(); upload();
    fireEvent.click(screen.getByRole("button", { name: "开始识别" }));
    const pending = screen.getByRole("button", { name: "识别中" });
    expect(pending).toBeDisabled();
    fireEvent.click(pending);
    expect(imageSearchMock).toHaveBeenCalledTimes(1);
    await act(async () => reject(new Error("识别服务已达到本次使用上限，请稍后再试。")));
    expect(await screen.findByRole("alert")).toHaveTextContent("使用上限");
    expect(screen.getByAltText("待识别的截图")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "重试识别" })).toBeEnabled();
    expect(imageSearchMock).toHaveBeenCalledTimes(1);
  });

  it("retains the screenshot and result when switching search modes", async () => {
    imageSearchMock.mockResolvedValue(result);
    renderImageSearch(); upload();
    fireEvent.click(screen.getByRole("button", { name: "开始识别" }));
    await screen.findByRole("heading", { name: "可塑性记忆" });
    fireEvent.click(screen.getByRole("button", { name: "文字搜索" }));
    expect(screen.getByLabelText("搜索番剧")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "截图识番" }));
    expect(screen.getByAltText("待识别的截图")).toBeVisible();
    expect(screen.getByRole("heading", { name: "可塑性记忆" })).toBeVisible();
    expect(imageSearchMock).toHaveBeenCalledTimes(1);
  });

  it("accepts pasted images locally without submitting them automatically", async () => {
    renderImageSearch();
    fireEvent.paste(screen.getByRole("region", { name: "图片上传与识别" }), {
      clipboardData: { files: [new File(["png"], "paste.png", { type: "image/png" })] }
    });
    expect(await screen.findByAltText("待识别的截图")).toBeVisible();
    expect(screen.getByText("paste.png")).toBeInTheDocument();
    expect(imageSearchMock).not.toHaveBeenCalled();
  });

  it("labels missing Chinese names without presenting Japanese as a Chinese character name", async () => {
    const missing = structuredClone(result);
    missing.works[0].subjects[0].nameCn = null;
    missing.works[0].subjects[0].characters[0].nameCn = null;
    imageSearchMock.mockResolvedValue(missing);
    renderImageSearch(); upload();
    fireEvent.click(screen.getByRole("button", { name: "开始识别" }));
    expect(await screen.findByText("Bangumi 暂无中文名，以上显示原名。")).toBeInTheDocument();
    expect(screen.getByText("角色中文名暂缺")).toBeInTheDocument();
    expect(screen.getByText("（原名：アイラ）")).toBeInTheDocument();
  });

  it("shows choices when seasons or uncertain matches need review", async () => {
    const candidates = structuredClone(result);
    candidates.works[0].notConfident = true;
    candidates.works[0].subjects.push({ ...candidates.works[0].subjects[0], id: 2, nameCn: "候选续作" });
    imageSearchMock.mockResolvedValue(candidates);
    renderImageSearch(); upload();
    fireEvent.click(screen.getByRole("button", { name: "开始识别" }));
    expect(await screen.findByText("请核对候选作品与季度")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "查看番剧" })).toHaveLength(2);
  });

  it("rejects unsupported files without losing a previously selected screenshot", async () => {
    renderImageSearch(); upload();
    fireEvent.change(screen.getByLabelText("上传截图"), { target: { files: [new File(["gif"], "bad.gif", { type: "image/gif" })] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("目前支持 JPG 和 PNG");
    expect(screen.getByText("screenshot.jpg")).toBeInTheDocument();
    expect(imageSearchMock).not.toHaveBeenCalled();
  });
});
