import { afterEach, describe, expect, it, vi } from "vitest";
import { INVITE_CODE } from "./credentials";
import {
  loginWithUsername,
  registerWithUsername,
  resetPasswordWithInvite
} from "./authService";
import type { AppSupabaseClient } from "../supabase/client";

function createAuthClientMock() {
  const signInWithPassword = vi.fn();
  const signUp = vi.fn();
  const insert = vi.fn();
  const from = vi.fn(() => ({ insert }));

  return {
    client: {
      auth: {
        signInWithPassword,
        signUp
      },
      from
    } as unknown as AppSupabaseClient,
    signInWithPassword,
    signUp,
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

  it("register validates inputs, signs up, and inserts the profile username", async () => {
    const { client, signUp, from, insert } = createAuthClientMock();
    signUp.mockResolvedValue({
      data: { user: { id: "user-123" } },
      error: null
    });
    insert.mockResolvedValue({ error: null });

    await registerWithUsername(client, {
      username: "  Test_User-01  ",
      password: "password123",
      confirmPassword: "password123",
      inviteCode: ` ${INVITE_CODE} `
    });

    expect(signUp).toHaveBeenCalledWith({
      email: "test_user-01@dorigumi.local",
      password: "password123"
    });
    expect(from).toHaveBeenCalledWith("profiles");
    expect(insert).toHaveBeenCalledWith({
      user_id: "user-123",
      username: "test_user-01"
    });
  });

  it.each([
    {
      username: "ab",
      password: "password123",
      confirmPassword: "password123",
      inviteCode: INVITE_CODE
    },
    {
      username: "valid_user",
      password: "short",
      confirmPassword: "short",
      inviteCode: INVITE_CODE
    },
    {
      username: "valid_user",
      password: "password123",
      confirmPassword: "different123",
      inviteCode: INVITE_CODE
    },
    {
      username: "valid_user",
      password: "password123",
      confirmPassword: "password123",
      inviteCode: "wrong"
    }
  ])("invalid registration rejects before Supabase calls %#", async (input) => {
    const { client, signUp, from, insert } = createAuthClientMock();

    await expect(registerWithUsername(client, input)).rejects.toThrow();

    expect(signUp).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it("reset posts normalized username, trimmed invite code, password, and JSON content type", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    await resetPasswordWithInvite({
      username: "  Test_User-01  ",
      inviteCode: ` ${INVITE_CODE} `,
      password: "password123",
      confirmPassword: "password123"
    });

    expect(fetchMock).toHaveBeenCalledWith("/api/auth/reset-password", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        username: "test_user-01",
        inviteCode: INVITE_CODE,
        password: "password123"
      })
    });
  });

  it("reset rejects before fetch when password confirmation does not match", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      resetPasswordWithInvite({
        username: "valid_user",
        inviteCode: INVITE_CODE,
        password: "password123",
        confirmPassword: "different123"
      })
    ).rejects.toThrow();

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
