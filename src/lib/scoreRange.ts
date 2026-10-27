export type ScoreRange = { minScore?: number; maxScore?: number };

export function parseScoreRange(min: string | null, max: string | null): { range: ScoreRange; error?: string } {
  const range: ScoreRange = {};
  for (const [key, raw] of [["minScore", min], ["maxScore", max]] as const) {
    const value = raw?.trim();
    if (!value) continue;
    const score = Number(value);
    if (!/^\d*\.?\d+$/.test(value) || !Number.isFinite(score) || score < 0 || score > 10) {
      return { range: {}, error: "评分请输入 0～10 之间的数字。" };
    }
    range[key] = score;
  }
  if (range.minScore !== undefined && range.maxScore !== undefined && range.minScore > range.maxScore) {
    return { range: {}, error: "评分下界不能高于上界。" };
  }
  return { range };
}

export function matchesScoreRange(score: number | undefined, { minScore, maxScore }: ScoreRange): boolean {
  if (minScore === undefined && maxScore === undefined) return true;
  // Bangumi uses zero for unrated subjects; they do not belong to a rating range.
  return typeof score === "number" && Number.isFinite(score) && score > 0 &&
    score >= (minScore ?? 0) && score <= (maxScore ?? 10);
}
