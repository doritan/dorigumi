import type { AnimeCard, SortMode } from "../../types/anime";

function byNumberDesc(getValue: (card: AnimeCard) => number | undefined) {
  return (left: AnimeCard, right: AnimeCard) => {
    const leftValue = getValue(left) ?? -1;
    const rightValue = getValue(right) ?? -1;
    return rightValue - leftValue;
  };
}

export function sortAnimeCards(cards: AnimeCard[], mode: SortMode): AnimeCard[] {
  const copy = [...cards];
  if (mode === "heat") return copy.sort(byNumberDesc((card) => card.heat));
  if (mode === "score") return copy.sort(byNumberDesc((card) => card.score));
  return copy;
}

export function scoreRecommendation(card: AnimeCard, now = new Date()): number {
  const heat = Math.log10((card.heat ?? 0) + 1) * 18;
  const score = (card.score ?? 0) * 8;
  const dateValue = card.date ? Date.parse(card.date) : Number.NaN;
  const daysSinceAir = Number.isNaN(dateValue)
    ? 365
    : Math.abs(now.getTime() - dateValue) / 86_400_000;
  const recency = Math.max(0, 40 - Math.min(daysSinceAir, 365) / 9);
  const coverBonus = card.cover ? 8 : 0;
  return heat + score + recency + coverBonus;
}

export function sortRecommendations(cards: AnimeCard[], now = new Date()): AnimeCard[] {
  return [...cards].sort((left, right) => scoreRecommendation(right, now) - scoreRecommendation(left, now));
}
