import type { AnimeCard, SortMode, SortOrder } from "../../types/anime";

function byNumber(getValue: (card: AnimeCard) => number | undefined, order: SortOrder) {
  return (left: AnimeCard, right: AnimeCard) => {
    const leftValue = getValue(left);
    const rightValue = getValue(right);
    const leftMissing = leftValue == null || !Number.isFinite(leftValue);
    const rightMissing = rightValue == null || !Number.isFinite(rightValue);
    if (leftMissing && rightMissing) return left.id - right.id;
    if (leftMissing) return 1;
    if (rightMissing) return -1;
    return (order === "asc" ? leftValue! - rightValue! : rightValue! - leftValue!) || left.id - right.id;
  };
}

export function sortAnimeCards(cards: AnimeCard[], mode: SortMode, order: SortOrder = "desc"): AnimeCard[] {
  const copy = [...cards];
  if (mode === "heat") return copy.sort(byNumber((card) => card.heat, order));
  if (mode === "score") return copy.sort(byNumber((card) => card.score && card.score > 0 ? card.score : undefined, order));
  return order === "asc" ? copy.reverse() : copy;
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
