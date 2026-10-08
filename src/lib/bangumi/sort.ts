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
