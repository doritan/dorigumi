import { type FormEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ImagePlus, Search, SlidersHorizontal, Tag, X } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { searchAnime } from "../api/client";
import { AnimeCard } from "../components/AnimeCard";
import { CatalogResults } from "../components/CatalogResults";
import { SortButton } from "../components/SortButton";
import { ScoreRangeFilter } from "../components/ScoreRangeFilter";
import { StateBlock } from "../components/StateBlock";
import { ImageSearchPanel } from "../components/ImageSearchPanel";
import type { AnimeCard as AnimeCardType, SortMode, SortOrder } from "../types/anime";
import { ANIME_PLATFORMS } from "../types/anime";
import { normalizeSearchTags } from "../lib/searchTags";
import { parseScoreRange, type ScoreRange } from "../lib/scoreRange";

// Curated from Bangumi animation tags; survey and counts: docs/bangumi-anime-genres.csv.
const ANIME_GENRES = [
  "科幻", "恋爱", "日常", "悬疑", "搞笑", "奇幻", "战斗", "校园", "热血", "推理",
  "冒险", "治愈", "运动", "音乐", "机战", "异世界", "百合", "青春", "历史", "美食",
  "后宫", "偶像", "萌", "穿越", "催泪", "萝卜", "龙傲天", "吐槽", "纯爱", "轻百合",
  "喜剧", "猎奇", "魔法少女", "励志", "超能力", "治愈系", "致郁", "职场", "乐队", "智斗",
  "公路片", "战争", "魔法", "BL", "乙女向", "轮回", "剧情", "性转", "网游", "爱情",
  "子供向", "群像", "科普", "竞技", "电波", "赛博朋克", "末世", "吸血鬼", "耽美", "凤傲天",
  "萌系", "恶搞", "恐怖", "意识流", "惊悚", "玄幻", "特摄", "旅行", "妖怪", "血腥",
  "动作", "游戏", "僵尸", "暴力美学", "家庭喜剧", "友情", "心理", "武侠", "动物", "反乌托邦",
  "转生", "成长", "亲情", "棒球", "赌博", "体育", "黑暗", "脑洞", "丧尸", "灵异",
  "麻将", "犯罪", "废土", "机器人", "乙女", "将棋", "怪谈", "宗教", "家庭", "赛车",
  "种田", "拳击", "乒乓", "社会问题", "机甲", "逆后宫", "露营", "足球", "政治", "悲剧",
  "枪战", "卡牌", "黑帮", "军事", "排球", "篮球", "滑冰", "单元剧", "童话", "恋爱喜剧",
  "仙侠", "摇滚", "忍者", "蒸汽朋克", "生存", "讽刺", "修仙", "超现实", "格斗", "变身",
  "神话", "平行宇宙", "落语", "空战", "生活", "经济", "料理"
];

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const imageMode = params.get("mode") === "image";
  const requestedQuery = params.get("q")?.trim() ?? "";
  const tags = useMemo(() => normalizeSearchTags(params.getAll("tag")), [params]);
  const platform = ANIME_PLATFORMS.find((value) => value === params.get("platform")) ?? "";
  const minScoreParam = params.get("minScore");
  const maxScoreParam = params.get("maxScore");
  const { range: scoreRange, error: scoreRangeError } = parseScoreRange(minScoreParam, maxScoreParam);
  const hasScoreRange = scoreRange.minScore !== undefined || scoreRange.maxScore !== undefined;
  const hasFilters = Boolean(tags.length || platform || hasScoreRange || scoreRangeError);
  const requestedSort = params.get("sort");
  const sort: SortMode = requestedSort === "score" || requestedSort === "heat" ? requestedSort : hasFilters ? "heat" : "match";
  const order: SortOrder = params.get("order") === "asc" ? "asc" : "desc";
  const [query, setQuery] = useState(requestedQuery);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [showAllGenres, setShowAllGenres] = useState(false);
  const [tagInput, setTagInput] = useState("");
  const [tagMessage, setTagMessage] = useState("");
  const [searchAttempt, setSearchAttempt] = useState(0);
  const queryInputRef = useRef<HTMLInputElement>(null);
  const filterToggleRef = useRef<HTMLButtonElement>(null);
  const filterCount = tags.length + Number(Boolean(platform)) + Number(hasScoreRange || Boolean(scoreRangeError));

  useEffect(() => { setQuery(requestedQuery); }, [requestedQuery]);
  useEffect(() => { if (!imageMode && !hasFilters) queryInputRef.current?.focus(); }, [imageMode, hasFilters]);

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

  function changeTags(values: string[], applyQuery = false) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.delete("tag");
      for (const tag of normalizeSearchTags(values)) next.append("tag", tag);
      if (applyQuery && values.length) {
        if (sort === "match") next.delete("sort");
        if (query.trim()) next.set("q", query.trim());
        else next.delete("q");
      }
      return next;
    });
  }

  function toggleTag(tag: string) {
    const selected = tags.includes(tag);
    changeTags(selected ? tags.filter((value) => value !== tag) : [...tags, tag], !selected);
    setTagMessage("");
  }

  function addTag() {
    const tag = tagInput.trim();
    if (!tag) return;
    if (tags.includes(tag)) setTagMessage(`标签「${tag}」已添加`);
    else { changeTags([...tags, tag], true); setTagMessage(`已添加标签「${tag}」`); }
    setTagInput("");
  }

  function changePlatform(value: string) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (value) {
        next.set("platform", value);
        if (sort === "match") next.delete("sort");
        if (query.trim()) next.set("q", query.trim());
        else next.delete("q");
      } else next.delete("platform");
      return next;
    });
  }

  function clearFilters() {
    setTagMessage("");
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.delete("tag");
      next.delete("platform");
      next.delete("minScore");
      next.delete("maxScore");
      return next;
    });
  }

  function changeScoreRange(range: ScoreRange, applyQuery = true) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      for (const key of ["minScore", "maxScore"] as const) {
        if (range[key] === undefined) next.delete(key);
        else next.set(key, String(range[key]));
      }
      if (applyQuery) {
        if (sort === "match") next.delete("sort");
        if (query.trim()) next.set("q", query.trim());
        else next.delete("q");
      }
      return next;
    });
  }

  function closeFilters() {
    setFiltersOpen(false);
    filterToggleRef.current?.focus();
  }

  return (
    <main className="page-stack search-page">
      <div className="search-mode-switch" role="group" aria-label="搜索方式">
        <button type="button" id="text-search-tab" aria-pressed={!imageMode} aria-controls="text-search-panel" onClick={() => changeMode(false)}><Search size={17} aria-hidden="true" />文字搜索</button>
        <button type="button" id="image-search-tab" aria-pressed={imageMode} aria-controls="image-search-panel" onClick={() => changeMode(true)}><ImagePlus size={17} aria-hidden="true" />截图识番</button>
      </div>
      <div id="text-search-panel" role="region" aria-labelledby="text-search-tab" hidden={imageMode}>
        <form className="search-panel" onSubmit={submit}>
          <h1 className="search-panel__title"><label htmlFor="anime-search">搜索番剧</label></h1>
          <input id="anime-search" type="search" ref={queryInputRef} autoFocus={!imageMode && !hasFilters} value={query}
            onChange={(event) => setQuery(event.target.value)} onKeyDown={submitOnEnter}
            placeholder={hasFilters ? "在筛选结果中搜索番名" : "输入番名或关键词"} />
          <button type="submit" className="search-submit" aria-label="搜索"><Search size={20} aria-hidden="true" /><span>搜索</span></button>
        </form>
        <div className="search-filter-toolbar">
          <button type="button" className="search-filter-toggle" ref={filterToggleRef} aria-expanded={filtersOpen}
            aria-controls="search-filter-panel" onClick={() => setFiltersOpen((value) => !value)}>
            <SlidersHorizontal size={18} aria-hidden="true" />
            <span>{filtersOpen ? "收起筛选" : "筛选"}</span>
            {filterCount ? <span className="search-filter-count" aria-label={`已选 ${filterCount} 项`}>{filterCount}</span> : null}
            <ChevronDown size={16} aria-hidden="true" />
          </button>
          <SortButton value={sort} order={order} modes={hasFilters ? ["heat", "score"] : ["match", "heat", "score"]} onChange={changeSort} />
        </div>
        <section id="search-filter-panel" className="search-filters search-filters--collapsible" aria-label="番剧筛选" hidden={!filtersOpen}
          onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); closeFilters(); } }}>
          <header className="search-filters-header">
            <div><h2>筛选条件</h2><p id="search-filter-hint">题材可多选，搭配类型与评分找到想看的番剧</p></div>
            <button type="button" className="search-filter-close" aria-label="关闭筛选" onClick={closeFilters}><X size={20} aria-hidden="true" /></button>
          </header>
          <div className="search-filters-body">
            <div className="search-filter-group search-filter-genres">
              <div className="search-filter-heading">
                <h2 id="genre-filter-heading">题材类型 <span aria-hidden="true">可多选</span></h2>
                <button type="button" className="search-genre-toggle" aria-expanded={showAllGenres} aria-controls="genre-filter-options"
                  onClick={() => setShowAllGenres((value) => !value)}>{showAllGenres ? "收起题材" : "更多题材"}</button>
              </div>
              <div id="genre-filter-options" className={`search-genre-options${showAllGenres ? " search-genre-options--expanded" : ""}`} role="group" aria-labelledby="genre-filter-heading" aria-describedby="search-filter-hint">
                <button type="button" aria-pressed={!tags.length} onClick={() => changeTags([])}>全部</button>
                {ANIME_GENRES.filter((genre, index) => showAllGenres || index < 8 || tags.includes(genre)).map((genre) => <button type="button" key={genre} aria-pressed={tags.includes(genre)}
                  onClick={() => toggleTag(genre)}>{genre}</button>)}
              </div>
              <form className="search-tag-form" onSubmit={(event) => { event.preventDefault(); addTag(); }}>
                <label htmlFor="search-tag-input">添加标签</label>
                <div className="search-tag-form__controls">
                  <input id="search-tag-input" value={tagInput} placeholder="例如：漫画改、原创"
                    onChange={(event) => { setTagInput(event.target.value); setTagMessage(""); }}
                    onKeyDown={(event) => {
                      if (event.key !== "Enter") return;
                      event.preventDefault();
                      if (!event.nativeEvent.isComposing) addTag();
                    }} />
                  <button type="submit" disabled={!tagInput.trim()}>添加标签</button>
                </div>
                <span className="search-tag-message" role="status">{tagMessage}</span>
              </form>
            </div>
            <div className="search-filter-group">
              <h2 id="platform-filter-heading">播放类型</h2>
              <div className="search-genre-options" role="group" aria-labelledby="platform-filter-heading">
                <button type="button" aria-pressed={!platform} onClick={() => changePlatform("")}>全部</button>
                {ANIME_PLATFORMS.map((value) => <button type="button" key={value} aria-pressed={platform === value}
                  onClick={() => changePlatform(value)}>{value}</button>)}
              </div>
            </div>
            <ScoreRangeFilter min={minScoreParam} max={maxScoreParam} onApply={changeScoreRange} />
          </div>
          <footer className="search-filters-footer">题材和类型即选即用，评分调整后点击「应用区间」。</footer>
        </section>
        {hasFilters ? <div className="search-active-filters" aria-label="已选筛选条件">
          {tags.map((tag) => <div className="active-tag-filter" key={tag}><Tag size={15} aria-hidden="true" />
            <span>已选{ANIME_GENRES.includes(tag) ? "题材" : "标签"}：{tag}</span>
            <button type="button" aria-label={`清除${ANIME_GENRES.includes(tag) ? "题材" : "标签"} ${tag}`}
              onClick={() => toggleTag(tag)}><X size={16} aria-hidden="true" /></button>
          </div>)}
          {platform ? <div className="active-tag-filter"><span>播放类型：{platform}</span>
            <button type="button" aria-label={`清除播放类型 ${platform}`} onClick={() => changePlatform("")}><X size={16} aria-hidden="true" /></button>
          </div> : null}
          {hasScoreRange || scoreRangeError ? <div className="active-tag-filter"><span>评分：{scoreRangeError ? "区间无效" : `${scoreRange.minScore ?? 0}～${scoreRange.maxScore ?? 10} 分`}</span>
            <button type="button" aria-label="清除评分区间" onClick={() => changeScoreRange({}, false)}><X size={16} aria-hidden="true" /></button>
          </div> : null}
          <button type="button" className="search-filter-reset" onClick={clearFilters}>重置筛选</button>
        </div> : null}
        {scoreRangeError && !filtersOpen ? <div className="search-filter-error" role="alert"><span>{scoreRangeError}</span>
          <button type="button" onClick={() => setFiltersOpen(true)}>修改评分</button></div> : null}
        {scoreRangeError ? null : hasFilters ? <CatalogResults tags={tags} platform={platform} query={requestedQuery} {...scoreRange} sort={sort === "score" ? "score" : "heat"} order={order} reloadKey={searchAttempt} /> :
          <TextSearchResults query={requestedQuery} sort={sort} order={order} searchAttempt={searchAttempt} />}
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
    {status === "loading" ? <StateBlock title="加载中" detail="正在搜索 Bangumi" /> : null}
    {status === "error" ? <div><StateBlock title="加载失败，请重试" /><button type="button" className="load-more-retry" onClick={() => setRetry((value) => value + 1)}>重新搜索</button></div> : null}
    {status === "success" && results.length === 0 ? <StateBlock title="暂无结果" /> : null}
    {status === "success" && results.length > 0 ? <section className="anime-grid">{results.map((anime) => <AnimeCard anime={anime} key={anime.id} />)}</section> : null}
  </>;
}
