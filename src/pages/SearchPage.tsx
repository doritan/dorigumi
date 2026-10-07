import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { ImagePlus, Search, Tag, X } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { searchAnime } from "../api/client";
import { AnimeCard } from "../components/AnimeCard";
import { CatalogResults } from "../components/CatalogResults";
import { SortButton } from "../components/SortButton";
import { StateBlock } from "../components/StateBlock";
import { ImageSearchPanel } from "../components/ImageSearchPanel";
import type { AnimeCard as AnimeCardType, SortMode, SortOrder } from "../types/anime";

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const imageMode = params.get("mode") === "image";
  const requestedQuery = params.get("q")?.trim() ?? "";
  const tag = params.get("tag")?.trim() ?? "";
  const requestedSort = params.get("sort");
  const sort: SortMode = requestedSort === "score" || requestedSort === "heat" ? requestedSort : tag ? "heat" : "match";
  const order: SortOrder = params.get("order") === "asc" ? "asc" : "desc";
  const [query, setQuery] = useState(requestedQuery);
  const [searchAttempt, setSearchAttempt] = useState(0);
  const queryInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setQuery(requestedQuery); }, [requestedQuery]);
  useEffect(() => { if (!imageMode && !tag) queryInputRef.current?.focus(); }, [imageMode, tag]);

  function changeMode(image: boolean) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (image) next.set("mode", "image");
      else next.delete("mode");
      return next;
    }, { replace: true });
  }

  function submitQuery(value: string) {
    if (value.trim() === requestedQuery) setSearchAttempt((attempt) => attempt + 1);
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (value.trim()) next.set("q", value.trim());
      else next.delete("q");
      return next;
    });
  }

  function submit(event: FormEvent) { event.preventDefault(); submitQuery(query); }
  function submitOnEnter(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submitQuery(event.currentTarget.value);
  }

  function changeSort(value: SortMode, direction: SortOrder) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.set("sort", value);
      next.set("order", direction);
      return next;
    });
  }

  function clearTag() {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.delete("tag");
      next.delete("sort");
      next.delete("order");
      return next;
    });
  }

  return (
    <main className="page-stack">
      <div className="search-mode-switch" role="group" aria-label="搜索方式">
        <button type="button" id="text-search-tab" aria-pressed={!imageMode} aria-controls="text-search-panel" onClick={() => changeMode(false)}><Search size={17} aria-hidden="true" />文字搜索</button>
        <button type="button" id="image-search-tab" aria-pressed={imageMode} aria-controls="image-search-panel" onClick={() => changeMode(true)}><ImagePlus size={17} aria-hidden="true" />截图识番</button>
      </div>
      <div id="text-search-panel" role="region" aria-labelledby="text-search-tab" hidden={imageMode}>
        {tag ? <header className="page-heading tag-results-heading">
          <h1>标签找番</h1>
          <p>浏览带有该标签的番剧</p>
          <div className="active-tag-filter"><Tag size={15} aria-hidden="true" /><span>{tag}</span>
            <button type="button" aria-label={`清除标签 ${tag}`} onClick={clearTag}><X size={16} aria-hidden="true" /></button>
          </div>
        </header> : null}
        <form className="search-panel" onSubmit={submit}>
          <label htmlFor="anime-search">搜索番剧</label>
          <input id="anime-search" type="search" ref={queryInputRef} autoFocus={!imageMode && !tag} value={query}
            onChange={(event) => setQuery(event.target.value)} onKeyDown={submitOnEnter}
            placeholder={tag ? "在此标签中搜索番名" : "输入番名或关键词"} />
          <button type="submit" className="search-submit" aria-label="搜索"><Search size={20} aria-hidden="true" /><span>搜索</span></button>
        </form>
        {tag ? <CatalogResults tag={tag} query={requestedQuery} sort={sort === "score" ? "score" : "heat"} order={order} reloadKey={searchAttempt} /> :
          <TextSearchResults query={requestedQuery} sort={sort} order={order} searchAttempt={searchAttempt} />}
        <SortButton value={sort} order={order} modes={tag ? ["heat", "score"] : ["match", "heat", "score"]} onChange={changeSort} />
      </div>
      <div id="image-search-panel" role="region" aria-labelledby="image-search-tab" hidden={!imageMode}>
        <ImageSearchPanel active={imageMode} />
      </div>
    </main>
  );
}

function TextSearchResults({ query, sort, order, searchAttempt }: { query: string; sort: SortMode; order: SortOrder; searchAttempt: number }) {
  const [results, setResults] = useState<AnimeCardType[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setResults([]);
    if (!query) { setStatus("idle"); return; }
    setStatus("loading");
    void searchAnime(query, sort, order).then((items) => {
      if (active) { setResults(items); setStatus("success"); }
    }).catch(() => { if (active) setStatus("error"); });
    return () => { active = false; };
  }, [query, sort, order, retry, searchAttempt]);
  return <>
    {status === "idle" ? <StateBlock title="搜索番剧" detail="输入番名，点击搜索或按回车" /> : null}
    {status === "loading" ? <StateBlock title="加载中" detail="正在搜索 Bangumi" /> : null}
    {status === "error" ? <div><StateBlock title="加载失败，请重试" /><button type="button" className="load-more-retry" onClick={() => setRetry((value) => value + 1)}>重新搜索</button></div> : null}
    {status === "success" && results.length === 0 ? <StateBlock title="暂无结果" /> : null}
    {status === "success" && results.length > 0 ? <section className="anime-grid">{results.map((anime) => <AnimeCard anime={anime} key={anime.id} />)}</section> : null}
  </>;
}
