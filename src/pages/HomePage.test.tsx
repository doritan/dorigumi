import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCatalogPage, getRecommendations } from "../api/client";
import type { AnimeCard as AnimeCardType } from "../types/anime";
import { HomePage } from "./HomePage";

vi.mock("../contexts/AuthContext", () => ({ useAuth: () => ({ status: "anonymous", user: null }) }));

vi.mock("../api/client", () => ({
  getRecommendations: vi.fn(),
  getCatalogPage: vi.fn()
}));

const getRecommendationsMock = vi.mocked(getRecommendations);

function anime(id: number): AnimeCardType {
  return {
    id,
    title: `Recommendation ${id}`,
    originalTitle: `Anime ${id}`,
    cover: `${id}.jpg`,
    score: 8,
    heat: id + 9000,
    tags: []
  };
}

describe("HomePage", () => {
  let intersectionCallback: IntersectionObserverCallback | undefined;

  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    getRecommendationsMock.mockReset();
    vi.mocked(getCatalogPage).mockReset();
    intersectionCallback = undefined;

    class MockIntersectionObserver {
      constructor(callback: IntersectionObserverCallback) {
        intersectionCallback = callback;
      }

      observe() {}
      disconnect() {}
      unobserve() {}
    }

    vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);
  });

  it("restores a score range in all-anime browsing and clears it without losing the sort", async () => {
    vi.mocked(getCatalogPage).mockResolvedValue({ data: [anime(2)], total: 1, offset: 0, nextOffset: 1, hasMore: false, source: "catalog", updatedAt: 1 });
    render(<MemoryRouter initialEntries={["/?view=all&minScore=7.5&maxScore=8.5&sort=score&order=asc"]}><HomePage /></MemoryRouter>);
    await waitFor(() => expect(getCatalogPage).toHaveBeenLastCalledWith(
      { sort: "score", order: "asc", tags: [], platform: "", q: "", minScore: 7.5, maxScore: 8.5 }, expect.any(AbortSignal)));
    expect(screen.getByLabelText("评分下界")).toHaveValue(7.5);
    expect(screen.getByLabelText("评分上界")).toHaveValue(8.5);
    fireEvent.click(screen.getByRole("button", { name: "清除评分区间" }));
    await waitFor(() => expect(getCatalogPage).toHaveBeenLastCalledWith(
      { sort: "score", order: "asc", tags: [], platform: "", q: "" }, expect.any(AbortSignal)));
  });

  it("switches from recommendations to the complete catalog and reverses score in the menu", async () => {
    getRecommendationsMock.mockResolvedValue([anime(1)]);
    vi.mocked(getCatalogPage).mockResolvedValue({ data: [anime(2)], total: 1, offset: 0, nextOffset: 1, hasMore: false, source: "catalog", updatedAt: 1 });
    render(<MemoryRouter><HomePage /></MemoryRouter>);
    await screen.findByText("Recommendation 1");
    fireEvent.click(screen.getByRole("button", { name: "全部" }));
    expect(await screen.findByText("Recommendation 2")).toBeInTheDocument();
    expect(screen.queryByText("Recommendation 1")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "排序 热度 从高到低" }));
    fireEvent.click(screen.getByRole("option", { name: "评分" }));
    await waitFor(() => expect(getCatalogPage).toHaveBeenLastCalledWith(
      { sort: "score", order: "desc", tags: [], platform: "", q: "" }, expect.any(AbortSignal)));
    fireEvent.click(screen.getByRole("button", { name: "排序 评分 从高到低" }));
    fireEvent.click(screen.getByRole("option", { name: "评分 从高到低" }));
    await waitFor(() => expect(getCatalogPage).toHaveBeenLastCalledWith(
      { sort: "score", order: "asc", tags: [], platform: "", q: "" }, expect.any(AbortSignal)));
    fireEvent.click(screen.getByRole("button", { name: "推荐" }));
    expect(await screen.findByText("Recommendation 1")).toBeInTheDocument();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("loads the next recommendation page when the bottom sentinel intersects", async () => {
    getRecommendationsMock
      .mockResolvedValueOnce(Array.from({ length: 24 }, (_, index) => anime(index + 1)))
      .mockResolvedValueOnce(Array.from({ length: 24 }, (_, index) => anime(index + 25)));

    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    );

    expect(await screen.findByText("Recommendation 1")).toBeInTheDocument();
    expect(screen.queryByText(/9001/)).not.toBeInTheDocument();
    expect(getRecommendationsMock).toHaveBeenCalledWith(0, 24);

    await waitFor(() => {
      expect(intersectionCallback).toBeDefined();
    });
    await act(async () => {
      intersectionCallback?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    });

    expect(await screen.findByText("Recommendation 25")).toBeInTheDocument();
    expect(getRecommendationsMock).toHaveBeenCalledWith(24, 24);
    expect(screen.getAllByRole("link")).toHaveLength(48);
  });
});
