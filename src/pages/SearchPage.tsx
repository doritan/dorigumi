import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from "react";
import { ImagePlus, Search } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { searchAnime } from "../api/client";
import { AnimeCard } from "../components/AnimeCard";
import { SortButton } from "../components/SortButton";
import { StateBlock } from "../components/StateBlock";
import { ImageSearchPanel } from "../components/ImageSearchPanel";
import type { AnimeCard as AnimeCardType, SortMode } from "../types/anime";

export function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const imageMode = searchParams.get("mode") === "image";
  const requestedQuery = searchParams.get("q");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortMode>("match");
  const [results, setResults] = useState<AnimeCardType[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const requestIdRef = useRef(0);
  const queryInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!imageMode) queryInputRef.current?.focus();
  }, [imageMode]);

  useEffect(() => {
    if (requestedQuery) {
      setQuery(requestedQuery);
      void runSearch("match", requestedQuery);
    }
  }, [requestedQuery]);

  function changeMode(image: boolean) {
    setSearchParams(previous => {
      const next = new URLSearchParams(previous);
      if (image) next.set("mode", "image");
      else next.delete("mode");
      return next;
    }, { replace: true });
  }

  async function runSearch(nextSort = sort, nextQuery = query) {
    const trimmedQuery = nextQuery.trim();
    if (!trimmedQuery) {
      requestIdRef.current += 1;
      setResults([]);
      setStatus("idle");
      return;
    }
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    setStatus("loading");
    try {
      const nextResults = await searchAnime(trimmedQuery, nextSort);
      if (requestId !== requestIdRef.current) return;
      setResults(nextResults);
      setStatus("success");
    } catch {
      if (requestId !== requestIdRef.current) return;
      setStatus("error");
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void runSearch();
  }

  function submitOnEnter(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    if (event.nativeEvent.isComposing) return;
    event.preventDefault();
    void runSearch(sort, event.currentTarget.value);
  }

  function changeSort(value: SortMode) {
    setSort(value);
    if (query.trim()) void runSearch(value);
  }

  return (
    <main className="page-stack">
      <div className="search-mode-switch" role="group" aria-label="搜索方式">
        <button type="button" id="text-search-tab" aria-pressed={!imageMode} aria-controls="text-search-panel" onClick={() => changeMode(false)}><Search size={17} aria-hidden="true" />文字搜索</button>
        <button type="button" id="image-search-tab" aria-pressed={imageMode} aria-controls="image-search-panel" onClick={() => changeMode(true)}><ImagePlus size={17} aria-hidden="true" />截图识番</button>
      </div>
      <div id="text-search-panel" role="region" aria-labelledby="text-search-tab" hidden={imageMode}>
      <form className="search-panel" onSubmit={submit}>
        <label htmlFor="anime-search">搜索番剧</label>
        <input
          id="anime-search"
          type="search"
          ref={queryInputRef}
          autoFocus={!imageMode}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={submitOnEnter}
          placeholder="输入番名或关键词"
        />
        <button type="submit" className="search-submit" aria-label="搜索">
          <Search size={20} aria-hidden="true" />
          <span>搜索</span>
        </button>
      </form>
      {status === "idle" ? <StateBlock title="搜索番剧" detail="输入番名，点击搜索或按回车" /> : null}
      {status === "loading" ? <StateBlock title="加载中" detail="正在搜索 Bangumi" /> : null}
      {status === "error" ? <StateBlock title="加载失败，请重试" /> : null}
      {status === "success" && results.length === 0 ? <StateBlock title="暂无结果" /> : null}
      {status === "success" && results.length > 0 ? (
        <section className="anime-grid">
          {results.map((anime) => (
            <AnimeCard anime={anime} key={anime.id} />
          ))}
        </section>
      ) : null}
      <SortButton value={sort} onChange={changeSort} />
      </div>
      <div id="image-search-panel" role="region" aria-labelledby="image-search-tab" hidden={!imageMode}>
        <ImageSearchPanel active={imageMode} />
      </div>
    </main>
  );
}
