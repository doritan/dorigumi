import type { SortMode } from "../types/anime";

const labels: Record<SortMode, string> = {
  match: "匹配程度",
  heat: "热度",
  score: "评分"
};

export function SortButton({ value, onChange }: { value: SortMode; onChange: (value: SortMode) => void }) {
  return (
    <label className="sort-control">
      <span>排序方式</span>
      <select value={value} onChange={(event) => onChange(event.target.value as SortMode)}>
        <option value="match">{labels.match}</option>
        <option value="heat">{labels.heat}</option>
        <option value="score">{labels.score}</option>
      </select>
    </label>
  );
}
