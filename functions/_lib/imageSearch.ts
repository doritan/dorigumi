import { asPagedData, bangumiFetch, type BangumiEnv } from "./bangumi";
import type { ImageSearchCharacter, ImageSearchResult, ImageSearchSubject, ImageSearchWork } from "../../src/types/imageSearch";

const ANIME_TRACE_BASE = "https://api.animetrace.com";
const MAX_WORKS = 6;
const MAX_SUBJECTS_PER_WORK = 4;
const MAX_ALIAS_CHARACTERS = 10;

type RecordData = Record<string, unknown>;

export class ImageSearchFailure extends Error {
  constructor(message: string, public readonly status = 502, public readonly code = "service_unavailable") {
    super(message);
  }
}

function record(value: unknown): RecordData {
  return value && typeof value === "object" && !Array.isArray(value) ? value as RecordData : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function positiveId(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
}

function normalizeName(value: string): string {
  return value.normalize("NFKC").replace(/\s+/g, "").toLocaleLowerCase();
}

async function animeTrace(path: string, init: RequestInit, signal: AbortSignal): Promise<RecordData> {
  const response = await fetch(`${ANIME_TRACE_BASE}${path}`, {
    ...init,
    signal: AbortSignal.any([signal, AbortSignal.timeout(path.endsWith("/search") ? 30_000 : 15_000)])
  });
  let payload: RecordData;
  try {
    payload = record(await response.json());
  } catch {
    throw new ImageSearchFailure("识别服务暂不可用，请稍后重试。");
  }
  if (payload.code === 17728) {
    throw new ImageSearchFailure("识别服务已达到本次使用上限，请稍后再试。", 429, "usage_limit");
  }
  if (response.status === 429) {
    throw new ImageSearchFailure("识别服务请求频繁，请稍后再试。", 429, "rate_limited");
  }
  if (!response.ok || ![0, 200, 17720].includes(Number(payload.code))) {
    throw new ImageSearchFailure("识别服务暂不可用，请稍后重试。");
  }
  return payload;
}

function characterAliases(raw: RecordData): string[] {
  const names = [text(raw.name)];
  for (const item of Array.isArray(raw.infobox) ? raw.infobox : []) {
    const field = record(item);
    if (field.key === "简体中文名" || field.key === "中文名") {
      names.push(text(field.value));
    } else if (field.key === "别名") {
      if (typeof field.value === "string") names.push(field.value);
      for (const alias of Array.isArray(field.value) ? field.value : []) {
        names.push(text(record(alias).v));
      }
    }
  }
  return names.filter(Boolean).map(normalizeName);
}

function characterChineseName(raw: RecordData): string | null {
  for (const key of ["简体中文名", "中文名"]) {
    const field = (Array.isArray(raw.infobox) ? raw.infobox : []).map(record).find(item => item.key === key);
    if (text(field?.value)) return text(field?.value);
  }
  return null;
}

export async function recognizeImage(file: Blob, env: BangumiEnv, signal: AbortSignal): Promise<ImageSearchResult> {
  const modelList = await animeTrace("/v1/model/list", {}, signal);
  const models = (Array.isArray(modelList.data) ? modelList.data : []).map(record).filter(model => model.enabled === true && text(model.id));
  const model = models.find(item => item.default === true) ?? models[0];
  if (!model) throw new ImageSearchFailure("识别服务目前没有可用模型，请稍后重试。", 503);

  const body = new FormData();
  body.set("model", text(model.id));
  body.set("is_multi", "1");
  body.set("ai_detect", "1");
  body.set("file", file, file.type === "image/png" ? "screenshot.png" : "screenshot.jpg");
  const recognized = await animeTrace("/v1/search", { method: "POST", body }, signal);
  if (!Array.isArray(recognized.data)) throw new ImageSearchFailure("识别服务返回了无法读取的结果，请稍后重试。");

  const grouped = new Map<string, ImageSearchWork>();
  for (const face of recognized.data.map(record)) {
    for (const candidate of (Array.isArray(face.character) ? face.character : []).map(record)) {
      const name = text(candidate.work);
      const character = text(candidate.character);
      if (!name || !character) continue;
      const work = grouped.get(name) ?? { name, characterNames: [], notConfident: false, subjects: [], matchStatus: "unmatched" };
      if (!work.characterNames.includes(character)) work.characterNames.push(character);
      work.notConfident ||= face.not_confident === true;
      grouped.set(name, work);
    }
  }
  const works = [...grouped.values()].slice(0, MAX_WORKS);
  let truncated = grouped.size > MAX_WORKS;

  // De-duplicate Bangumi reads within this upload, including characters shared by seasons.
  const reads = new Map<string, Promise<unknown>>();
  function read(path: string): Promise<unknown> {
    if (!reads.has(path)) {
      reads.set(path, bangumiFetch(path, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)])
      }, env));
    }
    return reads.get(path)!;
  }

  async function characters(subjectId: number, names: string[]): Promise<ImageSearchCharacter[]> {
    const missing = (originalName: string): ImageSearchCharacter => ({ originalName, nameCn: null, id: null, url: null });
    try {
      const rows = await read(`/v0/subjects/${subjectId}/characters`);
      const listed = (Array.isArray(rows) ? rows : []).map(record).filter(row => positiveId(row.id));
      const exact = listed.filter(row => names.some(name => normalizeName(text(row.name)) === normalizeName(name)));
      const needsAliases = names.some(name => !exact.some(row => normalizeName(text(row.name)) === normalizeName(name)));
      const selected = needsAliases ? [...exact, ...listed.slice(0, MAX_ALIAS_CHARACTERS)] : exact;
      const ids = [...new Set(selected.map(row => positiveId(row.id)!))];
      const details = await Promise.allSettled(ids.map(id => read(`/v0/characters/${id}`)));
      const available = details.flatMap(result => result.status === "fulfilled" ? [record(result.value)] : []);
      return names.map(originalName => {
        const found = available.filter(detail => characterAliases(detail).includes(normalizeName(originalName)));
        if (found.length !== 1) return missing(originalName);
        const detail = found[0];
        const id = positiveId(detail.id);
        return { originalName, nameCn: characterChineseName(detail), id, url: id ? `https://bgm.tv/character/${id}` : null };
      });
    } catch {
      return names.map(missing);
    }
  }

  async function subject(id: number, names: string[]): Promise<ImageSearchSubject> {
    const raw = record(await read(`/v0/subjects/${id}`));
    if (raw.type !== 2 || raw.id !== id || !text(raw.name)) throw new Error("Invalid animation subject");
    const images = record(raw.images);
    return {
      id, name: text(raw.name), nameCn: text(raw.name_cn) || null,
      date: text(raw.date) || null, platform: text(raw.platform) || null,
      totalEpisodes: positiveId(raw.total_episodes) ?? positiveId(raw.eps),
      cover: text(images.common) || text(images.large) || null,
      url: `https://bgm.tv/subject/${id}`,
      characters: await characters(id, names)
    };
  }

  // Search preserves candidate seasons; the UI lets the user confirm rather than redirecting.
  for (const work of works) {
    try {
      const search = await bangumiFetch("/v0/search/subjects?limit=5&offset=0", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ keyword: work.name, filter: { type: [2] } }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)])
      }, env);
      const candidates = asPagedData(search).map(record).filter(row => row.type === 2 && positiveId(row.id));
      truncated ||= candidates.length > MAX_SUBJECTS_PER_WORK || Number(record(search).total) > MAX_SUBJECTS_PER_WORK;
      const ids = [...new Set(candidates.map(row => positiveId(row.id)!))].slice(0, MAX_SUBJECTS_PER_WORK);
      const details = await Promise.allSettled(ids.map(id => subject(id, work.characterNames)));
      work.subjects = details.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
      work.matchStatus = work.subjects.length ? "matched" : ids.length ? "unavailable" : "unmatched";
    } catch {
      work.matchStatus = "unavailable";
    }
  }
  return { works, truncated };
}
