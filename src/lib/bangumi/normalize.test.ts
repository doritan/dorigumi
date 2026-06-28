import { describe, expect, it } from "vitest";
import { normalizeSubject, normalizeEpisode, normalizeCharacter } from "./normalize";

describe("Bangumi normalization", () => {
  it("normalizes subject cards with Chinese title fallback and heat", () => {
    const card = normalizeSubject({
      id: 975,
      name: "ONE PIECE",
      name_cn: "航海王",
      date: "1999-10-20",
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

  it("normalizes character previews", () => {
    expect(normalizeCharacter({ id: 8, name: "路飞", relation: "主角", images: { grid: "luffy.jpg" } })).toEqual({
      id: 8,
      name: "路飞",
      relation: "主角",
      image: "luffy.jpg"
    });
  });
});
