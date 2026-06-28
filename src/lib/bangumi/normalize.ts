import type { AnimeCard, CharacterPreview, Episode } from "../../types/anime";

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

export function normalizeSubject(raw: unknown): AnimeCard {
  const subject = asRecord(raw);
  const images = asRecord(subject.images);
  const rating = asRecord(subject.rating);
  const collection = asRecord(subject.collection);
  const rawTags = Array.isArray(subject.tags) ? subject.tags : [];
  const originalTitle = asString(subject.name) ?? "";
  const title = asString(subject.name_cn) ?? originalTitle;

  return {
    id: asNumber(subject.id) ?? 0,
    title,
    originalTitle,
    cover: firstImage(images),
    date: asString(subject.date) ?? asString(subject.air_date),
    score: asNumber(rating.score) ?? asNumber(subject.score),
    rank: asNumber(rating.rank) ?? asNumber(subject.rank),
    heat: collectionHeat(collection) ?? asNumber(subject.collection_total),
    summary: asString(subject.summary) ?? asString(subject.short_summary),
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
