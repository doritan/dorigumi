import "@testing-library/jest-dom/vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getRecommendations } from "../api/client";
import type { AnimeCard as AnimeCardType } from "../types/anime";
import { HomePage } from "./HomePage";

vi.mock("../contexts/AuthContext", () => ({ useAuth: () => ({ status: "anonymous", user: null }) }));

vi.mock("../api/client", () => ({
  getRecommendations: vi.fn()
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
    getRecommendationsMock.mockReset();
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
