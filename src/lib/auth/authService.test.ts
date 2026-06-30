import { afterEach, describe, expect, it, vi } from "vitest";
import {
  generateInviteCode,
  loginWithUsername,
  registerWithUsername,
  resetPasswordWithInvite
} from "./authService";
import type { AppSupabaseClient } from "../supabase/client";

function createAuthClientMock() {
  const signInWithPassword = vi.fn();
  const getSession = vi.fn();
  const insert = vi.fn();
  const from = vi.fn(() => ({ insert }));

  return {
    client: {
      auth: {
        signInWithPassword,
        getSession
      },
      from
    } as unknown as AppSupabaseClient,
    signInWithPassword,
    getSession,
    from,
    insert
  };
}

describe("authService", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("login maps username to internal email and calls signInWithPassword", async () => {
    const { client, signInWithPassword } = createAuthClientMock();
    signInWithPassword.mockResolvedValue({ data: { session: {} }, error: null });

    await loginWithUsername(client, {
      username: "  Test_User-01  ",
      password: "password123"
    });

    expect(signInWithPassword).toHaveBeenCalledWith({
      email: "test_user-01@dorigumi.local",
      password: "password123"
    });
  });

  it("register posts to the invite-backed API and signs in with the created account", async () => {
    const { client, signInWithPassword, from, insert } = createAuthClientMock();
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    signInWithPassword.mockResolvedValue({
      data: { user: { id: "user-123" }, session: null },
      error: null
    });

    const user = await registerWithUsername(client, {
      username: "  Test_User-01  ",
      password: "password123",
      confirmPassword: "password123",
      inviteCode: " invite-code-123 "
    });

    expect(user).toEqual({ id: "user-123" });
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        username: "test_user-01",
        password: "password123",
        inviteCode: "invite-code-123"
      })
    });
    expect(signInWithPassword).toHaveBeenCalledWith({
      email: "test_user-01@dorigumi.local",
      password: "password123"
    });
    expect(from).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it("register surfaces invite API errors before signing in", async () => {
    const { client, signInWithPassword } = createAuthClientMock();
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "邀请码已被使用" } }), { status: 400 })
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      registerWithUsername(client, {
        username: "valid_user",
        password: "password123",
        confirmPassword: "password123",
        inviteCode: "used-invite-code"
      })
    ).rejects.toThrow("邀请码已被使用");

    expect(signInWithPassword).not.toHaveBeenCalled();
  });

  it.each([
    {
      username: "ab",
      password: "password123",
      confirmPassword: "password123",
      inviteCode: "invite-code"
    },
    {
      username: "valid_user",
      password: "short",
      confirmPassword: "short",
      inviteCode: "invite-code"
    },
    {
      username: "valid_user",
      password: "password123",
      confirmPassword: "different123",
      inviteCode: "invite-code"
    },
    {
      username: "valid_user",
      password: "password123",
      confirmPassword: "password123",
      inviteCode: "   "
    }
  ])("invalid registration rejects before API calls %#", async (input) => {
    const { client, signInWithPassword, from, insert } = createAuthClientMock();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(registerWithUsername(client, input)).rejects.toThrow();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it("reset posts normalized username, trimmed invite code, password, and JSON content type", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    await resetPasswordWithInvite({
      username: "  Test_User-01  ",
      inviteCode: " invite-code-123 ",
      password: "password123",
      confirmPassword: "password123"
    });

    expect(fetchMock).toHaveBeenCalledWith("/api/auth/reset-password", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        username: "test_user-01",
        inviteCode: "invite-code-123",
        password: "password123"
      })
    });
  });

  it("reset surfaces invite API errors", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "邀请码已过期，请联系管理员重新获取" } }), { status: 400 })
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      resetPasswordWithInvite({
        username: "valid_user",
        inviteCode: "expired-invite-code",
        password: "password123",
        confirmPassword: "password123"
      })
    ).rejects.toThrow("邀请码已过期，请联系管理员重新获取");
  });

  it("reset rejects before fetch when password confirmation does not match", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      resetPasswordWithInvite({
        username: "valid_user",
        inviteCode: "invite-code",
        password: "password123",
        confirmPassword: "different123"
      })
    ).rejects.toThrow();

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("generates an invite code with the current session bearer token", async () => {
    const { client, getSession } = createAuthClientMock();
    getSession.mockResolvedValue({
      data: { session: { access_token: "session-token" } },
      error: null
    });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: { code: "invite-code-123", expiresAt: "2026-07-01T12:00:00.000Z" } }), {
        status: 200
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(generateInviteCode(client)).resolves.toEqual({
      code: "invite-code-123",
      expiresAt: "2026-07-01T12:00:00.000Z"
    });
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/invite-codes", {
      method: "POST",
      headers: {
        authorization: "Bearer session-token",
        "content-type": "application/json"
      }
    });
  });

  it("rejects invite generation before fetch when the session is missing", async () => {
    const { client, getSession } = createAuthClientMock();
    getSession.mockResolvedValue({ data: { session: null }, error: null });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(generateInviteCode(client)).rejects.toThrow("请先登录管理员账户");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("surfaces invite generation API errors", async () => {
    const { client, getSession } = createAuthClientMock();
    getSession.mockResolvedValue({
      data: { session: { access_token: "session-token" } },
      error: null
    });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "只有管理员可以生成邀请码" } }), { status: 403 })
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(generateInviteCode(client)).rejects.toThrow("只有管理员可以生成邀请码");
  });
});
