import { describe, expect, it, vi } from "vitest";
import { getVideoResourceEpisodes } from "../../api/client";
import { loadSourceEpisodes, matchSourceEpisodes, sourceEpisodeNumber, sourceUpdateSummary, sourceLineId, sourceLineLabel, pickSourceEpisode } from "./sourceEpisodes";

vi.mock("../../api/client", () => ({ getVideoResourceEpisodes: vi.fn() }));
const episode = (title: string, sort = 1) => ({ title, sort, url: title });

describe("source update progress", () => {
  it("keeps a stable provider across reordered lines and falls back only within the requested episode", () => {
    const lines = [
      { ...episode("第2集"), url: "second", lineId: "hnzy:1", lineName: "HN", sourceOrder: 1 },
      { ...episode("第2集"), url: "first", lineId: "ikzy:1", lineName: "IK", sourceOrder: 2 },
      { ...episode("第1集"), url: "old", lineId: "removed:1", lineName: "OLD", sourceOrder: 3 },
    ];
    expect(pickSourceEpisode(lines, { sort: 2 }, "ikzy:1")?.url).toBe("first");
    expect(pickSourceEpisode(lines, { sort: 2 }, "removed:1")?.url).toBe("second");
    expect(pickSourceEpisode(lines, { sort: 3 }, "ikzy:1")).toBeNull();
    expect(sourceLineId({ ...episode("第2集"), sourceOrder: 2 })).toBe("order:2");
    expect(sourceLineId({ ...episode("第2集"), lineName: "西瓜" })).toBe("name:西瓜");
  });

  it("distinguishes repeated public line names and supplies a label for unnamed lines", () => {
    const lines = [
      { ...episode("第1集"), lineName: "HN", sourceOrder: 1 },
      { ...episode("第1集"), lineName: "HN", sourceOrder: 2 },
      { ...episode("第1集"), sourceOrder: 3 },
    ];
    expect(lines.map(line => sourceLineLabel(line, lines))).toEqual(["HN · 线路1", "HN · 线路2", "线路3"]);
  });
  it("uses the highest explicit regular episode, not the number of lines or trailers", () => {
    const episodes = [episode("第01集"), episode("第08集"), episode("第08集"), episode("第09集预告"), episode("SP99"), episode("特典10")];
    expect(sourceUpdateSummary(episodes, { sort: 8 })).toBe("更新至第 8 集");
    expect(sourceUpdateSummary(episodes, { sort: 9 })).toBe("更新至第 8 集 · 该源暂无第 9 集");
  });
  it("does not infer a number from a fallback position or a season title", () => {
    expect(sourceEpisodeNumber(episode("特别篇", 12))).toBeNull();
    expect(sourceEpisodeNumber(episode("第二季", 2))).toBeNull();
    expect(sourceEpisodeNumber(episode("EP02"))).toBe(2);
    expect(sourceUpdateSummary([episode("正片")], { sort: 1 })).toBe("更新进度未知");
    expect(sourceUpdateSummary([], { sort: 1 })).toBe("暂无分集");
  });

  it("matches every MF Ghost season-three episode with either numbering scheme", () => {
    const subject = Array.from({ length: 13 }, (_, index) => ({ sort: 25 + index, ep: index + 1 }));
    const local = subject.map(target => episode(`第${target.ep}集`));
    const continuous = subject.map(target => episode(`第${target.sort}集`));
    for (const [index, target] of subject.entries()) {
      expect(pickSourceEpisode(local, target, null, subject)).toBe(local[index]);
      expect(pickSourceEpisode(continuous, target, null, subject)).toBe(continuous[index]);
    }
    expect(sourceUpdateSummary(local, subject[0], subject)).toBe("更新至第 13 集");
    expect(sourceUpdateSummary(local.slice(0, 8), subject[8], subject)).toBe("更新至第 8 集 · 该源暂无第 33 集");
    const previousSeasons = Array.from({ length: 24 }, (_, index) => episode(`第${index + 1}集`));
    expect(pickSourceEpisode(previousSeasons, subject[0], null, subject)).toBeNull();
  });

  it("uses the same mapping when season and continuous numbers overlap, including missing episodes", () => {
    const subject = Array.from({ length: 36 }, (_, index) => ({ sort: 13 + index, ep: index + 1 }));
    const local = subject.map(target => episode(`第${target.ep}集`));
    expect(pickSourceEpisode(local, subject[0], null, subject)).toBe(local[0]);
    expect(pickSourceEpisode(local.slice(1), subject[0], null, subject)).toBeNull();
    expect(pickSourceEpisode(local, subject[12], null, subject)).toBe(local[12]);
    expect(pickSourceEpisode(local.filter((_, index) => index !== 12), subject[12], null, subject)).toBeNull();
    const completeSeries = Array.from({ length: 48 }, (_, index) => episode(`第${index + 1}集`));
    expect(pickSourceEpisode(completeSeries, subject[0], null, subject)).toBe(completeSeries[12]);
  });

  it("maps each provider line independently and retains the preferred line", () => {
    const subject = [{ sort: 25, ep: 1 }, { sort: 26, ep: 2 }];
    const lines = [
      { ...episode("第25集"), lineId: "continuous" },
      { ...episode("第26集"), lineId: "continuous" },
      { ...episode("第1集"), lineId: "seasonal" },
      { ...episode("第2集"), lineId: "seasonal" },
      { ...episode("第1集预告"), lineId: "seasonal" }
    ];
    expect(matchSourceEpisodes(lines, subject[0], subject)).toEqual([lines[0], lines[2]]);
    expect(pickSourceEpisode(lines, subject[1], "seasonal", subject)).toBe(lines[3]);
    expect(pickSourceEpisode(lines, subject[1], "continuous", subject)).toBe(lines[1]);
  });

  it("derives missing season numbers from sort offsets without shifting gaps, specials, or reversed lists", () => {
    const subject = [{ sort: 27 }, { sort: 25.5 }, { sort: 25 }];
    const local = [episode("第3集"), episode("第1集"), episode("第2集预告"), episode("SP2")];
    expect(pickSourceEpisode(local, subject[0], null, subject)).toBe(local[0]);
    expect(pickSourceEpisode(local, subject[2], null, subject)).toBe(local[1]);
    expect(pickSourceEpisode(local, { sort: 26, ep: 2 }, null, subject)).toBeNull();
    expect(pickSourceEpisode(local, subject[1], null, subject)).toBeNull();
    expect(pickSourceEpisode(local, { sort: 0, ep: 1 }, null, subject)).toBeNull();
  });
  it("shares cached requests and limits source inspection concurrency", async () => {
    const finish: Array<() => void> = [];
    vi.mocked(getVideoResourceEpisodes).mockImplementation(() => new Promise((resolve) => finish.push(() => resolve([episode("第01集")]))));
    const requests = [0, 1, 2, 3].map((index) => loadSourceEpisodes("age", `detail-${index}`));
    expect(getVideoResourceEpisodes).toHaveBeenCalledTimes(3);
    expect(loadSourceEpisodes("age", "detail-0")).toBe(requests[0]);
    finish[0]();
    await requests[0];
    expect(getVideoResourceEpisodes).toHaveBeenCalledTimes(4);
    finish.slice(1).forEach((resolve) => resolve());
    await Promise.all(requests);
  });
  it("moves a selected queued resource ahead of background inspections", async () => {
    const finish: Array<() => void> = [];
    const requested: string[] = [];
    vi.mocked(getVideoResourceEpisodes).mockImplementation((_sourceId, detailUrl) => {
      requested.push(detailUrl);
      return new Promise((resolve) => finish.push(() => resolve([episode("第01集")])));
    });
    const requests = [0, 1, 2, 3, 4].map((index) => loadSourceEpisodes("age", `priority-detail-${index}`));
    expect(requested).toEqual(["priority-detail-0", "priority-detail-1", "priority-detail-2"]);
    expect(loadSourceEpisodes("age", "priority-detail-4", true)).toBe(requests[4]);
    finish[0]();
    await requests[0];
    expect(requested[3]).toBe("priority-detail-4");
    finish[1]();
    await requests[1];
    finish.slice(2).forEach((resolve) => resolve());
    await Promise.all(requests);
  });
});
