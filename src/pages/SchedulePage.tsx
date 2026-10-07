import { useState } from "react";
import { getSchedule } from "../api/client";
import { AnimeCard } from "../components/AnimeCard";
import { SortButton } from "../components/SortButton";
import { StateBlock } from "../components/StateBlock";
import { useAsyncResource } from "../hooks/useAsyncResource";
import type { SortMode, SortOrder } from "../types/anime";

const weekdays = [
  { id: 1, label: "周一" },
  { id: 2, label: "周二" },
  { id: 3, label: "周三" },
  { id: 4, label: "周四" },
  { id: 5, label: "周五" },
  { id: 6, label: "周六" },
  { id: 7, label: "周日" }
];

export function SchedulePage() {
  const today = new Date().getDay() || 7;
  const [weekday, setWeekday] = useState(today);
  const [sort, setSort] = useState<SortMode>("heat");
  const [order, setOrder] = useState<SortOrder>("desc");
  const state = useAsyncResource(() => getSchedule(weekday, sort, order), [weekday, sort, order]);
  const items = state.status === "success" ? state.data[0]?.items ?? [] : [];

  return (
    <main className="page-stack">
      <header className="page-heading">
        <h1>时间表</h1>
        <p>查看本周更新番剧</p>
      </header>
      <nav className="weekday-tabs" aria-label="星期">
        {weekdays.map((day) => (
          <button
            key={day.id}
            type="button"
            className={day.id === weekday ? "active" : ""}
            aria-pressed={day.id === weekday}
            onClick={() => setWeekday(day.id)}
          >
            {day.label}
          </button>
        ))}
      </nav>
      {state.status === "loading" ? <StateBlock title="加载中" detail="正在读取时间表" /> : null}
      {state.status === "error" ? <StateBlock title="加载失败，请重试" /> : null}
      {state.status === "success" && items.length === 0 ? <StateBlock title="暂无更新" /> : null}
      {items.length > 0 ? (
        <section className="anime-grid">
          {items.map((anime) => (
            <AnimeCard anime={anime} key={anime.id} />
          ))}
        </section>
      ) : null}
      <SortButton value={sort} order={order} onChange={(mode, direction) => { setSort(mode); setOrder(direction); }} />
    </main>
  );
}
