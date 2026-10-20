import { describe, expect, it } from "vitest";
import {
  latestAiredEpisode,
  normalizeAiringInfo,
  normalizeCharacter,
  normalizeEpisode,
  normalizeStaff,
  normalizeSubject
} from "./normalize";

describe("Bangumi normalization", () => {
  it("finds the highest aired episode number, excluding future and undated episodes", () => {
    expect(latestAiredEpisode([
      { id: 8, sort: 8, name: "Today", airdate: "2026-09-09" },
      { id: 3, sort: 3, name: "Earlier", airdate: "2026-09-01" },
      { id: 9, sort: 9, name: "Future", airdate: "2026-09-10" },
      { id: 10, sort: 10, name: "Undated" },
      { id: 11, sort: 11, name: "Invalid date", airdate: "unknown" }
    ], new Date(2026, 8, 9))).toBe(8);
  });

  it("leaves the latest aired episode unknown without a usable aired episode", () => {
    const today = new Date(2026, 8, 9);
    expect(latestAiredEpisode([], today)).toBeNull();
    expect(latestAiredEpisode([
      { id: 1, sort: 1, name: "Future", airdate: "2026-09-10" },
      { id: 2, sort: 2, name: "Undated" },
      { id: 3, sort: 0, name: "Unnumbered", airdate: "2026-09-01" }
    ], today)).toBeNull();
  });

  it("normalizes subject cards with Chinese title fallback and heat", () => {
    const card = normalizeSubject({
      id: 975,
      name: "ONE PIECE",
      name_cn: "航海王",
      date: "1999-10-20",
      platform: "TV",
      images: { large: "large.jpg", common: "common.jpg", grid: "grid.jpg" },
      rating: { score: 8.3, rank: 105, total: 14522 },
      collection: { wish: 1, doing: 15830, collect: 2, on_hold: 3, dropped: 4 },
      tags: [{ name: "热血" }, { name: "冒险" }],
      summary: "海贼王简介"
    });

    expect(card).toEqual({
      id: 975,
      title: "航海王",
      originalTitle: "ONE PIECE",
      cover: "large.jpg",
      date: "1999-10-20",
      platform: "TV",
      score: 8.3,
      rank: 105,
      heat: 15840,
      summary: "海贼王简介",
      tags: ["热血", "冒险"]
    });
  });

  it("uses original name when Chinese title is empty", () => {
    const card = normalizeSubject({ id: 1, name: "Test", name_cn: "", images: {} });

    expect(card.title).toBe("Test");
    expect(card.cover).toBe("");
  });

  it("returns safe subject defaults for null input", () => {
    expect(normalizeSubject(null)).toEqual({
      id: 0,
      title: "",
      originalTitle: "",
      cover: "",
      date: undefined,
      score: undefined,
      rank: undefined,
      heat: undefined,
      summary: undefined,
      tags: []
    });
  });

  it("uses fallback subject fields and image priority", () => {
    expect(
      normalizeSubject({
        id: 3,
        name: "Fallback",
        air_date: "2025-07-01",
        images: { large: "", common: 123, medium: "medium.jpg", grid: "grid.jpg" },
        score: 7.1,
        rank: 44,
        collection_total: 99
      })
    ).toMatchObject({
      id: 3,
      title: "Fallback",
      cover: "medium.jpg",
      date: "2025-07-01",
      score: 7.1,
      rank: 44,
      heat: 99
    });
  });

  it("ignores malformed tags while keeping valid tag objects", () => {
    const card = normalizeSubject({
      id: 4,
      name: "Tags",
      tags: [null, "plain", { name: "" }, { name: "valid" }]
    });

    expect(card.tags).toEqual(["valid"]);
  });

  it("normalizes episodes", () => {
    expect(normalizeEpisode({ id: 12, sort: 3, name: "EP3", name_cn: "第三集", airdate: "2026-04-01" })).toEqual({
      id: 12,
      sort: 3,
      name: "EP3",
      nameCn: "第三集",
      airdate: "2026-04-01"
    });
  });

  it("preserves Bangumi's season number independently of its continuous sort", () => {
    expect(normalizeEpisode({ id: 1595093, sort: 25, ep: 1, name: "奇跡の復活" })).toMatchObject({
      id: 1595093,
      sort: 25,
      ep: 1
    });
  });

  it("normalizes character previews", () => {
    expect(normalizeCharacter({ id: 8, name: "路飞", relation: "主角", images: { grid: "luffy.jpg" } })).toEqual({
      id: 8,
      name: "路飞",
      relation: "主角",
      image: "luffy.jpg"
    });
  });

  it("keeps a preferred summary and stores independent original summaries when available", () => {
    const card = normalizeSubject({
      id: 8,
      name: "Original Title",
      name_cn: "中文标题",
      summary: "中文简介",
      summary_original: "Original summary",
      images: {}
    });

    expect(card.summary).toBe("中文简介");
    expect(card.summaryOriginal).toBe("Original summary");
  });

  it("keeps the existing single summary behavior when no independent original summary exists", () => {
    const card = normalizeSubject({
      id: 9,
      name: "Single Summary",
      summary: "Only summary",
      images: {}
    });

    expect(card.summary).toBe("Only summary");
    expect(card.summaryOriginal).toBeUndefined();
  });

  it("normalizes staff previews from person payloads", () => {
    expect(
      normalizeStaff({
        relation: "导演",
        career: ["producer", "director"],
        person: {
          id: 99,
          name: "山田太郎",
          images: { large: "staff-large.jpg", grid: "staff-grid.jpg" }
        }
      })
    ).toEqual({
      id: 99,
      name: "山田太郎",
      relation: "导演",
      image: "staff-large.jpg",
      career: ["producer", "director"]
    });
  });

  it("normalizes first air date, update weekday, time, and airing status", () => {
    const airing = normalizeAiringInfo(
      {
        date: "2026-07-04",
        total_episodes: 12,
        infobox: [
          { key: "放送星期", value: "星期六" },
          { key: "放送开始", value: "2026年7月4日" },
          { key: "放送时间", value: "23:30" }
        ]
      },
      [],
      new Date("2026-06-30T00:00:00+10:00")
    );

    expect(airing).toEqual({
      firstAirDate: "2026-07-04",
      weekday: 6,
      weekdayLabel: "周六",
      time: "23:30",
      status: "upcoming"
    });
  });

  it("marks a subject completed when all known episodes have aired", () => {
    const airing = normalizeAiringInfo(
      {
        date: "2026-04-01",
        total_episodes: 2
      },
      [
        { id: 1, sort: 1, name: "One", airdate: "2026-04-01" },
        { id: 2, sort: 2, name: "Two", airdate: "2026-04-08" }
      ],
      new Date("2026-06-30T00:00:00+10:00")
    );

    expect(airing.status).toBe("completed");
  });

  it("keeps started subjects airing when future episode air dates remain", () => {
    const airing = normalizeAiringInfo(
      {
        date: "2026-04-01",
        eps: 12,
        total_episodes: 12
      },
      [
        { id: 1, sort: 1, name: "One", airdate: "2026-04-01" },
        { id: 2, sort: 2, name: "Future", airdate: "2026-07-08" }
      ],
      new Date("2026-06-30T00:00:00+10:00")
    );

    expect(airing.status).toBe("airing");
  });

  it("does not treat air date values as update weekdays", () => {
    const airing = normalizeAiringInfo(
      {
        date: "2026-07-04",
        infobox: [{ key: "放送日", value: "2026-07-04" }]
      },
      [],
      new Date("2026-07-05T00:00:00+10:00")
    );

    expect(airing.weekday).toBeUndefined();
    expect(airing.weekdayLabel).toBeUndefined();
  });

  it("does not treat short month-day values as update weekdays", () => {
    const airing = normalizeAiringInfo(
      {
        date: "2026-07-04",
        infobox: [{ key: "放送日", value: "7月4日" }]
      },
      [],
      new Date("2026-07-05T00:00:00+10:00")
    );

    expect(airing.weekday).toBeUndefined();
    expect(airing.weekdayLabel).toBeUndefined();
  });
});
