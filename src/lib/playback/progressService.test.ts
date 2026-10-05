import { describe, expect, it, vi } from "vitest";
import type { AppSupabaseClient } from "../supabase/client";
import { deleteSubjectPlayback, getPlaybackHistoryPage, getRecentPlayback, resumePosition, savePlaybackProgress, type PlaybackProgress } from "./progressService";

const record: PlaybackProgress = { user_id: "fixture-user", subject_id: 1, episode_id: 1, episode_sort: 1,
  title: "Fixture", cover: "", source_id: "age", detail_url: "https://example.test/1", source_label: "AGE",
  resource_title: "Fixture", source_episode_url: null, position_seconds: 120, duration_seconds: 1400, updated_at: "2026-09-10T00:00:00Z" };

describe("playback progress persistence", () => {
  it("deletes only the owner's selected subject, returns the removed episode count and reports errors", async () => {
    const query = { delete: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
      select: vi.fn().mockResolvedValue({ data: [{ episode_id: 1 }, { episode_id: 2 }], error: null }) };
    const client = { from: vi.fn(() => query) } as unknown as AppSupabaseClient;
    expect(await deleteSubjectPlayback(client, record.user_id, record.subject_id)).toBe(2);
    expect(client.from).toHaveBeenCalledWith("playback_progress");
    expect(query.eq.mock.calls).toEqual([["user_id", record.user_id], ["subject_id", record.subject_id]]);
    query.select.mockResolvedValueOnce({ data: null, error: new Error("denied") } as never);
    await expect(deleteSubjectPlayback(client, record.user_id, record.subject_id)).rejects.toThrow("删除观看记录失败");
  });
  it("waits for pending saves before deleting so a late save cannot recreate the removed record", async () => {
    let finish!: () => void;
    const upsert = vi.fn(() => new Promise<{ error: null }>((resolve) => { finish = () => resolve({ error: null }); }));
    const query = { eq: vi.fn().mockReturnThis(), select: vi.fn().mockResolvedValue({ data: [{ episode_id: 1 }], error: null }) };
    const remove = vi.fn(() => query);
    const client = { from: () => ({ upsert, delete: remove }) } as unknown as AppSupabaseClient;
    const save = savePlaybackProgress(client, record);
    const deletion = deleteSubjectPlayback(client, record.user_id, record.subject_id);
    await vi.waitFor(() => expect(upsert).toHaveBeenCalledOnce());
    expect(remove).not.toHaveBeenCalled();
    finish();
    await save;
    expect(await deletion).toBe(1);
  });
  it("reads older pages with owner filtering and propagates database errors", async () => {
    const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
      range: vi.fn().mockResolvedValue({ data: [record], error: null }) };
    const client = { from: vi.fn(() => query) } as unknown as AppSupabaseClient;
    expect(await getPlaybackHistoryPage(client, "fixture-user", 50)).toEqual([record]);
    expect(query.eq).toHaveBeenCalledWith("user_id", "fixture-user");
    expect(query.range).toHaveBeenCalledWith(50, 99);
    query.range.mockResolvedValueOnce({ data: [], error: new Error("unavailable") } as never);
    await expect(getPlaybackHistoryPage(client, "fixture-user", 50)).rejects.toThrow("读取观看记录失败");
  });
  it("serializes saves for an episode and waits for them before loading recent playback", async () => {
    const finish: Array<() => void> = [];
    const upsert = vi.fn(() => new Promise<{ error: null }>((resolve) => finish.push(() => resolve({ error: null }))));
    const query = { eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), limit: vi.fn().mockResolvedValue({ data: [record], error: null }) };
    const select = vi.fn(() => query);
    const client = { from: () => ({ upsert, select }) } as unknown as AppSupabaseClient;
    const first = savePlaybackProgress(client, record);
    const second = savePlaybackProgress(client, { ...record, position_seconds: 135 });
    const recent = getRecentPlayback(client, record.user_id);
    await vi.waitFor(() => expect(upsert).toHaveBeenCalledTimes(1));
    expect(select).not.toHaveBeenCalled();
    finish[0]();
    await first;
    await vi.waitFor(() => expect(upsert).toHaveBeenCalledTimes(2));
    expect(select).not.toHaveBeenCalled();
    finish[1]();
    await second;
    expect(await recent).toEqual([record]);
    expect(query.eq).toHaveBeenCalledWith("user_id", record.user_id);
    expect(upsert).toHaveBeenLastCalledWith(expect.objectContaining({ position_seconds: 135 }), { onConflict: "user_id,subject_id,episode_id" });
  });
  it("resumes valid positions and starts over for ended or invalid positions", () => {
    expect(resumePosition(124, 1400)).toBe(124);
    expect(resumePosition(1398, 1400)).toBe(0);
    expect(resumePosition(-1, 1400)).toBe(0);
    expect(resumePosition(Infinity, 1400)).toBe(0);
  });
});
