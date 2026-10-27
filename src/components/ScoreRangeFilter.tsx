import { type FormEvent, useEffect, useState } from "react";
import { parseScoreRange, type ScoreRange } from "../lib/scoreRange";

export function ScoreRangeFilter({ min, max, onApply }: {
  min: string | null;
  max: string | null;
  onApply: (range: ScoreRange) => void;
}) {
  const [lower, setLower] = useState(min ?? "");
  const [upper, setUpper] = useState(max ?? "");
  const [error, setError] = useState(parseScoreRange(min, max).error);

  useEffect(() => {
    setLower(min ?? "");
    setUpper(max ?? "");
    setError(parseScoreRange(min, max).error);
  }, [min, max]);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = parseScoreRange(lower, upper);
    if (Array.from(event.currentTarget.querySelectorAll("input")).some((input) => input.validity.badInput)) {
      setError("评分请输入 0～10 之间的数字。");
      return;
    }
    setError(result.error);
    if (!result.error) onApply(result.range);
  }

  return <form className="search-score-form" aria-labelledby="score-filter-heading" onSubmit={apply} noValidate>
    <h2 id="score-filter-heading">评分区间</h2>
    <div className="search-score-controls">
      <label>评分下界<input type="number" inputMode="decimal" min="0" max="10" step="0.1" placeholder="不限"
        value={lower} onChange={(event) => { setLower(event.target.value); setError(undefined); }}
        aria-invalid={Boolean(error)} aria-describedby={error ? "score-range-error score-range-hint" : "score-range-hint"} /></label>
      <span className="search-score-separator" aria-hidden="true">至</span>
      <label>评分上界<input type="number" inputMode="decimal" min="0" max="10" step="0.1" placeholder="不限"
        value={upper} onChange={(event) => { setUpper(event.target.value); setError(undefined); }}
        aria-invalid={Boolean(error)} aria-describedby={error ? "score-range-error score-range-hint" : "score-range-hint"} /></label>
      <button type="submit">应用区间</button>
    </div>
    <p id="score-range-hint" className="search-score-hint">0～10 分，包含上下界；留空表示不限，筛选时不含暂无评分的番剧。</p>
    {error ? <p id="score-range-error" className="search-score-error" role="alert">{error}</p> : null}
  </form>;
}
