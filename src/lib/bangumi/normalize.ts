import type { AiringInfo, AnimeCard, CharacterPreview, Episode, StaffPreview } from "../../types/anime";

type AnyRecord = Record<string, unknown>;

function asRecord(value: unknown): AnyRecord {
  return value && typeof value === "object" ? (value as AnyRecord) : {};
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function firstImage(images: AnyRecord): string {
  return (
    asString(images.large) ??
    asString(images.common) ??
    asString(images.medium) ??
    asString(images.grid) ??
    asString(images.small) ??
    ""
  );
}

function collectionHeat(collection: AnyRecord): number | undefined {
  const wish = asNumber(collection.wish) ?? 0;
  const doing = asNumber(collection.doing) ?? 0;
  const collect = asNumber(collection.collect) ?? 0;
  const onHold = asNumber(collection.on_hold) ?? 0;
  const dropped = asNumber(collection.dropped) ?? 0;
  const total = wish + doing + collect + onHold + dropped;
  return total > 0 ? total : undefined;
}

const WEEKDAY_VALUES = new Map<string, { weekday: number; weekdayLabel: string }>([
  ["1", { weekday: 1, weekdayLabel: "周一" }],
  ["一", { weekday: 1, weekdayLabel: "周一" }],
  ["周一", { weekday: 1, weekdayLabel: "周一" }],
  ["星期一", { weekday: 1, weekdayLabel: "周一" }],
  ["月曜日", { weekday: 1, weekdayLabel: "周一" }],
  ["2", { weekday: 2, weekdayLabel: "周二" }],
  ["二", { weekday: 2, weekdayLabel: "周二" }],
  ["周二", { weekday: 2, weekdayLabel: "周二" }],
  ["星期二", { weekday: 2, weekdayLabel: "周二" }],
  ["火曜日", { weekday: 2, weekdayLabel: "周二" }],
  ["3", { weekday: 3, weekdayLabel: "周三" }],
  ["三", { weekday: 3, weekdayLabel: "周三" }],
  ["周三", { weekday: 3, weekdayLabel: "周三" }],
  ["星期三", { weekday: 3, weekdayLabel: "周三" }],
  ["水曜日", { weekday: 3, weekdayLabel: "周三" }],
  ["4", { weekday: 4, weekdayLabel: "周四" }],
  ["四", { weekday: 4, weekdayLabel: "周四" }],
  ["周四", { weekday: 4, weekdayLabel: "周四" }],
  ["星期四", { weekday: 4, weekdayLabel: "周四" }],
  ["木曜日", { weekday: 4, weekdayLabel: "周四" }],
  ["5", { weekday: 5, weekdayLabel: "周五" }],
  ["五", { weekday: 5, weekdayLabel: "周五" }],
  ["周五", { weekday: 5, weekdayLabel: "周五" }],
  ["星期五", { weekday: 5, weekdayLabel: "周五" }],
  ["金曜日", { weekday: 5, weekdayLabel: "周五" }],
  ["6", { weekday: 6, weekdayLabel: "周六" }],
  ["六", { weekday: 6, weekdayLabel: "周六" }],
  ["周六", { weekday: 6, weekdayLabel: "周六" }],
  ["星期六", { weekday: 6, weekdayLabel: "周六" }],
  ["土曜日", { weekday: 6, weekdayLabel: "周六" }],
  ["7", { weekday: 7, weekdayLabel: "周日" }],
  ["日", { weekday: 7, weekdayLabel: "周日" }],
  ["天", { weekday: 7, weekdayLabel: "周日" }],
  ["周日", { weekday: 7, weekdayLabel: "周日" }],
  ["周天", { weekday: 7, weekdayLabel: "周日" }],
  ["星期日", { weekday: 7, weekdayLabel: "周日" }],
  ["星期天", { weekday: 7, weekdayLabel: "周日" }],
  ["日曜日", { weekday: 7, weekdayLabel: "周日" }]
]);

function asStringArray(value: unknown): string[] {
  if (typeof value === "string" && value.trim()) return [value.trim()];
  if (!Array.isArray(value)) return [];

  return value
    .map((item) => {
      if (typeof item === "string") return item.trim();
      const record = asRecord(item);
      return asString(record.v) ?? asString(record.value) ?? asString(record.name) ?? "";
    })
    .filter((item) => item.length > 0);
}

function infoValueToText(value: unknown): string | undefined {
  if (typeof value === "string") return asString(value);
  if (Array.isArray(value)) return asStringArray(value).join("、") || undefined;

  const record = asRecord(value);
  return asString(record.v) ?? asString(record.value) ?? asString(record.name);
}

function infoboxValues(rawInfobox: unknown, keys: string[]): string[] {
  const infobox = Array.isArray(rawInfobox) ? rawInfobox : [];
  const wanted = new Set(keys);
  const values: string[] = [];

  for (const item of infobox) {
    const record = asRecord(item);
    const key = asString(record.key)?.trim();
    if (!key || !wanted.has(key)) continue;

    const value = infoValueToText(record.value);
    if (value) values.push(value);
  }

  return values;
}

function firstInfoboxValue(rawInfobox: unknown, keys: string[]): string | undefined {
  return infoboxValues(rawInfobox, keys)[0];
}

function normalizeDateText(value: string | undefined): string | undefined {
  if (!value) return undefined;

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;

  const dateMatch = /(\d{4})\D+(\d{1,2})\D+(\d{1,2})/.exec(value);
  if (!dateMatch) return undefined;

  return `${dateMatch[1]}-${dateMatch[2].padStart(2, "0")}-${dateMatch[3].padStart(2, "0")}`;
}

function parseDateValue(value: string | undefined): number | null {
  const normalized = normalizeDateText(value);
  if (!normalized) return null;
  const time = Date.parse(`${normalized}T00:00:00Z`);
  return Number.isFinite(time) ? time : null;
}

function normalizeWeekday(value: string | undefined): { weekday?: number; weekdayLabel?: string } {
  if (!value) return {};
  const compact = value.replace(/\s/g, "");
  const isDateLike =
    /^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}/.test(compact) ||
    /\d{4}年\d{1,2}月\d{1,2}日?/.test(compact) ||
    /^\d{1,2}月\d{1,2}日?$/.test(compact) ||
    /^\d{1,2}[-/.]\d{1,2}$/.test(compact);
  if (isDateLike) {
    return {};
  }

  for (const [key, result] of WEEKDAY_VALUES) {
    if (/^\d$/.test(key)) {
      if (compact === key) return result;
      continue;
    }
    if (compact.includes(key)) return result;
  }

  return { weekdayLabel: value };
}

function normalizeTime(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const match = /([01]?\d|2[0-3]):([0-5]\d)/.exec(value);
  return match ? `${match[1].padStart(2, "0")}:${match[2]}` : undefined;
}

function dateOnlyTime(value: Date): number {
  return Date.UTC(value.getFullYear(), value.getMonth(), value.getDate());
}

export function latestAiredEpisode(episodes: Episode[], today = new Date()): number | null {
  const todayTime = dateOnlyTime(today);
  return episodes.reduce<number | null>((latest, episode) => {
    const airTime = parseDateValue(episode.airdate);
    if (airTime === null || airTime > todayTime || !Number.isFinite(episode.sort) || episode.sort <= 0) {
      return latest;
    }
    return latest === null ? episode.sort : Math.max(latest, episode.sort);
  }, null);
}

export function normalizeSubject(raw: unknown): AnimeCard {
  const subject = asRecord(raw);
  const images = asRecord(subject.images);
  const rating = asRecord(subject.rating);
  const collection = asRecord(subject.collection);
  const rawTags = Array.isArray(subject.tags) ? subject.tags : [];
  const originalTitle = asString(subject.name) ?? "";
  const title = asString(subject.name_cn) ?? originalTitle;
  const summary = asString(subject.summary) ?? asString(subject.short_summary);
  const summaryOriginal =
    asString(subject.summary_original) ??
    asString(subject.original_summary) ??
    asString(subject.summary_jp) ??
    asString(subject.summary_ja);

  return {
    id: asNumber(subject.id) ?? 0,
    title,
    originalTitle,
    cover: firstImage(images),
    date: asString(subject.date) ?? asString(subject.air_date),
    platform: asString(subject.platform),
    score: asNumber(rating.score) ?? asNumber(subject.score),
    rank: asNumber(rating.rank) ?? asNumber(subject.rank),
    heat: collectionHeat(collection) ?? asNumber(subject.collection_total),
    summary,
    summaryOriginal,
    tags: rawTags
      .map((tag) => asString(asRecord(tag).name))
      .filter((tag): tag is string => Boolean(tag))
  };
}

export function normalizeEpisode(raw: unknown): Episode {
  const episode = asRecord(raw);
  return {
    id: asNumber(episode.id) ?? 0,
    sort: asNumber(episode.sort) ?? asNumber(episode.ep) ?? 0,
    ep: asNumber(episode.ep),
    name: asString(episode.name) ?? "",
    nameCn: asString(episode.name_cn),
    airdate: asString(episode.airdate)
  };
}

export function normalizeCharacter(raw: unknown): CharacterPreview {
  const character = asRecord(raw);
  const images = asRecord(character.images);
  return {
    id: asNumber(character.id) ?? 0,
    name: asString(character.name) ?? "",
    relation: asString(character.relation),
    image: firstImage(images) || undefined
  };
}

export function normalizeStaff(raw: unknown): StaffPreview {
  const record = asRecord(raw);
  const person = asRecord(record.person);
  const source = Object.keys(person).length ? person : record;
  const images = asRecord(source.images);
  const recordCareer = asStringArray(record.career);
  const sourceCareer = asStringArray(source.career);
  const career = recordCareer.length ? recordCareer : sourceCareer;

  return {
    id: asNumber(source.id) ?? asNumber(record.id) ?? 0,
    name: asString(source.name) ?? asString(record.name) ?? "",
    relation: asString(record.relation) ?? asString(source.relation),
    image: firstImage(images) || undefined,
    career: career.length ? career : undefined
  };
}

export function normalizeAiringInfo(raw: unknown, episodes: Episode[] = [], today = new Date()): AiringInfo {
  const subject = asRecord(raw);
  const infobox = subject.infobox;
  const firstAirDate =
    normalizeDateText(asString(subject.date) ?? asString(subject.air_date)) ??
    normalizeDateText(firstInfoboxValue(infobox, ["放送开始", "开始", "首播", "放送日期"]));
  const weekday = normalizeWeekday(firstInfoboxValue(infobox, ["放送星期", "播放星期", "放送日", "星期"]));
  const time = normalizeTime(firstInfoboxValue(infobox, ["放送时间", "播放时间", "首播时间"]));
  const totalEpisodes = asNumber(subject.total_episodes);
  const todayTime = dateOnlyTime(today);
  const firstAirTime = parseDateValue(firstAirDate);
  const latestAirTime = episodes.reduce<number | null>((latest, episode) => {
    const airTime = parseDateValue(episode.airdate);
    if (airTime === null) return latest;
    return latest === null || airTime > latest ? airTime : latest;
  }, null);

  let status: AiringInfo["status"] = "unknown";
  if (firstAirTime !== null && firstAirTime > todayTime) {
    status = "upcoming";
  } else if (totalEpisodes && latestAirTime !== null && latestAirTime <= todayTime && episodes.length >= totalEpisodes) {
    status = "completed";
  } else if (firstAirTime !== null && firstAirTime <= todayTime) {
    status = "airing";
  }

  return {
    firstAirDate,
    ...weekday,
    time,
    status
  };
}
