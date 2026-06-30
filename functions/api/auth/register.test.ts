import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashInviteCode, randomInviteCode } from "../../../src/lib/auth/inviteCodes";
import { createSupabaseAdmin } from "../../_lib/supabaseAdmin";
import { onRequestPost } from "./register";

vi.mock("../../_lib/supabaseAdmin", () => ({
  createSupabaseAdmin: vi.fn()
}));

const createSupabaseAdminMock = vi.mocked(createSupabaseAdmin);

function makeContext(body: unknown) {
  return {
    request: new Request("https://dorigumi.test/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    }),
    env: {
      SUPABASE_URL: "https://supabase.test",
      SUPABASE_SERVICE_ROLE_KEY: "service-role-key"
    }
  } as unknown as Parameters<typeof onRequestPost>[0];
}

async function readError(response: Response): Promise<string> {
  const body = (await response.json()) as { error: { message: string } };
  return body.error.message;
}

function mockAdminClient(options: {
  invite?: { code_hash: string; expires_at: string; used_at: string | null } | null;
  createUserError?: unknown;
  profileInsertError?: unknown;
  consumeRows?: Array<{ id: string }>;
} = {}) {
  const inviteMaybeSingle = vi.fn().mockResolvedValue({
    data: "invite" in options ? options.invite : null,
    error: null
  });
  const inviteEq = vi.fn(() => ({ maybeSingle: inviteMaybeSingle }));
  const inviteSelect = vi.fn(() => ({ eq: inviteEq }));

  const profileInsert = vi.fn().mockResolvedValue({ error: options.profileInsertError ?? null });
  const profileDeleteEq = vi.fn().mockResolvedValue({ error: null });
  const profileDelete = vi.fn(() => ({ eq: profileDeleteEq }));

  const consumeSelect = vi.fn().mockResolvedValue({
    data: options.consumeRows ?? [{ id: "invite-1" }],
    error: null
  });
  const consumeGt = vi.fn(() => ({ select: consumeSelect }));
  const consumeIs = vi.fn(() => ({ gt: consumeGt }));
  const consumeEq = vi.fn(() => ({ is: consumeIs }));
  const consumeUpdate = vi.fn(() => ({ eq: consumeEq }));

  const from = vi.fn((table: string) => {
    if (table === "invite_codes") {
      return { select: inviteSelect, update: consumeUpdate };
    }
    return { insert: profileInsert, delete: profileDelete };
  });

  const createUser = vi.fn().mockResolvedValue({
    data: { user: { id: "user-123" } },
    error: options.createUserError ?? null
  });
  const deleteUser = vi.fn().mockResolvedValue({ error: null });

  createSupabaseAdminMock.mockReturnValue({
    from,
    auth: {
      admin: {
        createUser,
        deleteUser
      }
    }
  } as never);

  return {
    from,
    inviteEq,
    profileInsert,
    profileDelete,
    profileDeleteEq,
    createUser,
    deleteUser,
    consumeUpdate,
    consumeEq,
    consumeIs,
    consumeGt
  };
}

describe("register API route", () => {
  beforeEach(() => {
    createSupabaseAdminMock.mockReset();
  });

  it("rejects the historical invite code for new registrations before creating the admin client", async () => {
    const response = await onRequestPost(
      makeContext({
        username: "valid_user",
        password: "password123",
        inviteCode: "1145141919810"
      })
    );

    expect(response.status).toBe(400);
    expect(await readError(response)).toBe("邀请码不正确");
    expect(createSupabaseAdminMock).not.toHaveBeenCalled();
  });

  it("distinguishes used and expired generated invite codes", async () => {
    const code = randomInviteCode();
    const codeHash = await hashInviteCode(code);
    mockAdminClient({
      invite: {
        code_hash: codeHash,
        expires_at: "2999-01-01T00:00:00.000Z",
        used_at: "2026-07-01T00:00:00.000Z"
      }
    });

    const usedResponse = await onRequestPost(
      makeContext({
        username: "valid_user",
        password: "password123",
        inviteCode: code
      })
    );

    expect(usedResponse.status).toBe(400);
    expect(await readError(usedResponse)).toBe("邀请码已被使用");

    createSupabaseAdminMock.mockReset();
    mockAdminClient({
      invite: {
        code_hash: codeHash,
        expires_at: "2000-01-01T00:00:00.000Z",
        used_at: null
      }
    });

    const expiredResponse = await onRequestPost(
      makeContext({
        username: "valid_user",
        password: "password123",
        inviteCode: code
      })
    );

    expect(expiredResponse.status).toBe(400);
    expect(await readError(expiredResponse)).toBe("邀请码已过期，请联系管理员重新获取");
  });

  it("creates an auth user, inserts a profile, and consumes a valid invite", async () => {
    const code = randomInviteCode();
    const codeHash = await hashInviteCode(code);
    const admin = mockAdminClient({
      invite: {
        code_hash: codeHash,
        expires_at: "2999-01-01T00:00:00.000Z",
        used_at: null
      }
    });

    const response = await onRequestPost(
      makeContext({
        username: "  Test_User-01  ",
        password: "password123",
        inviteCode: code
      })
    );
    const body = (await response.json()) as { data: { ok: boolean } };

    expect(response.status).toBe(200);
    expect(body).toEqual({ data: { ok: true } });
    expect(admin.createUser).toHaveBeenCalledWith({
      email: "test_user-01@dorigumi.local",
      password: "password123",
      email_confirm: true
    });
    expect(admin.profileInsert).toHaveBeenCalledWith({
      user_id: "user-123",
      username: "test_user-01",
      is_admin: false,
      invite_code_hash: codeHash
    });
    expect(admin.consumeUpdate).toHaveBeenCalledWith({
      used_by_user_id: "user-123",
      used_at: expect.any(String)
    });
    expect(admin.consumeEq).toHaveBeenCalledWith("code_hash", codeHash);
    expect(admin.consumeIs).toHaveBeenCalledWith("used_at", null);
    expect(admin.consumeGt).toHaveBeenCalledWith("expires_at", expect.any(String));
  });

  it("deletes the created auth user when profile insertion fails", async () => {
    const code = randomInviteCode();
    const admin = mockAdminClient({
      invite: {
        code_hash: await hashInviteCode(code),
        expires_at: "2999-01-01T00:00:00.000Z",
        used_at: null
      },
      profileInsertError: new Error("duplicate username")
    });

    const response = await onRequestPost(
      makeContext({
        username: "valid_user",
        password: "password123",
        inviteCode: code
      })
    );

    expect(response.status).toBe(400);
    expect(await readError(response)).toBe("用户名已被使用");
    expect(admin.deleteUser).toHaveBeenCalledWith("user-123");
  });

  it("deletes the inserted profile and auth user when invite consumption fails", async () => {
    const code = randomInviteCode();
    const admin = mockAdminClient({
      invite: {
        code_hash: await hashInviteCode(code),
        expires_at: "2999-01-01T00:00:00.000Z",
        used_at: null
      },
      consumeRows: []
    });

    const response = await onRequestPost(
      makeContext({
        username: "valid_user",
        password: "password123",
        inviteCode: code
      })
    );

    expect(response.status).toBe(400);
    expect(await readError(response)).toBe("邀请码已被使用");
    expect(admin.profileDelete).toHaveBeenCalledOnce();
    expect(admin.profileDeleteEq).toHaveBeenCalledWith("user_id", "user-123");
    expect(admin.deleteUser).toHaveBeenCalledWith("user-123");
  });
});
