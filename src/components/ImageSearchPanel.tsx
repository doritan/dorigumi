import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { AlertCircle, CheckCircle2, ExternalLink, ImagePlus, LoaderCircle, RefreshCw, Search } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { searchAnimeImage } from "../api/client";
import { bangumiImageUrl } from "../lib/bangumi/imageUrl";
import { IMAGE_SEARCH_TYPES, MAX_IMAGE_SEARCH_BYTES, type ImageSearchResult, type ImageSearchSubject } from "../types/imageSearch";

function SubjectMatch({ subject, showCover }: { subject: ImageSearchSubject; showCover: boolean }) {
  const location = useLocation();
  const metadata = [subject.date?.slice(0, 4), subject.platform, subject.totalEpisodes ? `${subject.totalEpisodes} 话` : null].filter(Boolean);
  return (
    <article className={`image-match${showCover && subject.cover ? " image-match--candidate" : ""}`}>
      {showCover && subject.cover ? <img className="image-match__cover" src={bangumiImageUrl(subject.cover, "card")} alt="" loading="lazy" decoding="async" /> : null}
      <div className="image-match__info">
        <h2>{subject.nameCn || subject.name}</h2>
        {subject.nameCn && subject.name !== subject.nameCn ? <p className="image-match__original">{subject.name}</p> : null}
        {!subject.nameCn ? <p className="image-search__notice">Bangumi 暂无中文名，以上显示原名。</p> : null}
        {metadata.length ? <p className="image-match__metadata">{metadata.join(" · ")}</p> : null}
        <div className="image-match__characters">
          <span>识别角色：</span>
          {subject.characters.map(character => (
            <span className="image-match__character" key={character.originalName}>
              {character.nameCn ? (
                character.url ? <a href={character.url} target="_blank" rel="noopener noreferrer">{character.nameCn}</a> : character.nameCn
              ) : <span>角色中文名暂缺<span className="image-match__original">（原名：{character.originalName}）</span></span>}
            </span>
          ))}
        </div>
        <div className="image-match__actions">
          <Link className="image-search__primary" to={`/subject/${subject.id}`} state={{ backgroundLocation: location }}>查看番剧</Link>
          <a className="image-search__external" href={subject.url} target="_blank" rel="noopener noreferrer">打开 Bangumi <ExternalLink size={15} aria-hidden="true" /></a>
        </div>
        <p className="image-match__source">中文名与条目资料来自 Bangumi</p>
      </div>
    </article>
  );
}

export function ImageSearchPanel({ active }: { active: boolean }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [result, setResult] = useState<ImageSearchResult | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const requestIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const pendingRef = useRef(false);

  useEffect(() => {
    if (active) panelRef.current?.focus({ preventScroll: true });
  }, [active]);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => () => {
    requestIdRef.current += 1;
    abortRef.current?.abort();
  }, []);

  function choose(files: FileList | File[] | null) {
    if (pendingRef.current || !files?.length) return;
    if (files.length !== 1) { setError("请一次选择一张截图。"); return; }
    const next = files[0];
    if (!IMAGE_SEARCH_TYPES.some(type => type === next.type)) { setError("目前支持 JPG 和 PNG 图片。"); return; }
    if (!next.size) { setError("这张图片是空文件，请重新选择。"); return; }
    if (next.size > MAX_IMAGE_SEARCH_BYTES) { setError("图片过大，请选择不超过 5 MB 的截图。"); return; }
    requestIdRef.current += 1;
    abortRef.current?.abort();
    setFile(next);
    setResult(null);
    setError("");
  }

  function paste(event: ClipboardEvent<HTMLElement>) {
    const files = Array.from(event.clipboardData.files);
    if (active && files.length) { event.preventDefault(); choose(files); }
  }

  function drop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setDragging(false);
    choose(event.dataTransfer.files);
  }

  async function recognize() {
    if (!file || pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setError("");
    const id = ++requestIdRef.current;
    const abort = new AbortController();
    abortRef.current = abort;
    try {
      const next = await searchAnimeImage(file, abort.signal);
      if (id === requestIdRef.current) setResult(next);
    } catch (cause) {
      if (id === requestIdRef.current && !abort.signal.aborted) {
        setError(cause instanceof Error ? cause.message : "识别失败，截图已保留，请稍后重试。");
      }
    } finally {
      if (id === requestIdRef.current) { pendingRef.current = false; setPending(false); }
    }
  }

  const hasCandidates = Boolean(result && (result.works.length > 1 || result.works.some(work => work.subjects.length > 1 || work.notConfident)));

  return (
    <section className={`image-search${result ? " image-search--has-result" : ""}`} aria-label="图片上传与识别" tabIndex={-1} ref={panelRef} onPaste={paste}>
      <header className="image-search__heading">
        <h1>截图识番</h1>
        <p>上传截图，识别番名与角色中文名。</p>
      </header>
      <input ref={inputRef} type="file" accept="image/jpeg,image/png" aria-label="上传截图" hidden disabled={pending}
        onChange={event => { choose(event.target.files); event.target.value = ""; }} />
      <div className={`image-search__body${file ? " image-search__body--has-image" : ""}`}>
        <div className="image-search__upload">
          {file ? (
            <div className="image-search__selected" onDragOver={event => event.preventDefault()} onDrop={drop}>
              <p className="image-search__eyebrow">你的截图</p>
              {preview ? <img className="image-search__preview" src={preview} alt="待识别的截图" /> : null}
              <div className="image-search__file-row">
                <span title={file.name}>{file.name}</span>
                <button type="button" className="image-search__secondary" disabled={pending} onClick={() => inputRef.current?.click()}><RefreshCw size={16} aria-hidden="true" />更换截图</button>
              </div>
              {!result || error ? <button type="button" className="image-search__primary" onClick={() => void recognize()} disabled={pending}>
                {pending ? <LoaderCircle className="image-search__spinner" size={19} aria-hidden="true" /> : <Search size={19} aria-hidden="true" />}
                {pending ? "识别中" : error ? "重试识别" : "开始识别"}
              </button> : null}
            </div>
          ) : (
            <div className={`image-search__dropzone${dragging ? " is-dragging" : ""}`}
              onDragOver={event => { event.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)} onDrop={drop}>
              <ImagePlus size={62} strokeWidth={1.4} aria-hidden="true" />
              <button type="button" className="image-search__primary" onClick={() => inputRef.current?.click()}>选择截图</button>
              <p className="image-search__desktop-hint">也可以拖入图片，或在此页面粘贴截图</p>
            </div>
          )}
          <p className="image-search__upload-hint">JPG / PNG · 一次一张 · 最大 5 MB</p>
          <p className="image-search__privacy">图片将发送到 AnimeTrace 进行识别。</p>
        </div>
        <div className="image-search__results" aria-live="polite" aria-busy={pending}>
          {pending ? <div className="image-search__status"><LoaderCircle className="image-search__spinner" size={28} aria-hidden="true" /><p>正在识别画面并查找番剧与角色资料…</p></div> : null}
          {error ? <p className="image-search__error" role="alert"><AlertCircle size={18} aria-hidden="true" />{error}</p> : null}
          {file && !pending && !result && !error ? <p className="image-search__notice">确认截图后，点击“开始识别”。角色正脸清晰的画面更容易识别。</p> : null}
          {result && !pending ? (
            <>
              {!result.works.length ? <div className="image-search__status"><ImagePlus size={30} aria-hidden="true" /><h2>没有识别到角色</h2><p>换一张角色正脸清晰的截图试试。</p></div> : null}
              {result.works.some(work => work.subjects.length) ? <p className="image-search__found"><CheckCircle2 size={21} aria-hidden="true" />{hasCandidates ? "请核对候选作品与季度" : "找到这部番剧"}</p> : null}
              {hasCandidates ? <p className="image-search__notice">角色可能出现在不同季度，选择与你的截图对应的条目。</p> : null}
              {result.works.map((work, index) => (
                <div className="image-search__work" key={`${work.name}:${index}`}>
                  {work.subjects.map(subject => <SubjectMatch key={subject.id} subject={subject} showCover={hasCandidates} />)}
                  {!work.subjects.length ? <div className="image-search__unmatched">
                    <h2>{work.matchStatus === "unavailable" ? "已识别到作品，条目资料暂不可用" : "已识别到作品，暂未找到动画条目"}</h2>
                    <p>识别原名：{work.name}</p>
                    <p>角色中文名暂缺（原名：{work.characterNames.join("、")}）</p>
                    <Link className="image-search__external" to={`/search?q=${encodeURIComponent(work.name)}`}>用作品名搜索 <Search size={15} aria-hidden="true" /></Link>
                  </div> : null}
                </div>
              ))}
              {result.truncated ? <p className="image-search__notice">候选较多，当前展示较靠前的结果。可换一张更清晰的截图缩小范围。</p> : null}
            </>
          ) : null}
        </div>
      </div>
    </section>
  );
}
