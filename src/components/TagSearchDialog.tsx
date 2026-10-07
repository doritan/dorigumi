import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";

export function TagSearchDialog({ tag, onConfirm, onClose }: { tag: string; onConfirm: () => void; onClose: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const headingId = useId();
  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelRef.current?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); }
      if (event.key !== "Tab") return;
      const buttons = dialogRef.current?.querySelectorAll<HTMLButtonElement>("button");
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
      <h2 id={headingId}>搜索此标签？</h2>
      <p>查看带有「{tag}」标签的番剧，默认按热度从高到低排序。</p>
      <div className="tag-search-dialog__actions">
        <button type="button" ref={cancelRef} onClick={onClose}>取消</button>
        <button type="button" className="primary" onClick={onConfirm}>搜索标签</button>
      </div>
    </div>
  </div>, document.body);
}
