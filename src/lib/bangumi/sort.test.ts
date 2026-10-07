import { describe, expect, it } from "vitest";
import type { AnimeCard, SortMode } from "../../types/anime";
import { scoreRecommendation, sortAnimeCards, sortRecommendations } from "./sort";

const cards: AnimeCard[] = [
  { id: 1, title: "A", originalTitle: "A", cover: "a.jpg", heat: 100, score: 9, tags: [], date: "2026-04-01" },
  { id: 2, title: "B", originalTitle: "B", cover: "b.jpg", heat: 500, score: 6, tags: [], date: "2026-04-10" },
  { id: 3, title: "C", originalTitle: "C", cover: "c.jpg", heat: 250, score: 8, tags: [], date: "2025-10-01" }
];

describe("Bangumi sorting", () => {
  it("sorts by heat", () => {
    expect(sortAnimeCards(cards, "heat").map((card) => card.id)).toEqual([2, 3, 1]);
  });

  it("sorts by score", () => {
    expect(sortAnimeCards(cards, "score").map((card) => card.id)).toEqual([1, 3, 2]);
  });

  it("sorts ascending without moving unrated or missing values to the front", () => {
    const expanded = [...cards, { id: 4, title: "Unknown", originalTitle: "", cover: "", tags: [] },
      { id: 5, title: "Unrated", originalTitle: "", cover: "", tags: [], score: 0 }];
    expect(sortAnimeCards(expanded, "score", "asc").map((card) => card.id)).toEqual([2, 3, 1, 4, 5]);
    expect(sortAnimeCards(expanded, "score", "desc").map((card) => card.id)).toEqual([1, 3, 2, 4, 5]);
    expect(sortAnimeCards(cards, "heat", "asc").map((card) => card.id)).toEqual([1, 3, 2]);
    expect(sortAnimeCards(cards, "match", "asc").map((card) => card.id)).toEqual([3, 2, 1]);
  });

  it("keeps match order unchanged", () => {
    expect(sortAnimeCards(cards, "match").map((card) => card.id)).toEqual([1, 2, 3]);
  });

  it("does not mutate cards when sorting", () => {
    sortAnimeCards(cards, "heat");

    expect(cards.map((card) => card.id)).toEqual([1, 2, 3]);
  });

  it("scores recent, hot, well-rated recommendations higher", () => {
    const recentHot = scoreRecommendation(cards[1], new Date("2026-04-20T00:00:00Z"));
    const oldGood = scoreRecommendation(cards[2], new Date("2026-04-20T00:00:00Z"));

    expect(recentHot).toBeGreaterThan(oldGood);
  });

  it("sorts recommendations by recommendation score", () => {
    const now = new Date("2026-04-20T00:00:00Z");
    const expectedOrder = [...cards]
      .sort((left, right) => scoreRecommendation(right, now) - scoreRecommendation(left, now))
      .map((card) => card.id);

    expect(sortRecommendations(cards, now).map((card) => card.id)).toEqual(expectedOrder);
  });

  it("does not mutate cards when sorting recommendations", () => {
    sortRecommendations(cards, new Date("2026-04-20T00:00:00Z"));

    expect(cards.map((card) => card.id)).toEqual([1, 2, 3]);
  });

  it("handles missing metadata and rewards cover art", () => {
    const withoutCover: AnimeCard = { id: 4, title: "D", originalTitle: "D", cover: "", tags: [] };
    const withCover: AnimeCard = { ...withoutCover, cover: "d.jpg" };

    expect(scoreRecommendation(withoutCover, new Date("2026-04-20T00:00:00Z"))).toBeGreaterThanOrEqual(0);
    expect(scoreRecommendation(withCover, new Date("2026-04-20T00:00:00Z"))).toBeGreaterThan(
      scoreRecommendation(withoutCover, new Date("2026-04-20T00:00:00Z"))
    );
  });

  it("accepts every declared sort mode", () => {
    const modes: SortMode[] = ["match", "heat", "score"];
    expect(modes.map((mode) => sortAnimeCards(cards, mode).length)).toEqual([3, 3, 3]);
  });
});
