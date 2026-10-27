import { type FormEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import * as Slider from "@radix-ui/react-slider";
import { ChevronDown } from "lucide-react";
import { parseScoreRange, type ScoreRange } from "../lib/scoreRange";

function displayScore(score: number) {
  return Number.isInteger(score) ? score.toFixed(1) : String(score);
}

export function ScoreRangeFilter({ min, max, onApply }: {
  min: string | null;
  max: string | null;
  onApply: (range: ScoreRange) => void;
}) {
  const [lower, setLower] = useState(min ?? "");
  const [upper, setUpper] = useState(max ?? "");
  const [error, setError] = useState(parseScoreRange(min, max).error);
  const [showPrecision, setShowPrecision] = useState(Boolean(error));
  const dragStart = useRef<[string, string] | null>(null);
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const draft = parseScoreRange(lower, upper);
  const sliderValues = draft.error ? [0, 10] : [draft.range.minScore ?? 0, draft.range.maxScore ?? 10];
  const rangeLabel = draft.error ? "区间待修正" : draft.range.minScore !== undefined && draft.range.maxScore !== undefined
    ? `${displayScore(draft.range.minScore)}～${displayScore(draft.range.maxScore)} 分`
    : draft.range.minScore !== undefined ? `${displayScore(draft.range.minScore)} 分及以上`
      : draft.range.maxScore !== undefined ? `${displayScore(draft.range.maxScore)} 分及以下` : "不限评分";

  useEffect(() => {
    setLower(min ?? "");
    setUpper(max ?? "");
    const result = parseScoreRange(min, max);
    setError(result.error);
    if (result.error) setShowPrecision(true);
  }, [min, max]);

  function slide(values: number[]) {
    // Preserve an unset opposite bound when moving just one thumb.
    if (draft.error || values[0] !== sliderValues[0]) setLower(values[0].toFixed(1));
    if (draft.error || values[1] !== sliderValues[1]) setUpper(values[1].toFixed(1));
    setError(undefined);
  }

  function moveToBoundary(event: KeyboardEvent, index: number) {
    if (event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const values = [...sliderValues];
    if (index === 0) values[0] = event.key === "Home" ? 0 : values[1];
    else values[1] = event.key === "Home" ? values[0] : 10;
    slide(values);
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = parseScoreRange(lower, upper);
    if (Array.from(event.currentTarget.querySelectorAll<HTMLInputElement>('input[type="number"]')).some((input) => input.validity.badInput)) {
      setError("评分请输入 0～10 之间的数字。");
      setShowPrecision(true);
      return;
    }
    setError(result.error);
    if (result.error) setShowPrecision(true);
    if (!result.error) onApply(result.range);
  }

  return <form className="search-score-form" aria-labelledby={`${id}-heading`} onSubmit={apply} noValidate>
    <div className="search-score-heading">
      <h2 id={`${id}-heading`}>评分区间</h2>
      <button type="button" className="search-score-value" aria-label="精确输入评分" aria-expanded={showPrecision}
        aria-controls={`${id}-precision`} onClick={() => setShowPrecision((value) => !value)}>
        <span>{rangeLabel}</span><ChevronDown size={16} aria-hidden="true" />
      </button>
    </div>
    <Slider.Root className="score-slider" value={sliderValues} min={0} max={10} step={0.1} dir="ltr" preserveThumbOrder
      onValueChange={slide} onPointerDown={() => { dragStart.current = [lower, upper]; }}
      onPointerUp={() => { dragStart.current = null; }} onPointerCancel={() => {
        if (dragStart.current) { setLower(dragStart.current[0]); setUpper(dragStart.current[1]); dragStart.current = null; }
      }}>
      <Slider.Track className="score-slider__track"><Slider.Range className="score-slider__range" /></Slider.Track>
      <Slider.Thumb className="score-slider__thumb" aria-label="拖动评分下界" aria-valuemax={sliderValues[1]}
        aria-valuetext={`${displayScore(sliderValues[0])} 分`} aria-describedby={hintId} onKeyDown={(event) => moveToBoundary(event, 0)} />
      <Slider.Thumb className="score-slider__thumb" aria-label="拖动评分上界" aria-valuemin={sliderValues[0]}
        aria-valuetext={`${displayScore(sliderValues[1])} 分`} aria-describedby={hintId} onKeyDown={(event) => moveToBoundary(event, 1)} />
    </Slider.Root>
    <div className="score-slider__ticks" aria-hidden="true"><span>0 分</span><span>5 分</span><span>10 分</span></div>
    <div id={`${id}-precision`} className="search-score-controls" hidden={!showPrecision}>
      <label>评分下界<input type="number" inputMode="decimal" min="0" max="10" step="0.1" placeholder="不限"
        value={lower} onChange={(event) => { setLower(event.target.value); setError(undefined); }}
        aria-invalid={Boolean(error)} aria-describedby={error ? `${errorId} ${hintId}` : hintId} /></label>
      <span className="search-score-separator" aria-hidden="true">至</span>
      <label>评分上界<input type="number" inputMode="decimal" min="0" max="10" step="0.1" placeholder="不限"
        value={upper} onChange={(event) => { setUpper(event.target.value); setError(undefined); }}
        aria-invalid={Boolean(error)} aria-describedby={error ? `${errorId} ${hintId}` : hintId} /></label>
    </div>
    <button type="submit" className="search-score-apply">应用区间</button>
    <p id={hintId} className="search-score-hint">拖动选择，点分值可精确输入；应用后生效。区间含上下界；留空不限，设定区间后不含暂无评分。</p>
    {error ? <p id={errorId} className="search-score-error" role="alert">{error}</p> : null}
  </form>;
}
