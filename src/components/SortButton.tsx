import { ArrowDown, ArrowUp, X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import type { SortMode, SortOrder } from "../types/anime";

const labels: Record<SortMode, string> = {
  match: "匹配程度",
  heat: "热度",
  score: "评分"
};

const options: SortMode[] = ["match", "heat", "score"];

// Mixer-fader glyph: chrome rails with lit caps, drawn on the Lucide 24px grid.
function SortGlyph() {
  return (
    <svg className="sort-glyph" width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path className="sort-glyph__rail" d="M6 4v16M12 4v16M18 4v16" />
      <rect className="sort-glyph__cap" x="3" y="12.5" width="6" height="4" rx="1.5" />
      <rect className="sort-glyph__cap" x="9" y="6" width="6" height="4" rx="1.5" />
      <rect className="sort-glyph__cap" x="15" y="9.5" width="6" height="4" rx="1.5" />
    </svg>
  );
}

export function SortButton({ value, order = "desc", onChange, modes = options }: {
  value: SortMode;
  order?: SortOrder;
  onChange: (value: SortMode, order: SortOrder) => void;
  modes?: readonly SortMode[];
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [open]);

  function choose(nextValue: SortMode) {
    const nextOrder = nextValue === value && order === "desc" ? "asc" : "desc";
    onChange(nextValue, nextOrder);
    setOpen(false);
  }

  const orderLabel = order === "desc" ? "从高到低" : "从低到高";
  const DirectionIcon = order === "desc" ? ArrowDown : ArrowUp;

  return (
    <div className={`sort-control${open ? " is-open" : ""}`}>
      <button
        type="button"
        className="sort-trigger"
        aria-label={`排序 ${labels[value]} ${orderLabel}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((current) => !current)}
      >
        <SortGlyph />
        <span>排序</span>
        <strong>{labels[value]} <span className="sort-direction" aria-hidden="true">{order === "desc" ? "↓" : "↑"}</span></strong>
      </button>
      {open ? (
        <>
          <button
            type="button"
            className="sort-backdrop"
            aria-label="关闭排序菜单"
            onClick={() => setOpen(false)}
          />
          <section id={panelId} className="sort-sheet" role="dialog" aria-label="排序方式">
            <div className="sort-sheet__header">
              <span>排序方式</span>
              <button type="button" className="sort-sheet__close" aria-label="关闭排序菜单" onClick={() => setOpen(false)}>
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <p className="sort-sheet__hint">再次点击已选项，切换升降序</p>
            <div className="sort-options" role="listbox" aria-label="排序方式">
              {modes.map((option) => {
                const selected = option === value;
                return (
                  <button
                    key={option}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    aria-label={selected ? `${labels[option]} ${orderLabel}` : labels[option]}
                    className="sort-option"
                    onClick={() => choose(option)}
                  >
                    <span>{labels[option]}</span>
                    {selected ? <DirectionIcon size={18} aria-hidden="true" /> : null}
                  </button>
                );
              })}
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
