import { useEffect, useRef, useState } from "react";
import { CalendarDays, X } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { FollowingUpdates } from "./FollowingUpdates";

function BroadcastDialog({ onClose }: { onClose: () => void }) {
  const auth = useAuth();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = overflow;
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);
  return <dialog className="broadcast-dialog" ref={ref} aria-labelledby="broadcast-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="broadcast-dialog-body">
      <header className="broadcast-dialog-heading">
        <div><h2 id="broadcast-title">今日预计播出</h2><p>你追的番，今天的排期</p></div>
        <button className="icon-button" type="button" aria-label="关闭今日预计播出" onClick={onClose}><X size={20} /></button>
      </header>
      {auth.status === "authenticated" ? <FollowingUpdates /> :
        <div className="broadcast-login"><p>登录后查看今天预计播出的追番。</p><Link className="primary-action" to="/user">去登录</Link></div>}
    </div>
  </dialog>;
}

export function TodayBroadcast() {
  const [open, setOpen] = useState(false);
  return <>
    <button className="today-broadcast-button" type="button" aria-label="今日预计播出" aria-haspopup="dialog"
      aria-expanded={open} onClick={() => setOpen(true)}>
      <CalendarDays size={20} aria-hidden="true" /><span>今日<span className="today-broadcast-long">预计播出</span></span>
    </button>
    {open ? <BroadcastDialog onClose={() => setOpen(false)} /> : null}
  </>;
}
