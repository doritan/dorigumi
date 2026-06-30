import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseAdmin } from "../../_lib/supabaseAdmin";
import { onRequestPost } from "./invite-codes";

vi.mock("../../_lib/supabaseAdmin", () => ({
  createSupabaseAdmin: vi.fn()
}));

const createSupabaseAdminMock = vi.mocked(createSupabaseAdmin);

function makeContext(authorization?: string) {
  return {
    request: new Request("https://dorigumi.test/api/auth/invite-codes", {
      method: "POST",
      headers: authorization ? { authorization } : undefined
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
  userId?: string | null;
  isAdmin?: boolean;
  profileError?: unknown;
  insertError?: unknown;
} = {}) {
  const getUser = vi.fn().mockResolvedValue({
    data: {
      user: options.userId === null ? null : { id: options.userId ?? "admin-1" }
    },
    error: null
  });
  const profileMaybeSingle = vi.fn().mockResolvedValue({
    data: { is_admin: options.isAdmin ?? true },
    error: options.profileError ?? null
  });
  const profileEq = vi.fn(() => ({ maybeSingle: profileMaybeSingle }));
  const profileSelect = vi.fn(() => ({ eq: profileEq }));
  const inviteInsert = vi.fn().mockResolvedValue({ error: options.insertError ?? null });
  const from = vi.fn((table: string) => (table === "profiles" ? { select: profileSelect } : { insert: inviteInsert }));

  createSupabaseAdminMock.mockReturnValue({
    auth: { getUser },
    from
  } as never);

  return { getUser, from, profileEq, inviteInsert };
}

describe("invite code generation API route", () => {
  beforeEach(() => {
    createSupabaseAdminMock.mockReset();
  });

  it("rejects missing bearer tokens", async () => {
    const response = await onRequestPost(makeContext());

    expect(response.status).toBe(401);
    expect(await readError(response)).toBe("请先登录");
    expect(createSupabaseAdminMock).not.toHaveBeenCalled();
  });

  it("rejects non-admin users", async () => {
    mockAdminClient({ isAdmin: false });

    const response = await onRequestPost(makeContext("Bearer token-123"));

    expect(response.status).toBe(403);
    expect(await readError(response)).toBe("只有管理员可以生成邀请码");
  });

  it("generates and stores a hashed invite code with a 12 hour expiry", async () => {
    const admin = mockAdminClient({ isAdmin: true });

    const response = await onRequestPost(makeContext("Bearer token-123"));
    const body = (await response.json()) as { data: { code: string; expiresAt: string } };

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body.data.code).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(new Date(body.data.expiresAt).getTime()).toBeGreaterThan(Date.now() + 11 * 60 * 60 * 1000);
    expect(admin.getUser).toHaveBeenCalledWith("token-123");
    expect(admin.profileEq).toHaveBeenCalledWith("user_id", "admin-1");
    expect(admin.inviteInsert).toHaveBeenCalledWith({
      code_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
      created_by_user_id: "admin-1",
      expires_at: body.data.expiresAt
    });
  });
});
