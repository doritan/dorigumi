# Invite Code Admin Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add server-owned dynamic invite codes, admin-only generation, invite binding, and invite-based password reset to the existing Dorigumi Supabase auth flow.

**Architecture:** The browser keeps using Supabase Auth for sessions and login, but registration, invite generation, invite consumption, and reset-password invite checks move to server routes backed by the Supabase service-role client. The database stores only invite-code hashes, adds `profiles.is_admin`, and treats generated invite rows as single-use registration tickets while each profile stores the invite hash needed for later reset-password operations.

**Tech Stack:** React 19, Vite 8, TypeScript 6, Vitest, React Testing Library, Cloudflare Pages Functions, Node server adapter, Supabase JS `2.108.2`, Supabase Auth Admin API, Postgres RLS.

---

## Execution Notes

- `git` is not available in the current PowerShell PATH. Run the commit steps only if `git --version` succeeds in the execution environment; otherwise record changed files in the checkpoint.
- No `.codegraph/` index exists in `D:\dorigumi\dorigumi`, so use `rg`, file reads, and tests directly.
- Follow TDD for behavior changes: write or update the focused test first, run it and confirm the expected failure, then write implementation.
- Do not print, store, or log service-role keys, access tokens, passwords, or generated invite codes beyond the intentional one-time UI/API response.

## File Structure

- `supabase/migrations/20260701000000_add_invite_code_admin_system.sql`: add profile role/hash columns, backfill existing users, create `invite_codes`, RLS, and grants.
- `src/lib/auth/inviteCodes.ts`: shared invite-code constants, generation, SHA-256 hashing, and API error constants.
- `src/lib/auth/inviteCodes.test.ts`: pure helper tests.
- `src/lib/auth/authService.ts`: switch registration to `/api/auth/register`, add admin invite generation client call.
- `src/lib/auth/authService.test.ts`: registration and invite-generation client tests.
- `src/contexts/AuthContext.tsx`: include `is_admin` in loaded profile and expose `createInviteCode`.
- `src/contexts/AuthContext.test.tsx`: profile select and auth value tests.
- `functions/api/auth/register.ts`: service-role registration route.
- `functions/api/auth/register.test.ts`: invite validation, user creation, cleanup, and error tests.
- `functions/api/auth/invite-codes.ts`: admin-only invite generation route.
- `functions/api/auth/invite-codes.test.ts`: auth, admin, expiry, and insert tests.
- `functions/api/auth/reset-password.ts`: validate against `profiles.invite_code_hash`.
- `functions/api/auth/reset-password.test.ts`: reset invite binding tests.
- `server/node-server.ts`: route new auth APIs locally.
- `server/node-server.test.ts`: route-dispatch tests for new auth APIs.
- `src/pages/UserPage.tsx`: admin invite panel and updated registration behavior.
- `src/pages/UserPage.test.tsx`: admin panel and invite error rendering tests.
- `src/styles/global.css`: compact admin panel and copy-code styles.
- `src/styles/global.test.ts`: style regression tests.

---

### Task 1: Add Invite-Code Helper And Schema Migration

**Files:**
- Create: `src/lib/auth/inviteCodes.test.ts`
- Create: `src/lib/auth/inviteCodes.ts`
- Create: `supabase/migrations/20260701000000_add_invite_code_admin_system.sql`

- [ ] **Step 1: Write failing helper tests**

Create `src/lib/auth/inviteCodes.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import {
  HISTORICAL_INVITE_CODE,
  INVITE_CODE_EXPIRES_IN_HOURS,
  hashInviteCode,
  isInviteCodeFormatValid,
  randomInviteCode
} from "./inviteCodes";

describe("invite code helpers", () => {
  it("hashes normalized invite codes deterministically without storing plaintext", async () => {
    await expect(hashInviteCode(` ${HISTORICAL_INVITE_CODE} `)).resolves.toBe(await hashInviteCode(HISTORICAL_INVITE_CODE));
    await expect(hashInviteCode(HISTORICAL_INVITE_CODE)).resolves.toMatch(/^[a-f0-9]{64}$/);
  });

  it("generates URL-safe codes long enough for one-time registration", () => {
    const code = randomInviteCode();

    expect(code).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(isInviteCodeFormatValid(code)).toBe(true);
    expect(INVITE_CODE_EXPIRES_IN_HOURS).toBe(12);
  });

  it("rejects blank or whitespace-padded generated codes at format-validation time", () => {
    expect(isInviteCodeFormatValid("")).toBe(false);
    expect(isInviteCodeFormatValid("abc")).toBe(false);
    expect(isInviteCodeFormatValid(` ${randomInviteCode()} `)).toBe(false);
  });
});
```

- [ ] **Step 2: Run helper tests and verify RED**

Run:

```powershell
pnpm exec vitest run src/lib/auth/inviteCodes.test.ts
```

Expected: FAIL because `src/lib/auth/inviteCodes.ts` does not exist.

- [ ] **Step 3: Implement invite helper**

Create `src/lib/auth/inviteCodes.ts`:

```ts
export const HISTORICAL_INVITE_CODE = "1145141919810";
export const INVITE_CODE_EXPIRES_IN_HOURS = 12;

const INVITE_CODE_PATTERN = /^[A-Za-z0-9_-]{24}$/;
const INVITE_BYTES = 18;

function bytesToBase64Url(bytes: Uint8Array): string {
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
  if (typeof btoa === "function") {
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }
  return Buffer.from(bytes).toString("base64url");
}

export function randomInviteCode(): string {
  const bytes = new Uint8Array(INVITE_BYTES);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export function isInviteCodeFormatValid(inviteCode: string): boolean {
  return INVITE_CODE_PATTERN.test(inviteCode);
}

export async function hashInviteCode(inviteCode: string): Promise<string> {
  const normalized = inviteCode.trim();
  const bytes = new TextEncoder().encode(normalized);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
```

- [ ] **Step 4: Run helper tests and verify GREEN**

Run:

```powershell
pnpm exec vitest run src/lib/auth/inviteCodes.test.ts
```

Expected: PASS.

- [ ] **Step 5: Add schema migration**

Create `supabase/migrations/20260701000000_add_invite_code_admin_system.sql`:

```sql
alter table public.profiles
  add column if not exists is_admin boolean not null default false;

alter table public.profiles
  add column if not exists invite_code_hash text;

update public.profiles
set
  is_admin = lower(username) = 'doritan',
  invite_code_hash = coalesce(
    invite_code_hash,
    'b7ab30a912521ac36e433a5cfc8b5c1037884487af45ae5311ced235ee77faef'
  );

alter table public.profiles
  alter column invite_code_hash set not null;

create table if not exists public.invite_codes (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  created_by_user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_by_user_id uuid references auth.users(id) on delete set null,
  used_at timestamptz,
  constraint invite_codes_expiry_after_creation check (expires_at > created_at),
  constraint invite_codes_used_pair check (
    (used_at is null and used_by_user_id is null)
    or (used_at is not null and used_by_user_id is not null)
  )
);

create index if not exists invite_codes_active_idx
  on public.invite_codes (expires_at)
  where used_at is null;

create index if not exists invite_codes_created_by_idx
  on public.invite_codes (created_by_user_id, created_at desc);

alter table public.invite_codes enable row level security;

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.invite_codes to service_role;
```

The hash literal is SHA-256 for `1145141919810`.

- [ ] **Step 6: Commit if git is available**

Run:

```powershell
git add src/lib/auth/inviteCodes.ts src/lib/auth/inviteCodes.test.ts supabase/migrations/20260701000000_add_invite_code_admin_system.sql
git commit -m "feat: add invite code schema and helpers"
```

Expected if git is available: commit succeeds. If `git` is unavailable, continue and record these files as changed.

---

### Task 2: Add Server Registration Route

**Files:**
- Create: `functions/api/auth/register.test.ts`
- Create: `functions/api/auth/register.ts`

- [ ] **Step 1: Write failing register route tests**

Create `functions/api/auth/register.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashInviteCode, randomInviteCode } from "../../../src/lib/auth/inviteCodes";
import { createSupabaseAdmin } from "../../_lib/supabaseAdmin";
import { onRequestPost } from "./register";

vi.mock("../../_lib/supabaseAdmin", () => ({
  createSupabaseAdmin: vi.fn()
}));

const createSupabaseAdminMock = vi.mocked(createSupabaseAdmin);

function request(body: unknown): Request {
  return new Request("https://dorigumi.test/api/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

function context(body: unknown) {
  return {
    request: request(body),
    env: {
      SUPABASE_URL: "https://supabase.test",
      SUPABASE_SERVICE_ROLE_KEY: "service-role-key"
    }
  } as unknown as Parameters<typeof onRequestPost>[0];
}

async function errorMessage(response: Response): Promise<string> {
  return ((await response.json()) as { error: { message: string } }).error.message;
}

function adminMock(options: {
  invite?: { code_hash: string; expires_at: string; used_at: string | null } | null;
  createdUserId?: string;
  createUserError?: unknown;
  profileInsertError?: unknown;
  consumeRows?: Array<Record<string, unknown>>;
} = {}) {
  const inviteMaybeSingle = vi.fn().mockResolvedValue({ data: options.invite ?? null, error: null });
  const inviteEq = vi.fn(() => ({ maybeSingle: inviteMaybeSingle }));
  const inviteSelect = vi.fn(() => ({ eq: inviteEq }));

  const profileInsert = vi.fn().mockResolvedValue({ error: options.profileInsertError ?? null });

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
    return { insert: profileInsert };
  });

  const createUser = vi.fn().mockResolvedValue({
    data: options.createdUserId ? { user: { id: options.createdUserId } } : { user: { id: "user-123" } },
    error: options.createUserError ?? null
  });
  const deleteUser = vi.fn().mockResolvedValue({ error: null });

  createSupabaseAdminMock.mockReturnValue({
    from,
    auth: { admin: { createUser, deleteUser } }
  } as never);

  return { from, inviteEq, profileInsert, createUser, deleteUser, consumeUpdate, consumeEq, consumeIs, consumeGt };
}

describe("register API route", () => {
  beforeEach(() => {
    createSupabaseAdminMock.mockReset();
  });

  it("rejects the historical invite code for new registrations", async () => {
    const response = await onRequestPost(
      context({ username: "demo", password: "password123", inviteCode: "1145141919810" })
    );

    expect(response.status).toBe(400);
    expect(await errorMessage(response)).toBe("邀请码不正确");
    expect(createSupabaseAdminMock).not.toHaveBeenCalled();
  });

  it("distinguishes used and expired invite codes", async () => {
    const code = randomInviteCode();
    adminMock({ invite: { code_hash: await hashInviteCode(code), expires_at: "2999-01-01T00:00:00.000Z", used_at: "2026-07-01T00:00:00.000Z" } });
    const usedResponse = await onRequestPost(context({ username: "demo", password: "password123", inviteCode: code }));
    expect(usedResponse.status).toBe(400);
    expect(await errorMessage(usedResponse)).toBe("邀请码已被使用");

    createSupabaseAdminMock.mockReset();
    adminMock({ invite: { code_hash: await hashInviteCode(code), expires_at: "2000-01-01T00:00:00.000Z", used_at: null } });
    const expiredResponse = await onRequestPost(context({ username: "demo", password: "password123", inviteCode: code }));
    expect(expiredResponse.status).toBe(400);
    expect(await errorMessage(expiredResponse)).toBe("邀请码已过期，请联系管理员重新获取");
  });

  it("creates auth user, inserts profile, and consumes a valid invite", async () => {
    const code = randomInviteCode();
    const codeHash = await hashInviteCode(code);
    const admin = adminMock({ invite: { code_hash: codeHash, expires_at: "2999-01-01T00:00:00.000Z", used_at: null } });

    const response = await onRequestPost(context({ username: " Demo_User ", password: "password123", inviteCode: code }));
    const body = (await response.json()) as { data: { ok: boolean } };

    expect(response.status).toBe(200);
    expect(body).toEqual({ data: { ok: true } });
    expect(admin.createUser).toHaveBeenCalledWith({
      email: "demo_user@dorigumi.local",
      password: "password123",
      email_confirm: true
    });
    expect(admin.profileInsert).toHaveBeenCalledWith({
      user_id: "user-123",
      username: "demo_user",
      is_admin: false,
      invite_code_hash: codeHash
    });
    expect(admin.consumeUpdate).toHaveBeenCalledWith({ used_by_user_id: "user-123", used_at: expect.any(String) });
    expect(admin.consumeEq).toHaveBeenCalledWith("code_hash", codeHash);
    expect(admin.consumeIs).toHaveBeenCalledWith("used_at", null);
  });
});
```

- [ ] **Step 2: Run register route tests and verify RED**

Run:

```powershell
pnpm exec vitest run functions/api/auth/register.test.ts
```

Expected: FAIL because `functions/api/auth/register.ts` does not exist.

- [ ] **Step 3: Implement register route**

Create `functions/api/auth/register.ts`:

```ts
import { apiError, json, noStoreHeaders } from "../../_lib/http";
import { createSupabaseAdmin, type SupabaseAdminEnv } from "../../_lib/supabaseAdmin";
import {
  HISTORICAL_INVITE_CODE,
  hashInviteCode,
  isInviteCodeFormatValid
} from "../../../src/lib/auth/inviteCodes";
import {
  normalizeUsername,
  usernameToAuthEmail,
  validatePassword,
  validateUsername
} from "../../../src/lib/auth/credentials";

type RegisterBody = {
  username?: unknown;
  password?: unknown;
  inviteCode?: unknown;
};

type InviteRow = {
  code_hash?: unknown;
  expires_at?: unknown;
  used_at?: unknown;
};

function readString(body: RegisterBody, key: keyof RegisterBody): string {
  const value = body[key];
  return typeof value === "string" ? value : "";
}

async function readJsonBody(request: Request): Promise<RegisterBody | null> {
  try {
    const body = await request.json();
    return body && typeof body === "object" && !Array.isArray(body) ? (body as RegisterBody) : null;
  } catch {
    return null;
  }
}

function inviteFailure(invite: InviteRow | null, now: Date): Response | null {
  if (!invite) return apiError("邀请码不正确", 400);
  if (typeof invite.used_at === "string" && invite.used_at) return apiError("邀请码已被使用", 400);
  if (typeof invite.expires_at !== "string" || new Date(invite.expires_at).getTime() <= now.getTime()) {
    return apiError("邀请码已过期，请联系管理员重新获取", 400);
  }
  return null;
}

export const onRequestPost: PagesFunction<SupabaseAdminEnv> = async ({ request, env }) => {
  const body = await readJsonBody(request);
  if (!body) return apiError("请求格式不正确", 400);

  const username = readString(body, "username");
  const password = readString(body, "password");
  const inviteCode = readString(body, "inviteCode").trim();

  const usernameResult = validateUsername(username);
  if (!usernameResult.ok) return apiError(usernameResult.message, 400);
  const passwordResult = validatePassword(password);
  if (!passwordResult.ok) return apiError(passwordResult.message, 400);
  if (inviteCode === HISTORICAL_INVITE_CODE || !isInviteCodeFormatValid(inviteCode)) return apiError("邀请码不正确", 400);

  let admin: ReturnType<typeof createSupabaseAdmin>;
  try {
    admin = createSupabaseAdmin(env);
  } catch {
    return apiError("注册失败，请稍后重试", 500);
  }

  const now = new Date();
  const codeHash = await hashInviteCode(inviteCode);
  const { data: inviteData, error: inviteError } = await admin
    .from("invite_codes")
    .select("code_hash, expires_at, used_at")
    .eq("code_hash", codeHash)
    .maybeSingle();
  const invite = inviteData as InviteRow | null;
  if (inviteError) return apiError("注册失败，请稍后重试", 500);

  const invalidInviteResponse = inviteFailure(invite, now);
  if (invalidInviteResponse) return invalidInviteResponse;

  const usernameNormalized = normalizeUsername(username);
  const { data: authData, error: authError } = await admin.auth.admin.createUser({
    email: usernameToAuthEmail(usernameNormalized),
    password,
    email_confirm: true
  });
  const userId = authData.user?.id;
  if (authError || !userId) return apiError("用户名已被使用", 400);

  const { error: profileError } = await admin.from("profiles").insert({
    user_id: userId,
    username: usernameNormalized,
    is_admin: false,
    invite_code_hash: codeHash
  });
  if (profileError) {
    await admin.auth.admin.deleteUser(userId);
    return apiError("用户名已被使用", 400);
  }

  const consumedAt = new Date().toISOString();
  const { data: consumeRows, error: consumeError } = await admin
    .from("invite_codes")
    .update({ used_by_user_id: userId, used_at: consumedAt })
    .eq("code_hash", codeHash)
    .is("used_at", null)
    .gt("expires_at", consumedAt)
    .select("id");

  if (consumeError || !Array.isArray(consumeRows) || consumeRows.length !== 1) {
    await admin.auth.admin.deleteUser(userId);
    return apiError("邀请码已被使用", 400);
  }

  return json({ data: { ok: true } }, { headers: noStoreHeaders() });
};
```

- [ ] **Step 4: Run register route tests and verify GREEN**

Run:

```powershell
pnpm exec vitest run functions/api/auth/register.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit if git is available**

Run:

```powershell
git add functions/api/auth/register.ts functions/api/auth/register.test.ts
git commit -m "feat: add invite-backed registration route"
```

---

### Task 3: Add Admin Invite Generation Route

**Files:**
- Create: `functions/api/auth/invite-codes.test.ts`
- Create: `functions/api/auth/invite-codes.ts`

- [ ] **Step 1: Write failing invite generation tests**

Create `functions/api/auth/invite-codes.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseAdmin } from "../../_lib/supabaseAdmin";
import { onRequestPost } from "./invite-codes";

vi.mock("../../_lib/supabaseAdmin", () => ({
  createSupabaseAdmin: vi.fn()
}));

const createSupabaseAdminMock = vi.mocked(createSupabaseAdmin);

function context(authorization?: string) {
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

async function errorMessage(response: Response): Promise<string> {
  return ((await response.json()) as { error: { message: string } }).error.message;
}

function adminMock(options: { userId?: string | null; isAdmin?: boolean; profileError?: unknown; insertError?: unknown } = {}) {
  const getUser = vi.fn().mockResolvedValue({
    data: { user: options.userId === null ? null : { id: options.userId ?? "admin-1" } },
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

  createSupabaseAdminMock.mockReturnValue({ auth: { getUser }, from } as never);

  return { getUser, from, profileEq, inviteInsert };
}

describe("invite code generation API route", () => {
  beforeEach(() => {
    createSupabaseAdminMock.mockReset();
  });

  it("rejects missing bearer tokens", async () => {
    const response = await onRequestPost(context());

    expect(response.status).toBe(401);
    expect(await errorMessage(response)).toBe("请先登录");
  });

  it("rejects non-admin users", async () => {
    adminMock({ isAdmin: false });

    const response = await onRequestPost(context("Bearer token"));

    expect(response.status).toBe(403);
    expect(await errorMessage(response)).toBe("只有管理员可以生成邀请码");
  });

  it("generates and stores a hashed invite code with a 12 hour expiry", async () => {
    const admin = adminMock({ isAdmin: true });

    const response = await onRequestPost(context("Bearer token"));
    const body = (await response.json()) as { data: { code: string; expiresAt: string } };

    expect(response.status).toBe(200);
    expect(body.data.code).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(new Date(body.data.expiresAt).getTime()).toBeGreaterThan(Date.now() + 11 * 60 * 60 * 1000);
    expect(admin.getUser).toHaveBeenCalledWith("token");
    expect(admin.profileEq).toHaveBeenCalledWith("user_id", "admin-1");
    expect(admin.inviteInsert).toHaveBeenCalledWith({
      code_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
      created_by_user_id: "admin-1",
      expires_at: body.data.expiresAt
    });
  });
});
```

- [ ] **Step 2: Run invite generation tests and verify RED**

Run:

```powershell
pnpm exec vitest run functions/api/auth/invite-codes.test.ts
```

Expected: FAIL because `functions/api/auth/invite-codes.ts` does not exist.

- [ ] **Step 3: Implement invite generation route**

Create `functions/api/auth/invite-codes.ts`:

```ts
import { apiError, json, noStoreHeaders } from "../../_lib/http";
import { createSupabaseAdmin, type SupabaseAdminEnv } from "../../_lib/supabaseAdmin";
import { INVITE_CODE_EXPIRES_IN_HOURS, hashInviteCode, randomInviteCode } from "../../../src/lib/auth/inviteCodes";

type ProfileRole = {
  is_admin?: unknown;
};

function bearerToken(request: Request): string {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match?.[1]?.trim() ?? "";
}

export const onRequestPost: PagesFunction<SupabaseAdminEnv> = async ({ request, env }) => {
  const token = bearerToken(request);
  if (!token) return apiError("请先登录", 401);

  let admin: ReturnType<typeof createSupabaseAdmin>;
  try {
    admin = createSupabaseAdmin(env);
  } catch {
    return apiError("邀请码生成失败，请稍后重试", 500);
  }

  const { data: userData, error: userError } = await admin.auth.getUser(token);
  const userId = userData.user?.id;
  if (userError || !userId) return apiError("请先登录", 401);

  const { data: profileData, error: profileError } = await admin
    .from("profiles")
    .select("is_admin")
    .eq("user_id", userId)
    .maybeSingle();
  const profile = profileData as ProfileRole | null;
  if (profileError || profile?.is_admin !== true) return apiError("只有管理员可以生成邀请码", 403);

  const code = randomInviteCode();
  const expiresAt = new Date(Date.now() + INVITE_CODE_EXPIRES_IN_HOURS * 60 * 60 * 1000).toISOString();
  const { error: insertError } = await admin.from("invite_codes").insert({
    code_hash: await hashInviteCode(code),
    created_by_user_id: userId,
    expires_at: expiresAt
  });
  if (insertError) return apiError("邀请码生成失败，请稍后重试", 500);

  return json({ data: { code, expiresAt } }, { headers: noStoreHeaders() });
};
```

- [ ] **Step 4: Run invite generation tests and verify GREEN**

Run:

```powershell
pnpm exec vitest run functions/api/auth/invite-codes.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit if git is available**

Run:

```powershell
git add functions/api/auth/invite-codes.ts functions/api/auth/invite-codes.test.ts
git commit -m "feat: add admin invite generation route"
```

---

### Task 4: Update Password Reset Invite Binding

**Files:**
- Modify: `functions/api/auth/reset-password.test.ts`
- Modify: `functions/api/auth/reset-password.ts`

- [ ] **Step 1: Update failing reset-password tests**

Modify `functions/api/auth/reset-password.test.ts`:

```ts
// Add to the existing imports:
import { hashInviteCode } from "../../../src/lib/auth/inviteCodes";

// Change mockAdminClient profile type to include invite_code_hash:
profile?: { user_id: string; invite_code_hash: string } | null;

// Change the default mock profile:
data: "profile" in options
  ? options.profile
  : { user_id: "user-123", invite_code_hash: await hashInviteCode(INVITE_CODE) },

// Add a test:
it("rejects reset when the invite code does not match the profile binding", async () => {
  mockAdminClient({ profile: { user_id: "user-123", invite_code_hash: await hashInviteCode("some-other-code") } });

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

// Update existing success expectations:
expect(admin.select).toHaveBeenCalledWith("user_id, invite_code_hash");
```

- [ ] **Step 2: Run reset-password tests and verify RED**

Run:

```powershell
pnpm exec vitest run functions/api/auth/reset-password.test.ts
```

Expected: FAIL because current route still validates only the fixed invite code and selects only `user_id`.

- [ ] **Step 3: Implement bound invite reset**

Modify `functions/api/auth/reset-password.ts`:

```ts
import { hashInviteCode } from "../../../src/lib/auth/inviteCodes";
```

Replace the fixed-code validation block with:

```ts
const inviteCodeHash = await hashInviteCode(inviteCode);
```

Change profile select and profile type:

```ts
const { data, error: profileError } = await admin
  .from("profiles")
  .select("user_id, invite_code_hash")
  .eq("username", normalizeUsername(username))
  .maybeSingle();
const profile = data as { user_id?: unknown; invite_code_hash?: unknown } | null;

if (profileError || typeof profile?.user_id !== "string" || !profile.user_id) {
  return apiError(GENERIC_RESET_ERROR, 400);
}

if (typeof profile.invite_code_hash !== "string" || profile.invite_code_hash !== inviteCodeHash) {
  return apiError("邀请码不正确", 400);
}
```

- [ ] **Step 4: Run reset-password tests and verify GREEN**

Run:

```powershell
pnpm exec vitest run functions/api/auth/reset-password.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit if git is available**

Run:

```powershell
git add functions/api/auth/reset-password.ts functions/api/auth/reset-password.test.ts
git commit -m "feat: bind password reset to user invite code"
```

---

### Task 5: Wire Client Auth And Profile Role State

**Files:**
- Modify: `src/lib/auth/authService.test.ts`
- Modify: `src/lib/auth/authService.ts`
- Modify: `src/contexts/AuthContext.test.tsx`
- Modify: `src/contexts/AuthContext.tsx`

- [ ] **Step 1: Update failing auth service tests**

Modify `src/lib/auth/authService.test.ts`:

```ts
// Import createInviteCode and loginWithUsername remains unchanged.
import {
  createInviteCode,
  loginWithUsername,
  registerWithUsername,
  resetPasswordWithInvite
} from "./authService";

// Add getSession to createAuthClientMock:
const getSession = vi.fn().mockResolvedValue({ data: { session: { access_token: "token-123" } }, error: null });

// Include in client.auth:
getSession

// Change register test expectations:
expect(fetchMock).toHaveBeenCalledWith("/api/auth/register", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    username: "test_user-01",
    inviteCode: INVITE_CODE,
    password: "password123"
  })
});
expect(signUp).not.toHaveBeenCalled();
expect(from).not.toHaveBeenCalled();

// Add test:
it("createInviteCode posts the current access token to the admin endpoint", async () => {
  const { client } = createAuthClientMock();
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ data: { code: "abc", expiresAt: "2999-01-01T00:00:00.000Z" } })
  });
  vi.stubGlobal("fetch", fetchMock);

  await expect(createInviteCode(client)).resolves.toEqual({ code: "abc", expiresAt: "2999-01-01T00:00:00.000Z" });
  expect(fetchMock).toHaveBeenCalledWith("/api/auth/invite-codes", {
    method: "POST",
    headers: { authorization: "Bearer token-123" }
  });
});
```

- [ ] **Step 2: Run auth service tests and verify RED**

Run:

```powershell
pnpm exec vitest run src/lib/auth/authService.test.ts
```

Expected: FAIL because registration still uses `signUp` and `createInviteCode` is missing.

- [ ] **Step 3: Implement client auth service changes**

Modify `src/lib/auth/authService.ts`:

```ts
export type InviteCodeResult = {
  code: string;
  expiresAt: string;
};

async function readApiError(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { error?: { message?: unknown } };
    return typeof body.error?.message === "string" && body.error.message ? body.error.message : fallback;
  } catch {
    return fallback;
  }
}
```

Replace `registerWithUsername` with:

```ts
export async function registerWithUsername(client: AppSupabaseClient, input: RegisterInput) {
  const username = assertValidUsername(input.username);
  assertValidPassword(input.password);
  assertPasswordsMatch(input.password, input.confirmPassword);
  const inviteCode = input.inviteCode.trim();

  const response = await fetch("/api/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      username,
      inviteCode,
      password: input.password
    })
  });

  if (!response.ok) {
    throw new Error(await readApiError(response, "注册失败，请稍后重试"));
  }

  const authData = await loginWithUsername(client, {
    username,
    password: input.password
  });
  return authData.user ?? authData.session?.user ?? null;
}
```

Add:

```ts
export async function createInviteCode(client: AppSupabaseClient): Promise<InviteCodeResult> {
  const { data, error } = await client.auth.getSession();
  const token = data.session?.access_token;
  if (error || !token) throw new Error("请先登录");

  const response = await fetch("/api/auth/invite-codes", {
    method: "POST",
    headers: { authorization: `Bearer ${token}` }
  });

  if (!response.ok) {
    throw new Error(await readApiError(response, "邀请码生成失败，请稍后重试"));
  }

  const body = (await response.json()) as { data?: Partial<InviteCodeResult> };
  if (typeof body.data?.code !== "string" || typeof body.data.expiresAt !== "string") {
    throw new Error("邀请码生成失败，请稍后重试");
  }
  return { code: body.data.code, expiresAt: body.data.expiresAt };
}
```

- [ ] **Step 4: Update failing AuthContext tests**

Modify `src/contexts/AuthContext.test.tsx`:

```ts
type MockProfile = {
  user_id: string;
  username: string;
  is_admin: boolean;
};

// Update test profile fixtures:
profile: { user_id: "user-123", username: "tester", is_admin: true }

// Update select expectation:
expect(supabase.select).toHaveBeenCalledWith("user_id, username, is_admin");
```

- [ ] **Step 5: Run AuthContext tests and verify RED**

Run:

```powershell
pnpm exec vitest run src/contexts/AuthContext.test.tsx
```

Expected: FAIL because context still selects only `user_id, username`.

- [ ] **Step 6: Implement AuthContext role state**

Modify `src/contexts/AuthContext.tsx`:

```ts
import {
  createInviteCode,
  loginWithUsername,
  registerWithUsername,
  resetPasswordWithInvite,
  type InviteCodeResult,
  type LoginInput,
  type RegisterInput,
  type ResetPasswordInput
} from "../lib/auth/authService";
```

Update `Profile`:

```ts
export type Profile = {
  user_id: string;
  username: string;
  is_admin: boolean;
};
```

Update `AuthContextValue`:

```ts
createInviteCode: () => Promise<InviteCodeResult>;
```

Update select:

```ts
.select("user_id, username, is_admin")
```

Add callback:

```ts
const createInviteCodeForCurrentUser = useCallback(() => createInviteCode(client), [client]);
```

Expose it in `value` as `createInviteCode: createInviteCodeForCurrentUser`.

- [ ] **Step 7: Run focused auth tests and verify GREEN**

Run:

```powershell
pnpm exec vitest run src/lib/auth/authService.test.ts src/contexts/AuthContext.test.tsx
```

Expected: PASS.

- [ ] **Step 8: Commit if git is available**

Run:

```powershell
git add src/lib/auth/authService.ts src/lib/auth/authService.test.ts src/contexts/AuthContext.tsx src/contexts/AuthContext.test.tsx
git commit -m "feat: wire invite registration into auth context"
```

---

### Task 6: Add Admin UI And Styles

**Files:**
- Modify: `src/pages/UserPage.test.tsx`
- Modify: `src/pages/UserPage.tsx`
- Modify: `src/styles/global.test.ts`
- Modify: `src/styles/global.css`

- [ ] **Step 1: Update failing UserPage tests**

Modify `src/pages/UserPage.test.tsx`:

```ts
function createAuthMock(overrides: Partial<ReturnType<typeof useAuth>> = {}) {
  return {
    status: "anonymous" as const,
    user: null,
    profile: null,
    client: {},
    signIn: vi.fn().mockResolvedValue(undefined),
    register: vi.fn().mockResolvedValue(undefined),
    resetPassword: vi.fn().mockResolvedValue(undefined),
    signOut: vi.fn().mockResolvedValue(undefined),
    refreshProfile: vi.fn().mockResolvedValue(undefined),
    createInviteCode: vi.fn().mockResolvedValue({ code: "INVITE_123456789012345", expiresAt: "2999-01-01T00:00:00.000Z" }),
    ...overrides
  } as unknown as ReturnType<typeof useAuth>;
}

it("shows invite generation controls only for admins", () => {
  useAuthMock.mockReturnValue(
    createAuthMock({
      status: "authenticated",
      user: { id: "user-1" },
      profile: { user_id: "user-1", username: "normal", is_admin: false }
    } as Partial<ReturnType<typeof useAuth>>)
  );
  const { rerender } = render(
    <MemoryRouter>
      <UserPage />
    </MemoryRouter>
  );
  expect(screen.queryByRole("button", { name: "生成邀请码" })).not.toBeInTheDocument();

  useAuthMock.mockReturnValue(
    createAuthMock({
      status: "authenticated",
      user: { id: "user-1" },
      profile: { user_id: "user-1", username: "doritan", is_admin: true }
    } as Partial<ReturnType<typeof useAuth>>)
  );
  rerender(
    <MemoryRouter>
      <UserPage />
    </MemoryRouter>
  );
  expect(screen.getByRole("button", { name: "生成邀请码" })).toBeInTheDocument();
});

it("renders a generated invite code and expiry for admins", async () => {
  const createInviteCode = vi.fn().mockResolvedValue({
    code: "INVITE_123456789012345",
    expiresAt: "2999-01-01T00:00:00.000Z"
  });
  useAuthMock.mockReturnValue(
    createAuthMock({
      status: "authenticated",
      user: { id: "user-1" },
      profile: { user_id: "user-1", username: "doritan", is_admin: true },
      createInviteCode
    } as Partial<ReturnType<typeof useAuth>>)
  );

  render(
    <MemoryRouter>
      <UserPage />
    </MemoryRouter>
  );
  fireEvent.click(screen.getByRole("button", { name: "生成邀请码" }));

  expect(await screen.findByText("INVITE_123456789012345")).toBeInTheDocument();
  expect(screen.getByText(/有效期至/)).toBeInTheDocument();
});
```

- [ ] **Step 2: Run UserPage tests and verify RED**

Run:

```powershell
pnpm exec vitest run src/pages/UserPage.test.tsx
```

Expected: FAIL because the admin panel does not exist.

- [ ] **Step 3: Implement UserPage admin panel**

Modify `src/pages/UserPage.tsx`:

```ts
type GeneratedInvite = {
  code: string;
  expiresAt: string;
};
```

Add state:

```ts
const [generatedInvite, setGeneratedInvite] = useState<GeneratedInvite | null>(null);
```

Add handler:

```ts
async function generateInviteCode() {
  setMessage("");
  setSubmitting(true);
  try {
    setGeneratedInvite(await auth.createInviteCode());
    setMessage("邀请码已生成");
  } catch (caughtError) {
    setMessage(getErrorMessage(caughtError));
  } finally {
    setSubmitting(false);
  }
}
```

Render inside the authenticated branch after the message:

```tsx
{auth.profile?.is_admin ? (
  <section className="admin-invite-panel" aria-label="管理员邀请码">
    <h2>邀请码</h2>
    <button type="button" className="primary-action" disabled={submitting} onClick={() => void generateInviteCode()}>
      生成邀请码
    </button>
    {generatedInvite ? (
      <div className="invite-result">
        <strong>{generatedInvite.code}</strong>
        <span>有效期至 {new Date(generatedInvite.expiresAt).toLocaleString("zh-CN")}</span>
        <button type="button" onClick={() => void navigator.clipboard?.writeText(generatedInvite.code)}>
          复制
        </button>
      </div>
    ) : null}
  </section>
) : null}
```

- [ ] **Step 4: Add style tests**

Modify `src/styles/global.test.ts`:

```ts
it("styles the admin invite panel and generated code block", () => {
  expect(cssRule(".admin-invite-panel")).toContain("display: grid");
  expect(cssRule(".invite-result")).toContain("display: grid");
  expect(cssRule(".invite-result strong")).toContain("overflow-wrap: anywhere");
});
```

- [ ] **Step 5: Run style tests and verify RED**

Run:

```powershell
pnpm exec vitest run src/styles/global.test.ts
```

Expected: FAIL because selectors do not exist.

- [ ] **Step 6: Add styles**

Modify `src/styles/global.css`:

```css
.admin-invite-panel {
  display: grid;
  gap: 12px;
  padding: 14px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
}

.admin-invite-panel h2 {
  margin: 0;
  font-size: 18px;
}

.invite-result {
  display: grid;
  gap: 8px;
}

.invite-result strong {
  padding: 10px 12px;
  border: 1px solid rgba(40, 214, 208, 0.42);
  border-radius: var(--radius);
  background: rgba(40, 214, 208, 0.12);
  color: var(--brand-strong);
  overflow-wrap: anywhere;
}

.invite-result span {
  color: var(--muted);
}

.invite-result button {
  min-height: 42px;
  width: fit-content;
  padding: 0 14px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface-2);
  color: var(--text);
  cursor: pointer;
}
```

- [ ] **Step 7: Run UI and style tests and verify GREEN**

Run:

```powershell
pnpm exec vitest run src/pages/UserPage.test.tsx src/styles/global.test.ts
```

Expected: PASS.

- [ ] **Step 8: Commit if git is available**

Run:

```powershell
git add src/pages/UserPage.tsx src/pages/UserPage.test.tsx src/styles/global.css src/styles/global.test.ts
git commit -m "feat: add admin invite controls"
```

---

### Task 7: Wire Node Server Routes

**Files:**
- Modify: `server/node-server.test.ts`
- Modify: `server/node-server.ts`

- [ ] **Step 1: Add failing node route tests**

Modify `server/node-server.test.ts`:

```ts
it("routes invite auth API endpoints through the Node adapter", async () => {
  const registerResponse = await handleRequest(
    new Request("http://dorigumi.test/api/auth/register", {
      method: "POST",
      body: JSON.stringify({})
    }),
    { SUPABASE_URL: "https://supabase.test", SUPABASE_SERVICE_ROLE_KEY: "service-role-key" }
  );
  const inviteResponse = await handleRequest(
    new Request("http://dorigumi.test/api/auth/invite-codes", { method: "POST" }),
    { SUPABASE_URL: "https://supabase.test", SUPABASE_SERVICE_ROLE_KEY: "service-role-key" }
  );

  expect(registerResponse.status).not.toBe(404);
  expect(inviteResponse.status).not.toBe(404);
});
```

- [ ] **Step 2: Run node server tests and verify RED**

Run:

```powershell
pnpm exec vitest run server/node-server.test.ts
```

Expected: FAIL because both routes return 404.

- [ ] **Step 3: Implement node route wiring**

Modify `server/node-server.ts` imports:

```ts
import { onRequestPost as inviteCodesRoute } from "../functions/api/auth/invite-codes";
import { onRequestPost as registerRoute } from "../functions/api/auth/register";
```

Modify `dispatchApi`:

```ts
if (method === "POST" && path === "/api/auth/register") {
  return asRouteHandler(registerRoute)(routeContext(request, env));
}
if (method === "POST" && path === "/api/auth/invite-codes") {
  return asRouteHandler(inviteCodesRoute)(routeContext(request, env));
}
```

- [ ] **Step 4: Run node server tests and verify GREEN**

Run:

```powershell
pnpm exec vitest run server/node-server.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit if git is available**

Run:

```powershell
git add server/node-server.ts server/node-server.test.ts
git commit -m "feat: route invite auth APIs locally"
```

---

### Task 8: Verification And Database Checks

**Files:**
- No new files expected.
- Possible fixes in files touched by Tasks 1-7.

- [ ] **Step 1: Run all focused invite/auth tests**

Run:

```powershell
pnpm exec vitest run src/lib/auth/inviteCodes.test.ts src/lib/auth/authService.test.ts src/contexts/AuthContext.test.tsx src/pages/UserPage.test.tsx functions/api/auth/register.test.ts functions/api/auth/invite-codes.test.ts functions/api/auth/reset-password.test.ts server/node-server.test.ts src/styles/global.test.ts
```

Expected: PASS.

- [ ] **Step 2: Run full test suite**

Run:

```powershell
pnpm exec vitest run
```

Expected: PASS.

- [ ] **Step 3: Run typecheck**

Run:

```powershell
pnpm exec tsc --noEmit
```

Expected: PASS.

- [ ] **Step 4: Run production build**

Run:

```powershell
pnpm build
```

Expected: PASS, with Vite writing `dist` and `dist-server`.

- [ ] **Step 5: Verify schema through Supabase SQL before applying to production**

Use Supabase SQL execution against project `lieattnufnvlzgpergiu` after applying the migration:

```sql
select column_name, is_nullable, data_type
from information_schema.columns
where table_schema = 'public'
  and table_name = 'profiles'
  and column_name in ('is_admin', 'invite_code_hash')
order by column_name;

select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename = 'invite_codes';

select username, is_admin, invite_code_hash is not null as has_invite_hash
from public.profiles
order by username;
```

Expected:

- `profiles.is_admin` exists and is `boolean`.
- `profiles.invite_code_hash` exists and is non-null.
- `invite_codes.rowsecurity = true`.
- `doritan` is the only admin profile.
- Existing profiles have `has_invite_hash = true`.

- [ ] **Step 6: Manual smoke checks**

Run the app locally with configured Supabase env vars:

```powershell
pnpm dev
```

Check:

- Admin user sees “生成邀请码”.
- Normal user does not see “生成邀请码”.
- Admin-generated code can register one new account.
- Same code used again returns `邀请码已被使用`.
- Expired code returns `邀请码已过期，请联系管理员重新获取`.
- `1145141919810` cannot register a new account.
- Existing user can reset password with `1145141919810`.
- New user can reset password with the invite used during registration.

- [ ] **Step 7: Final commit if git is available**

Run:

```powershell
git status --short
git add src functions server supabase docs
git commit -m "feat: add invite code admin system"
```

Expected if git is available: final commit contains only remaining uncommitted changes.

---

## Self-Review

Spec coverage:

- Admin flag in database: Task 1 migration and Task 5 profile loading.
- `doritan` admin and everyone else normal: Task 1 migration and Task 8 SQL verification.
- Admin generates and copies invite codes in user page: Task 3 API and Task 6 UI.
- Generated invite expires after 12 hours: Task 3 route and Task 6 UI display.
- Invite binds to account after registration: Task 2 profile insert.
- Reset password requires bound invite: Task 4.
- Existing accounts use `1145141919810`: Task 1 migration and Task 4.
- Used/expired invite messages: Task 2 tests and route.
- `1145141919810` cannot register new users: Task 2.
- Service-role logic stays server-side: Tasks 2, 3, and 4.
- RLS on invite table: Task 1 and Task 8.

Placeholder scan:

- No deferred implementation markers are intentionally left in the task steps.
- Commands and expected outcomes are concrete.

Type consistency:

- Profile role field is consistently `is_admin`.
- Profile bound invite field is consistently `invite_code_hash`.
- API response for generated codes is consistently `{ code, expiresAt }`.
- Registration body is consistently `{ username, password, inviteCode }`.
