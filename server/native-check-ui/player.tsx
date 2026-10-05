import { useState } from "react";
import { createRoot } from "react-dom/client";
import { ResumePlayer } from "../../src/components/ResumePlayer";
import type { AppSupabaseClient } from "../../src/lib/supabase/client";
import type { PlaybackProgress } from "../../src/lib/playback/progressService";
import "../../src/styles/global.css";

// This isolated browser check uses real media and the production component.
// Progress is kept in this browser's local storage; it never writes user data.
const input = JSON.parse(localStorage.getItem("input")!) as { record: PlaybackProgress; videoUrl: string };
const client = { from() {
  const query = { select() { return query; }, eq() { return query; }, async maybeSingle() {
    return { data: JSON.parse(localStorage.getItem("progress") || "null"), error: null };
  }, async upsert(value: PlaybackProgress) {
    localStorage.setItem("progress", JSON.stringify(value)); return { error: null };
  } };
  return query;
} } as unknown as AppSupabaseClient;

function App() {
  const [watching, setWatching] = useState(true);
  return <main className="page-stack watch-page"><h1>精确续播验收 · {input.record.source_label}</h1>
    <section className="watch-player-panel">{watching
      ? <ResumePlayer client={client} record={input.record} videoUrl={input.videoUrl} isHls={false}
        title="生产媒体验收" onPosition={() => {}} />
      : <button onClick={() => setWatching(true)}>继续观看</button>}</section>
    {watching ? <button onClick={() => setWatching(false)}>离开播放页</button> : null}
  </main>;
}
createRoot(document.getElementById("root")!).render(<App />);
