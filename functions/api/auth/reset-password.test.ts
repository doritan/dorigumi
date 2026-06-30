import { beforeEach, describe, expect, it, vi } from "vitest";
import { INVITE_CODE } from "../../../src/lib/auth/credentials";
import { hashInviteCode } from "../../../src/lib/auth/inviteCodes";
import { createSupabaseAdmin } from "../../_lib/supabaseAdmin";
import { onRequestPost } from "./reset-password";

vi.mock("../../_lib/supabaseAdmin", () => ({
  createSupabaseAdmin: vi.fn()
}));

const createSupabaseAdminMock = vi.mocked(createSupabaseAdmin);

function makeRequest(body: unknown): Request {
  return new Request("https://dorigumi.test/api/auth/reset-password", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

function makeContext(body: unknown) {
  return {
    request: makeRequest(body),
    env: {
      SUPABASE_URL: "https://supabase.test",
      SUPABASE_SERVICE_ROLE_KEY: "service-role-key"
    }
  } as unknown as Parameters<typeof onRequestPost>[0];
}

function makeRawContext(body: string) {
  return {
    request: new Request("https://dorigumi.test/api/auth/reset-password", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body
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

async function mockAdminClient(options: {
  profile?: { user_id: string; invite_code_hash: string } | null;
  profileError?: unknown;
  updateError?: unknown;
} = {}) {
  const maybeSingle = vi.fn().mockResolvedValue({
    data:
      "profile" in options
        ? options.profile
        : { user_id: "user-123", invite_code_hash: await hashInviteCode(INVITE_CODE) },
    error: options.profileError ?? null
  });
  const eq = vi.fn(() => ({ maybeSingle }));
  const select = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ select }));
  const updateUserById = vi.fn().mockResolvedValue({
    data: { user: { id: "user-123" } },
    error: options.updateError ?? null
  });

  createSupabaseAdminMock.mockReturnValue({
    from,
    auth: {
      admin: {
        updateUserById
      }
    }
  } as never);

  return { from, select, eq, maybeSingle, updateUserById };
}

describe("reset password API route", () => {
  beforeEach(() => {
    createSupabaseAdminMock.mockReset();
  });

  it("rejects invalid JSON before creating the admin client", async () => {
    const response = await onRequestPost(makeRawContext("{"));

    expect(response.status).toBe(400);
    expect(await readError(response)).toBe("请求格式不正确");
    expect(createSupabaseAdminMock).not.toHaveBeenCalled();
  });

  it("rejects an invite code that does not match the profile binding", async () => {
    await mockAdminClient();

    const response = await onRequestPost(
      makeContext({
        username: "valid_user",
        inviteCode: "wrong",
        password: "password123"
      })
    );

    expect(response.status).toBe(400);
    expect(await readError(response)).toBe("邀请码不正确");
    expect(createSupabaseAdminMock).toHaveBeenCalled();
  });

  it("rejects a short password", async () => {
    const response = await onRequestPost(
      makeContext({
        username: "valid_user",
        inviteCode: INVITE_CODE,
        password: "short"
      })
    );

    expect(response.status).toBe(400);
    expect(await readError(response)).toBe("密码至少需要 8 位");
    expect(createSupabaseAdminMock).not.toHaveBeenCalled();
  });

  it("finds the normalized profile username and updates the Supabase Auth user password", async () => {
    const admin = await mockAdminClient();

    const response = await onRequestPost(
      makeContext({
        username: "  Test_User-01  ",
        inviteCode: ` ${INVITE_CODE} `,
        password: "password123"
      })
    );
    const body = (await response.json()) as { data: { ok: boolean } };

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body).toEqual({ data: { ok: true } });
    expect(admin.from).toHaveBeenCalledWith("profiles");
    expect(admin.select).toHaveBeenCalledWith("user_id, invite_code_hash");
    expect(admin.eq).toHaveBeenCalledWith("username", "test_user-01");
    expect(admin.updateUserById).toHaveBeenCalledWith("user-123", {
      password: "password123"
    });
  });

  it("rejects reset when the invite code is valid for another account", async () => {
    await mockAdminClient({
      profile: {
        user_id: "user-123",
        invite_code_hash: await hashInviteCode("other-bound-code")
      }
    });

    const response = await onRequestPost(
      makeContext({
        username: "valid_user",
        inviteCode: INVITE_CODE,
        password: "password123"
      })
    );

    expect(response.status).toBe(400);
    expect(await readError(response)).toBe("邀请码不正确");
  });

  it("returns a generic failure when the profile is missing", async () => {
    await mockAdminClient({ profile: null });

    const response = await onRequestPost(
      makeContext({
        username: "valid_user",
        inviteCode: INVITE_CODE,
        password: "password123"
      })
    );

    expect(response.status).toBe(400);
    expect(await readError(response)).toBe("重置失败，请检查信息后重试");
  });
});
