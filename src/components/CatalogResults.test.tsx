import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCatalogPage } from "../api/client";
import type { CatalogPage } from "../types/anime";
import { CatalogResults } from "./CatalogResults";

vi.mock("../api/client", () => ({ getCatalogPage: vi.fn() }));
const mock = vi.mocked(getCatalogPage);
const anime = (id: number) => ({ id, title: `番剧 ${id}`, originalTitle: "", cover: "", tags: [] });
const page = (data: ReturnType<typeof anime>[], total = data.length): CatalogPage => ({ data, total, offset: 0, nextOffset: data.length, hasMore: data.length < total, source: "catalog", updatedAt: 123 });

let intersectionCallback: IntersectionObserverCallback | undefined;
beforeEach(() => {
  mock.mockReset();
  intersectionCallback = undefined;
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: IntersectionObserverCallback) { intersectionCallback = callback; }
    observe() {}
    disconnect() {}
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("CatalogResults", () => {
  it("retains score bounds on later pages and aborts old pages when the range changes", async () => {
    let resolveOld!: (value: CatalogPage) => void;
    mock.mockResolvedValueOnce(page([anime(1)], 2))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }))
      .mockResolvedValueOnce(page([anime(99)]));
    const view = render(<MemoryRouter><CatalogResults sort="score" order="asc" minScore={7.5} maxScore={8.5} /></MemoryRouter>);
    await screen.findByText("番剧 1");
    fireEvent.click(screen.getByRole("button", { name: "加载更多" }));
    await waitFor(() => expect(mock).toHaveBeenCalledTimes(2));
    expect(mock).toHaveBeenLastCalledWith({ sort: "score", order: "asc", tags: [], platform: "", q: "", minScore: 7.5, maxScore: 8.5, offset: 1, snapshot: 123 }, expect.any(AbortSignal));
    const oldSignal = mock.mock.calls[1][1];
    view.rerender(<MemoryRouter><CatalogResults sort="score" order="asc" minScore={8.5} maxScore={9} /></MemoryRouter>);
    await screen.findByText("番剧 99");
    expect(oldSignal.aborted).toBe(true);
    await act(async () => resolveOld(page([anime(2)])));
    expect(screen.queryByText("番剧 2")).not.toBeInTheDocument();
    expect(mock).toHaveBeenLastCalledWith({ sort: "score", order: "asc", tags: [], platform: "", q: "", minScore: 8.5, maxScore: 9 }, expect.any(AbortSignal));
  });
  it("continues the same snapshot and resets pagination when sorting changes", async () => {
    mock.mockResolvedValueOnce(page(Array.from({ length: 24 }, (_, index) => anime(index + 1)), 25))
      .mockResolvedValueOnce({ ...page([anime(25)], 25), offset: 24, nextOffset: 25, hasMore: false }).mockResolvedValueOnce(page([anime(99)]));
    const view = render(<MemoryRouter><CatalogResults sort="heat" order="desc" /></MemoryRouter>);
    await screen.findByText("番剧 1");
    fireEvent.click(screen.getByRole("button", { name: "加载更多" }));
    await screen.findByText("番剧 25");
    expect(mock).toHaveBeenNthCalledWith(2, { sort: "heat", order: "desc", tags: [], platform: "", q: "", offset: 24, snapshot: 123 }, expect.any(AbortSignal));
    view.rerender(<MemoryRouter><CatalogResults sort="score" order="asc" /></MemoryRouter>);
    await screen.findByText("番剧 99");
    expect(screen.queryByText("番剧 25")).not.toBeInTheDocument();
    expect(mock).toHaveBeenLastCalledWith({ sort: "score", order: "asc", tags: [], platform: "", q: "" }, expect.any(AbortSignal));
  });

  it("ignores an old page resolving after the user changes platform and restarts pagination", async () => {
    let resolveOld!: (value: CatalogPage) => void;
    mock.mockResolvedValueOnce(page(Array.from({ length: 24 }, (_, index) => anime(index + 1)), 25))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }))
      .mockResolvedValueOnce(page([anime(99)]));
    const view = render(<MemoryRouter><CatalogResults sort="heat" order="desc" tags={["科幻"]} platform="TV" query="测试" /></MemoryRouter>);
    await screen.findByText("番剧 1");
    fireEvent.click(screen.getByRole("button", { name: "加载更多" }));
    await waitFor(() => expect(mock).toHaveBeenCalledTimes(2));
    expect(mock).toHaveBeenNthCalledWith(2, { sort: "heat", order: "desc", tags: ["科幻"], platform: "TV", q: "测试", offset: 24, snapshot: 123 }, expect.any(AbortSignal));
    view.rerender(<MemoryRouter><CatalogResults sort="heat" order="desc" tags={["科幻"]} platform="剧场版" query="测试" /></MemoryRouter>);
    await screen.findByText("番剧 99");
    await act(async () => resolveOld({ ...page([anime(25)], 25), offset: 24, nextOffset: 25, hasMore: false }));
    expect(screen.queryByText("番剧 25")).not.toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(mock).toHaveBeenLastCalledWith({ sort: "heat", order: "desc", tags: ["科幻"], platform: "剧场版", q: "测试" }, expect.any(AbortSignal));
  });

  it("keeps pagination for equivalent tag values and aborts old pages when another tag is selected", async () => {
    let resolveOld!: (value: CatalogPage) => void;
    mock.mockResolvedValueOnce(page([anime(1)], 2))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }))
      .mockResolvedValueOnce(page([anime(99)]));
    const view = render(<MemoryRouter><CatalogResults sort="heat" order="desc" tags={["科幻"]} platform="TV" /></MemoryRouter>);
    await screen.findByText("番剧 1");
    view.rerender(<MemoryRouter><CatalogResults sort="heat" order="desc" tags={[" 科幻 ", "科幻", ""]} platform="TV" /></MemoryRouter>);
    expect(mock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "加载更多" }));
    await waitFor(() => expect(mock).toHaveBeenCalledTimes(2));
    expect(mock).toHaveBeenNthCalledWith(2, { sort: "heat", order: "desc", tags: ["科幻"], platform: "TV", q: "", offset: 1, snapshot: 123 }, expect.any(AbortSignal));
    const oldSignal = mock.mock.calls[1][1];
    view.rerender(<MemoryRouter><CatalogResults sort="heat" order="desc" tags={["科幻", "悬疑"]} platform="TV" /></MemoryRouter>);
    await screen.findByText("番剧 99");
    expect(oldSignal.aborted).toBe(true);
    await act(async () => resolveOld(page([anime(2)], 2)));
    expect(screen.queryByText("番剧 2")).not.toBeInTheDocument();
    expect(mock).toHaveBeenLastCalledWith({ sort: "heat", order: "desc", tags: ["科幻", "悬疑"], platform: "TV", q: "" }, expect.any(AbortSignal));
  });

  it("loads another page only when the sentinel intersects and guards repeated scroll callbacks", async () => {
    let resolveMore!: (value: CatalogPage) => void;
    mock.mockResolvedValueOnce(page(Array.from({ length: 24 }, (_, index) => anime(index + 1)), 25))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveMore = resolve; }));
    render(<MemoryRouter><CatalogResults sort="heat" order="desc" /></MemoryRouter>);
    await screen.findByText("番剧 1");
    expect(mock).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/正在准备番剧列表/)).not.toBeInTheDocument();
    await waitFor(() => expect(intersectionCallback).toBeDefined());
    const callback = intersectionCallback!;
    await act(async () => {
      callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
      callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    });
    expect(mock).toHaveBeenCalledTimes(2);
    expect(screen.getByText("正在加载更多")).toBeInTheDocument();
    await act(async () => resolveMore({ ...page([anime(25)], 25), nextOffset: 25, hasMore: false }));
    expect(screen.getAllByRole("link")).toHaveLength(25);
    expect(screen.queryByRole("button", { name: "加载更多" })).not.toBeInTheDocument();
  });

  it("keeps loaded cards after a next-page failure and retries the same cursor", async () => {
    mock.mockResolvedValueOnce(page([anime(1)], 2)).mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({ ...page([anime(2)], 2), nextOffset: 2, hasMore: false });
    render(<MemoryRouter><CatalogResults sort="heat" order="desc" /></MemoryRouter>);
    await screen.findByText("番剧 1");
    fireEvent.click(screen.getByRole("button", { name: "加载更多" }));
    fireEvent.click(await screen.findByRole("button", { name: "加载失败，点击重试" }));
    await screen.findByText("番剧 2");
    expect(screen.getByText("番剧 1")).toBeInTheDocument();
    expect(mock.mock.calls[2][0]).toEqual(mock.mock.calls[1][0]);
    expect(mock.mock.calls[2][0].offset).toBe(1);
  });

  it("follows sparse preview cursors, deduplicates cards, and refreshes into the complete catalog", async () => {
    mock.mockResolvedValueOnce({ ...page([anime(1)]), total: null, source: "search", nextOffset: 80, hasMore: true, updatedAt: 0 })
      .mockResolvedValueOnce({ ...page([anime(1), anime(2)]), total: null, source: "search", nextOffset: 100, hasMore: false, updatedAt: 0 })
      .mockResolvedValueOnce(page([anime(99)]));
    render(<MemoryRouter><CatalogResults sort="heat" order="desc" tags={["科幻", "悬疑"]} platform="TV" /></MemoryRouter>);
    await screen.findByText("已加载 1 部番剧");
    fireEvent.click(screen.getByRole("button", { name: "加载更多" }));
    await screen.findByText("番剧 2");
    expect(mock.mock.calls[1][0]).toEqual({ sort: "heat", order: "desc", tags: ["科幻", "悬疑"], platform: "TV", q: "", offset: 80, source: "search" });
    expect(screen.getAllByRole("link")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "刷新完整列表" }));
    await screen.findByText("番剧 99");
    expect(mock.mock.calls[2][0]).not.toHaveProperty("source");
    expect(screen.queryByRole("button", { name: "刷新完整列表" })).not.toBeInTheDocument();
  });
});
