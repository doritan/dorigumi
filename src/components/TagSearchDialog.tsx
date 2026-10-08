import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { normalizeSearchTags } from "../lib/searchTags";

export function TagSearchDialog({ tags, initialTag, onConfirm, onClose }: {
  tags: string[];
  initialTag?: string;
  onConfirm: (tags: string[]) => void;
  onClose: () => void;
}) {
  const [selectedTags, setSelectedTags] = useState<string[]>(initialTag ? [initialTag] : []);
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const headingId = useId();
  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelRef.current?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); }
      if (event.key !== "Tab") return;
      const buttons = dialogRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
      if (!buttons?.length) return;
      const first = buttons[0], last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("keydown", onKeyDown); previousFocus?.focus(); };
  }, [onClose]);
  return createPortal(<div className="sheet-backdrop" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="bottom-sheet tag-search-dialog" ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={headingId}>
      <h2 id={headingId}>选择标签搜索</h2>
      <p>可选择多个标签，结果同时满足所有已选标签，默认按热度从高到低排序。</p>
      <div className="tag-list tag-search-dialog__tags" role="group" aria-label="可选标签">
        {normalizeSearchTags(tags).map((tag) => <button type="button" key={tag} aria-pressed={selectedTags.includes(tag)}
          onClick={() => setSelectedTags((previous) => previous.includes(tag) ? previous.filter((value) => value !== tag) : [...previous, tag])}>{tag}</button>)}
      </div>
      <span className="tag-search-dialog__count" role="status">已选 {selectedTags.length} 个标签</span>
      <div className="tag-search-dialog__actions">
        <button type="button" ref={cancelRef} onClick={onClose}>取消</button>
        <button type="button" className="primary" disabled={!selectedTags.length} onClick={() => onConfirm(selectedTags)}>搜索标签</button>
      </div>
    </div>
  </div>, document.body);
}
