import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getCatalogPage } from "../api/client";
import type { CatalogPage } from "../types/anime";
import { CatalogResults } from "./CatalogResults";

vi.mock("../api/client", () => ({ getCatalogPage: vi.fn() }));
const mock = vi.mocked(getCatalogPage);
const anime = (id: number) => ({ id, title: `番剧 ${id}`, originalTitle: "", cover: "", tags: [] });
const page = (data: ReturnType<typeof anime>[], total = data.length): CatalogPage => ({ data, total, offset: 0, updatedAt: 123 });

beforeEach(() => mock.mockReset());

describe("CatalogResults", () => {
  it("continues the same snapshot and resets pagination when sorting changes", async () => {
    mock.mockResolvedValueOnce(page(Array.from({ length: 24 }, (_, index) => anime(index + 1)), 25))
      .mockResolvedValueOnce(page([anime(25)], 25)).mockResolvedValueOnce(page([anime(99)]));
    const view = render(<MemoryRouter><CatalogResults sort="heat" order="desc" /></MemoryRouter>);
    await screen.findByText("番剧 1");
    fireEvent.click(screen.getByRole("button", { name: "加载更多" }));
    await screen.findByText("番剧 25");
    expect(mock).toHaveBeenNthCalledWith(2, { sort: "heat", order: "desc", tags: [], platform: "", q: "", offset: 24, snapshot: 123 }, expect.any(AbortSignal));
    view.rerender(<MemoryRouter><CatalogResults sort="score" order="asc" /></MemoryRouter>);
    await screen.findByText("番剧 99");
    expect(screen.queryByText("番剧 25")).not.toBeInTheDocument();
    expect(mock).toHaveBeenLastCalledWith({ sort: "score", order: "asc", tags: [], platform: "", q: "" }, expect.any(AbortSignal), expect.any(Function));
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
    await act(async () => resolveOld(page([anime(25)], 25)));
    expect(screen.queryByText("番剧 25")).not.toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(mock).toHaveBeenLastCalledWith({ sort: "heat", order: "desc", tags: ["科幻"], platform: "剧场版", q: "测试" }, expect.any(AbortSignal), expect.any(Function));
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
    expect(mock).toHaveBeenLastCalledWith({ sort: "heat", order: "desc", tags: ["科幻", "悬疑"], platform: "TV", q: "" }, expect.any(AbortSignal), expect.any(Function));
  });
});
