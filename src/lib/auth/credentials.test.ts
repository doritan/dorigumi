import { describe, expect, it } from "vitest";
import {
  INVITE_CODE,
  isInviteCodeValid,
  normalizeUsername,
  validatePassword,
  validateUsername,
  usernameToAuthEmail
} from "./credentials";

describe("auth credentials", () => {
  it("normalizes usernames before Supabase Auth email mapping", () => {
    expect(normalizeUsername("  Test_User-01  ")).toBe("test_user-01");
    expect(usernameToAuthEmail("  Test_User-01  ")).toBe("test_user-01@dorigumi.local");
  });

  it("accepts English letters, numbers, underscores, and hyphens", () => {
    expect(validateUsername("frieren-01").ok).toBe(true);
    expect(validateUsername("test_user01").ok).toBe(true);
  });

  it("rejects usernames that are too short, too long, or contain unsupported characters", () => {
    expect(validateUsername("ab")).toEqual({ ok: false, message: "用户名需要 3 到 24 个字符" });
    expect(validateUsername("a".repeat(25))).toEqual({ ok: false, message: "用户名需要 3 到 24 个字符" });
    expect(validateUsername("芙莉莲_01")).toEqual({
      ok: false,
      message: "用户名只能包含英文、数字、下划线和短横线"
    });
    expect(validateUsername("bad name")).toEqual({
      ok: false,
      message: "用户名只能包含英文、数字、下划线和短横线"
    });
    expect(validateUsername("bad@example")).toEqual({
      ok: false,
      message: "用户名只能包含英文、数字、下划线和短横线"
    });
  });

  it("validates the fixed invite code and minimum password length", () => {
    expect(INVITE_CODE).toBe("1145141919810");
    expect(isInviteCodeValid("1145141919810")).toBe(true);
    expect(isInviteCodeValid(" 1145141919810 ")).toBe(true);
    expect(isInviteCodeValid("wrong")).toBe(false);
    expect(validatePassword("1234567")).toEqual({ ok: false, message: "密码至少需要 8 位" });
    expect(validatePassword("12345678")).toEqual({ ok: true });
  });
});
