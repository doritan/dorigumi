import { useEffect, useRef } from "react";
import { Bookmark, Check, Play } from "lucide-react";
import type { FollowStatus } from "../lib/following/followingService";

const options = [
  { status: "wish", label: "想看", Icon: Bookmark },
  { status: "watching", label: "在看", Icon: Play },
  { status: "completed", label: "看过", Icon: Check }
] as const;

type FollowStatusSheetProps = {
  status: FollowStatus | null;
  error: string | null;
  pending: boolean;
  onSelect: (status: FollowStatus) => void;
  onCancel: () => void;
  onClose: () => void;
};

export function FollowStatusSheet({ status, error, pending, onSelect, onCancel, onClose }: FollowStatusSheetProps) {
  const focusedOption = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    focusedOption.current?.focus();
    return () => previousFocus?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !pending) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, pending]);

  return (
    <div className="sheet-backdrop" onClick={(event) => { if (event.target === event.currentTarget && !pending) onClose(); }}>
      <div className="bottom-sheet follow-sheet" role="dialog" aria-modal="true" aria-label="设置追番状态" onClick={(event) => event.stopPropagation()}>
        <h2>设置追番状态</h2>
        {error ? <p className="subject-status-message" role="status">{error}</p> : null}
        <div className="follow-sheet__options">
          {options.map(({ status: nextStatus, label, Icon }) => (
            <button
              key={nextStatus}
              type="button"
              className={`follow-sheet__option${status === nextStatus ? " is-selected" : ""}`}
              aria-pressed={status === nextStatus}
              ref={nextStatus === (status ?? "wish") ? focusedOption : undefined}
              disabled={pending}
              onClick={() => onSelect(nextStatus)}
            >
              <Icon size={18} strokeWidth={2.3} aria-hidden="true" />
              <span>{label}</span>
              {status === nextStatus ? <Check size={17} strokeWidth={2.5} aria-hidden="true" /> : null}
            </button>
          ))}
        </div>
        {status ? <button type="button" className="follow-sheet__cancel" disabled={pending} onClick={onCancel}>取消追番</button> : null}
        <button type="button" disabled={pending} onClick={onClose}>关闭</button>
      </div>
    </div>
  );
}
