# Dorigumi Phase 2 Auth And Following Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add username-based Supabase Auth, invite-only registration, password reset, following status, following/completed lists, and watched-episode persistence to Dorigumi.

**Architecture:** The browser uses Supabase Auth with an internal username-to-email mapping and reads/writes user-owned data through RLS-protected tables. Cloudflare Pages Functions only handle service-role password resets. React state is centralized in an AuthContext, while following and watched-episode data is isolated in a small data service used by `/following` and `/subject/:id`.

**Tech Stack:** React 19, Vite 8, TypeScript 6, Vitest, React Testing Library, Cloudflare Pages Functions, Supabase Auth, Supabase Postgres RLS, `@supabase/supabase-js@2.108.2`.

---

## Scope Notes

This plan implements one integrated feature area: account auth plus user-owned following state. It deliberately does not implement real video playback, email reset links, dynamic invite codes, user avatars, public profiles, or extra collection states such as 想看/搁置/抛弃.

Supabase CLI note: if a local Supabase CLI is available, create the migration file with `supabase migration new phase_2_auth_following_schema` and paste the SQL from Task 2 into the generated file. Do not invent a migration timestamp manually. If the CLI is unavailable, apply the SQL through the Supabase MCP during execution and save the SQL in the generated migration file once the CLI is available.

Git note: `git` was not available in PATH during plan creation. Commit steps are still included. If `git --version` fails during execution, skip the commit command for that task and record the changed files in the task checkpoint.

## File Structure

- `package.json`, `pnpm-lock.yaml`: add pinned Supabase JS dependency.
- `src/lib/auth/credentials.ts`: invite code, username normalization, password validation, internal auth email mapping.
- `src/lib/auth/credentials.test.ts`: pure auth validation tests.
- `src/lib/supabase/client.ts`: browser Supabase client factory with persistent and memory-backed session modes.
- `src/lib/auth/authService.ts`: low-level auth operations that accept a Supabase client.
- `src/lib/auth/authService.test.ts`: mock-client tests for register/login/reset behavior.
- `src/contexts/AuthContext.tsx`: app-wide auth provider and `useAuth` hook.
- `src/contexts/AuthContext.test.tsx`: auth provider state and remember-me behavior tests with mocked clients.
- `src/pages/UserPage.tsx`: login/register/reset UI.
- `src/pages/UserPage.test.tsx`: account page component tests.
- `src/lib/following/followingService.ts`: typed Supabase reads/writes for following and watched episodes.
- `src/lib/following/followingService.test.ts`: mock-query tests for following operations.
- `src/pages/FollowingPage.tsx`: `/following` page with 追番/已看完 tabs.
- `src/pages/FollowingPage.test.tsx`: following page component tests.
- `src/pages/SubjectPage.tsx`: add follow-status panel, watched-episode state, episode action sheet.
- `src/pages/SubjectPage.test.tsx`: extend existing detail tests.
- `functions/_lib/supabaseAdmin.ts`: service-role Supabase client factory for Functions.
- `functions/api/auth/reset-password.ts`: password reset endpoint.
- `functions/api/auth/reset-password.test.ts`: endpoint validation and admin update tests.
- `src/App.tsx`, `src/main.tsx`, `src/components/AppShell.tsx`: route/page/provider wiring and user button state.
- `src/styles/global.css`, `src/styles/global.test.ts`: account/following/action-sheet styles and style regression tests.

---

### Task 1: Add Supabase JS And Auth Credential Helpers

**Files:**
- Modify: `package.json`
- Modify: `pnpm-lock.yaml`
- Create: `src/lib/auth/credentials.test.ts`
- Create: `src/lib/auth/credentials.ts`

- [ ] **Step 1: Install the pinned Supabase dependency**

Run:

```powershell
pnpm add @supabase/supabase-js@2.108.2
```

Expected:

- `package.json` includes `@supabase/supabase-js` under `dependencies`.
- `pnpm-lock.yaml` is updated.
- The version is pinned to `2.108.2`, which was the current npm registry version checked during planning.

- [ ] **Step 2: Write the failing credential helper tests**

Create `src/lib/auth/credentials.test.ts`:

```ts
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

  it("accepts Chinese, Latin letters, numbers, underscores, and hyphens", () => {
    expect(validateUsername("芙莉莲_01").ok).toBe(true);
    expect(validateUsername("frieren-01").ok).toBe(true);
  });

  it("rejects usernames that are too short, too long, or contain unsupported characters", () => {
    expect(validateUsername("ab")).toEqual({ ok: false, message: "用户名需要 3 到 24 个字符" });
    expect(validateUsername("a".repeat(25))).toEqual({ ok: false, message: "用户名需要 3 到 24 个字符" });
    expect(validateUsername("bad name")).toEqual({
      ok: false,
      message: "用户名只能包含中文、英文、数字、下划线和短横线"
    });
    expect(validateUsername("bad@example")).toEqual({
      ok: false,
      message: "用户名只能包含中文、英文、数字、下划线和短横线"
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
```

- [ ] **Step 3: Run the focused test to verify it fails**

Run:

```powershell
pnpm exec vitest run src/lib/auth/credentials.test.ts
```

Expected: FAIL because `src/lib/auth/credentials.ts` does not exist yet.

- [ ] **Step 4: Implement the credential helper**

Create `src/lib/auth/credentials.ts`:

```ts
export const INVITE_CODE = "1145141919810";
export const AUTH_EMAIL_DOMAIN = "dorigumi.local";

type ValidationResult = { ok: true } | { ok: false; message: string };

const USERNAME_PATTERN = /^[\p{Script=Han}A-Za-z0-9_-]+$/u;

export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

export function validateUsername(username: string): ValidationResult {
  const normalized = normalizeUsername(username);
  if (normalized.length < 3 || normalized.length > 24) {
    return { ok: false, message: "用户名需要 3 到 24 个字符" };
  }
  if (!USERNAME_PATTERN.test(normalized)) {
    return { ok: false, message: "用户名只能包含中文、英文、数字、下划线和短横线" };
  }
  return { ok: true };
}

export function validatePassword(password: string): ValidationResult {
  if (password.length < 8) return { ok: false, message: "密码至少需要 8 位" };
  return { ok: true };
}

export function isInviteCodeValid(inviteCode: string): boolean {
  return inviteCode.trim() === INVITE_CODE;
}

export function usernameToAuthEmail(username: string): string {
  return `${normalizeUsername(username)}@${AUTH_EMAIL_DOMAIN}`;
}
```

- [ ] **Step 5: Run the focused test to verify it passes**

Run:

```powershell
pnpm exec vitest run src/lib/auth/credentials.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

Run if `git --version` succeeds:

```powershell
git add package.json pnpm-lock.yaml src/lib/auth/credentials.ts src/lib/auth/credentials.test.ts
git commit -m "feat: add auth credential helpers"
```

---

### Task 2: Create Supabase Schema, RLS, Grants, And Verification SQL

**Files:**
- Create: generated Supabase migration file from `supabase migration new phase_2_auth_following_schema`

- [ ] **Step 1: Create the migration file through Supabase CLI**

Run:

```powershell
supabase migration new phase_2_auth_following_schema
```

Expected: the CLI prints a new SQL file under `supabase/migrations/`. Use that generated path for the next step.

If `supabase --help` is unavailable, apply the SQL through Supabase MCP during execution against project `lieattnufnvlzgpergiu`, and create the local migration file later with the CLI before committing schema history.

- [ ] **Step 2: Paste this SQL into the generated migration file**

Use exactly this SQL:

```sql
create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_username_length check (char_length(username) between 3 and 24),
  constraint profiles_username_format check (username ~ '^[[:alnum:]_一-龥-]+$')
);

create table if not exists public.followed_subjects (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id integer not null,
  status text not null,
  title text not null,
  original_title text,
  cover text,
  score numeric(4, 2),
  rank integer,
  heat integer,
  total_episodes integer,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint followed_subjects_user_subject_unique unique (user_id, subject_id),
  constraint followed_subjects_status_check check (status in ('watching', 'completed')),
  constraint followed_subjects_subject_id_positive check (subject_id > 0)
);

create table if not exists public.watched_episodes (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id integer not null,
  episode_id integer not null,
  episode_sort numeric,
  episode_title text,
  watched_at timestamptz not null default now(),
  constraint watched_episodes_user_subject_episode_unique unique (user_id, subject_id, episode_id),
  constraint watched_episodes_subject_id_positive check (subject_id > 0),
  constraint watched_episodes_episode_id_positive check (episode_id > 0)
);

create index if not exists followed_subjects_user_status_updated_idx
  on public.followed_subjects (user_id, status, updated_at desc);

create index if not exists followed_subjects_user_subject_idx
  on public.followed_subjects (user_id, subject_id);

create index if not exists watched_episodes_user_subject_idx
  on public.watched_episodes (user_id, subject_id);

create index if not exists watched_episodes_user_subject_episode_idx
  on public.watched_episodes (user_id, subject_id, episode_id);

alter table public.profiles enable row level security;
alter table public.followed_subjects enable row level security;
alter table public.watched_episodes enable row level security;

grant usage on schema public to authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.followed_subjects to authenticated;
grant select, insert, update, delete on public.watched_episodes to authenticated;
grant usage, select on sequence public.followed_subjects_id_seq to authenticated;
grant usage, select on sequence public.watched_episodes_id_seq to authenticated;

drop policy if exists "Users can view their own profile" on public.profiles;
create policy "Users can view their own profile"
  on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert their own profile" on public.profiles;
create policy "Users can insert their own profile"
  on public.profiles
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can view their followed subjects" on public.followed_subjects;
create policy "Users can view their followed subjects"
  on public.followed_subjects
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert their followed subjects" on public.followed_subjects;
create policy "Users can insert their followed subjects"
  on public.followed_subjects
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their followed subjects" on public.followed_subjects;
create policy "Users can update their followed subjects"
  on public.followed_subjects
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their followed subjects" on public.followed_subjects;
create policy "Users can delete their followed subjects"
  on public.followed_subjects
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can view their watched episodes" on public.watched_episodes;
create policy "Users can view their watched episodes"
  on public.watched_episodes
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert their watched episodes" on public.watched_episodes;
create policy "Users can insert their watched episodes"
  on public.watched_episodes
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their watched episodes" on public.watched_episodes;
create policy "Users can update their watched episodes"
  on public.watched_episodes
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their watched episodes" on public.watched_episodes;
create policy "Users can delete their watched episodes"
  on public.watched_episodes
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);
```

- [ ] **Step 3: Apply the migration**

Preferred local command if Supabase CLI is configured:

```powershell
supabase db push
```

Supabase MCP fallback during execution:

- Use project id `lieattnufnvlzgpergiu`.
- Use migration name `phase_2_auth_following_schema`.
- Apply the SQL above once.

Expected: tables, indexes, grants, and policies are created.

- [ ] **Step 4: Verify schema and RLS**

Run through Supabase SQL editor or MCP `execute_sql`:

```sql
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in ('profiles', 'followed_subjects', 'watched_episodes')
order by tablename;

select conname, contype
from pg_constraint
where conrelid in (
  'public.profiles'::regclass,
  'public.followed_subjects'::regclass,
  'public.watched_episodes'::regclass
)
order by conname;

select indexname
from pg_indexes
where schemaname = 'public'
  and tablename in ('followed_subjects', 'watched_episodes')
order by indexname;
```

Expected:

- All three tables return `rowsecurity = true`.
- Unique and check constraints are present.
- `followed_subjects_user_status_updated_idx`, `followed_subjects_user_subject_idx`, `watched_episodes_user_subject_idx`, and `watched_episodes_user_subject_episode_idx` are present.

- [ ] **Step 5: Commit**

Run if `git --version` succeeds:

```powershell
git add supabase/migrations
git commit -m "feat: add Supabase following schema"
```

---

### Task 3: Add Supabase Client Factory And Auth Service

**Files:**
- Create: `src/lib/supabase/client.ts`
- Create: `src/lib/auth/authService.test.ts`
- Create: `src/lib/auth/authService.ts`

- [ ] **Step 1: Write the failing auth service tests**

Create `src/lib/auth/authService.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loginWithUsername, registerWithUsername, resetPasswordWithInvite } from "./authService";

function createMockClient() {
  const insert = vi.fn(async () => ({ error: null }));
  const from = vi.fn(() => ({ insert }));
  const signInWithPassword = vi.fn(async () => ({ data: { user: { id: "user-1" } }, error: null }));
  const signUp = vi.fn(async () => ({ data: { user: { id: "user-1" } }, error: null }));

  return {
    client: {
      auth: { signInWithPassword, signUp },
      from
    },
    calls: { from, insert, signInWithPassword, signUp }
  };
}

describe("authService", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ data: { ok: true } }), { status: 200 }))
    );
  });

  it("logs in with the internal username email", async () => {
    const { client, calls } = createMockClient();

    await loginWithUsername(client as never, { username: "Test_User", password: "12345678" });

    expect(calls.signInWithPassword).toHaveBeenCalledWith({
      email: "test_user@dorigumi.local",
      password: "12345678"
    });
  });

  it("registers with Supabase Auth and creates a profile", async () => {
    const { client, calls } = createMockClient();

    await registerWithUsername(client as never, {
      username: "芙莉莲_01",
      password: "12345678",
      confirmPassword: "12345678",
      inviteCode: "1145141919810"
    });

    expect(calls.signUp).toHaveBeenCalledWith({
      email: "芙莉莲_01@dorigumi.local",
      password: "12345678"
    });
    expect(calls.from).toHaveBeenCalledWith("profiles");
    expect(calls.insert).toHaveBeenCalledWith({ user_id: "user-1", username: "芙莉莲_01" });
  });

  it("rejects registration before calling Supabase when invite code or passwords are invalid", async () => {
    const { client, calls } = createMockClient();

    await expect(
      registerWithUsername(client as never, {
        username: "demo",
        password: "12345678",
        confirmPassword: "87654321",
        inviteCode: "wrong"
      })
    ).rejects.toThrow("两次输入的密码不一致");

    expect(calls.signUp).not.toHaveBeenCalled();
  });

  it("calls the server reset endpoint without exposing service role details", async () => {
    await resetPasswordWithInvite({
      username: "Demo",
      inviteCode: "1145141919810",
      password: "12345678",
      confirmPassword: "12345678"
    });

    expect(fetch).toHaveBeenCalledWith(
      "/api/auth/reset-password",
      expect.objectContaining({
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username: "demo", inviteCode: "1145141919810", password: "12345678" })
      })
    );
  });
});
```

- [ ] **Step 2: Run the focused test to verify it fails**

Run:

```powershell
pnpm exec vitest run src/lib/auth/authService.test.ts
```

Expected: FAIL because `authService.ts` does not exist.

- [ ] **Step 3: Add the browser Supabase client factory**

Create `src/lib/supabase/client.ts`:

```ts
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

type StorageLike = {
  getItem(key: string): string | null | Promise<string | null>;
  setItem(key: string, value: string): void | Promise<void>;
  removeItem(key: string): void | Promise<void>;
};

class MemoryStorage implements StorageLike {
  private values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}

export type AppSupabaseClient = SupabaseClient;

export function getSupabaseEnv() {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

  if (!url || !anonKey) {
    throw new Error("Supabase 环境变量未配置");
  }

  return { url, anonKey };
}

export function createBrowserSupabaseClient(persistSession: boolean): AppSupabaseClient {
  const { url, anonKey } = getSupabaseEnv();

  return createClient(url, anonKey, {
    auth: {
      persistSession,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      storage: persistSession ? window.localStorage : new MemoryStorage()
    }
  });
}
```

- [ ] **Step 4: Implement auth service**

Create `src/lib/auth/authService.ts`:

```ts
import type { AppSupabaseClient } from "../supabase/client";
import {
  isInviteCodeValid,
  normalizeUsername,
  validatePassword,
  validateUsername,
  usernameToAuthEmail
} from "./credentials";

export type LoginInput = {
  username: string;
  password: string;
};

export type RegisterInput = {
  username: string;
  password: string;
  confirmPassword: string;
  inviteCode: string;
};

export type ResetPasswordInput = RegisterInput;

function assertUsername(username: string): string {
  const result = validateUsername(username);
  if (!result.ok) throw new Error(result.message);
  return normalizeUsername(username);
}

function assertPassword(password: string): void {
  const result = validatePassword(password);
  if (!result.ok) throw new Error(result.message);
}

export async function loginWithUsername(client: AppSupabaseClient, input: LoginInput) {
  const username = assertUsername(input.username);
  if (!input.password) throw new Error("请输入密码");

  const { data, error } = await client.auth.signInWithPassword({
    email: usernameToAuthEmail(username),
    password: input.password
  });

  if (error) throw new Error("用户名或密码不正确");
  return data;
}

export async function registerWithUsername(client: AppSupabaseClient, input: RegisterInput) {
  const username = assertUsername(input.username);
  assertPassword(input.password);
  if (input.password !== input.confirmPassword) throw new Error("两次输入的密码不一致");
  if (!isInviteCodeValid(input.inviteCode)) throw new Error("邀请码不正确");

  const { data, error } = await client.auth.signUp({
    email: usernameToAuthEmail(username),
    password: input.password
  });

  if (error || !data.user) throw new Error("注册失败，请稍后重试");

  const { error: profileError } = await client.from("profiles").insert({
    user_id: data.user.id,
    username
  });

  if (profileError) throw new Error("用户名已被使用");
  return data;
}

export async function resetPasswordWithInvite(input: ResetPasswordInput) {
  const username = assertUsername(input.username);
  assertPassword(input.password);
  if (input.password !== input.confirmPassword) throw new Error("两次输入的密码不一致");
  if (!isInviteCodeValid(input.inviteCode)) throw new Error("邀请码不正确");

  const response = await fetch("/api/auth/reset-password", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username, inviteCode: input.inviteCode.trim(), password: input.password })
  });

  if (!response.ok) throw new Error("重置失败，请检查信息后重试");
}
```

- [ ] **Step 5: Run focused tests**

Run:

```powershell
pnpm exec vitest run src/lib/auth/credentials.test.ts src/lib/auth/authService.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

Run if `git --version` succeeds:

```powershell
git add src/lib/supabase/client.ts src/lib/auth/authService.ts src/lib/auth/authService.test.ts
git commit -m "feat: add Supabase auth service"
```

---

### Task 4: Add AuthContext And App Provider Wiring

**Files:**
- Create: `src/contexts/AuthContext.tsx`
- Create: `src/contexts/AuthContext.test.tsx`
- Modify: `src/main.tsx`

- [ ] **Step 1: Write the failing AuthContext tests**

Create `src/contexts/AuthContext.test.tsx`:

```tsx
import "@testing-library/jest-dom/vitest";
import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "./AuthContext";

const { signOut, getSession, getUser, onAuthStateChange } = vi.hoisted(() => ({
  signOut: vi.fn(async () => ({ error: null })),
  getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
  getUser: vi.fn(async () => ({ data: { user: null }, error: null })),
  onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } }))
}));

vi.mock("../lib/supabase/client", () => ({
  createBrowserSupabaseClient: vi.fn(() => ({
    auth: { getSession, getUser, onAuthStateChange, signOut },
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          maybeSingle: vi.fn(async () => ({ data: null, error: null }))
        }))
      }))
    }))
  }))
}));

function Probe() {
  const auth = useAuth();
  return (
    <div>
      <p>{auth.status}</p>
      <button type="button" onClick={() => void auth.signOut()}>
        退出
      </button>
    </div>
  );
}

describe("AuthContext", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("initializes to anonymous when there is no Supabase session", async () => {
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );

    expect(await screen.findByText("anonymous")).toBeInTheDocument();
  });

  it("exposes sign out", async () => {
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );

    await screen.findByText("anonymous");
    await act(async () => {
      screen.getByRole("button", { name: "退出" }).click();
    });

    expect(signOut).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run the focused test to verify it fails**

Run:

```powershell
pnpm exec vitest run src/contexts/AuthContext.test.tsx
```

Expected: FAIL because `AuthContext.tsx` does not exist.

- [ ] **Step 3: Implement AuthContext**

Create `src/contexts/AuthContext.tsx`:

```tsx
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import { loginWithUsername, registerWithUsername, resetPasswordWithInvite, type RegisterInput } from "../lib/auth/authService";
import { createBrowserSupabaseClient, type AppSupabaseClient } from "../lib/supabase/client";

export type Profile = {
  user_id: string;
  username: string;
};

type AuthStatus = "loading" | "authenticated" | "anonymous";

type AuthContextValue = {
  status: AuthStatus;
  user: User | null;
  profile: Profile | null;
  client: AppSupabaseClient;
  signIn: (input: { username: string; password: string; rememberMe: boolean }) => Promise<void>;
  register: (input: RegisterInput & { rememberMe?: boolean }) => Promise<void>;
  resetPassword: typeof resetPasswordWithInvite;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

async function loadProfile(client: AppSupabaseClient, userId: string): Promise<Profile | null> {
  const { data, error } = await client
    .from("profiles")
    .select("user_id, username")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) return null;
  return data as Profile | null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [client, setClient] = useState(() => createBrowserSupabaseClient(true));
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);

  const refreshProfile = useCallback(async () => {
    const { data } = await client.auth.getUser();
    const nextUser = data.user ?? null;
    setUser(nextUser);
    setProfile(nextUser ? await loadProfile(client, nextUser.id) : null);
    setStatus(nextUser ? "authenticated" : "anonymous");
  }, [client]);

  useEffect(() => {
    let active = true;
    async function initialize() {
      const { data } = await client.auth.getSession();
      if (!active) return;
      const nextUser = data.session?.user ?? null;
      setUser(nextUser);
      setProfile(nextUser ? await loadProfile(client, nextUser.id) : null);
      setStatus(nextUser ? "authenticated" : "anonymous");
    }

    void initialize();
    const { data } = client.auth.onAuthStateChange((_event, session) => {
      const nextUser = session?.user ?? null;
      setUser(nextUser);
      if (!nextUser) {
        setProfile(null);
        setStatus("anonymous");
        return;
      }
      void loadProfile(client, nextUser.id).then((nextProfile) => {
        setProfile(nextProfile);
        setStatus("authenticated");
      });
    });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [client]);

  const signIn = useCallback(async (input: { username: string; password: string; rememberMe: boolean }) => {
    const nextClient = createBrowserSupabaseClient(input.rememberMe);
    await loginWithUsername(nextClient, input);
    setClient(nextClient);
  }, []);

  const register = useCallback(async (input: RegisterInput & { rememberMe?: boolean }) => {
    const nextClient = createBrowserSupabaseClient(input.rememberMe ?? true);
    await registerWithUsername(nextClient, input);
    setClient(nextClient);
  }, []);

  const signOut = useCallback(async () => {
    await client.auth.signOut();
    setUser(null);
    setProfile(null);
    setStatus("anonymous");
  }, [client]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      profile,
      client,
      signIn,
      register,
      resetPassword: resetPasswordWithInvite,
      signOut,
      refreshProfile
    }),
    [client, profile, refreshProfile, register, signIn, signOut, status, user]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
```

- [ ] **Step 4: Wire the provider into the app root**

Modify `src/main.tsx`:

```tsx
import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { AuthProvider } from "./contexts/AuthContext";
import "./styles/global.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
);
```

- [ ] **Step 5: Run focused tests**

Run:

```powershell
pnpm exec vitest run src/contexts/AuthContext.test.tsx
```

Expected: PASS.

- [ ] **Step 6: Commit**

Run if `git --version` succeeds:

```powershell
git add src/contexts/AuthContext.tsx src/contexts/AuthContext.test.tsx src/main.tsx
git commit -m "feat: add auth context"
```

---

### Task 5: Build The User Account Page

**Files:**
- Create: `src/pages/UserPage.test.tsx`
- Create: `src/pages/UserPage.tsx`
- Modify: `src/App.tsx`
- Modify: `src/components/AppShell.tsx`

- [ ] **Step 1: Write failing UserPage component tests**

Create `src/pages/UserPage.test.tsx`:

```tsx
import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UserPage } from "./UserPage";

const { auth } = vi.hoisted(() => ({
  auth: {
    status: "anonymous",
    profile: null as null | { username: string },
    signIn: vi.fn(async () => undefined),
    register: vi.fn(async () => undefined),
    resetPassword: vi.fn(async () => undefined),
    signOut: vi.fn(async () => undefined)
  }
}));

vi.mock("../contexts/AuthContext", () => ({
  useAuth: () => auth
}));

function renderUserPage() {
  render(
    <MemoryRouter initialEntries={["/user"]}>
      <Routes>
        <Route path="/user" element={<UserPage />} />
      </Routes>
    </MemoryRouter>
  );
}

describe("UserPage", () => {
  beforeEach(() => {
    auth.status = "anonymous";
    auth.profile = null;
    vi.clearAllMocks();
  });

  it("logs in with username, password, and remember me", async () => {
    renderUserPage();

    fireEvent.change(screen.getByLabelText("用户名"), { target: { value: "demo" } });
    fireEvent.change(screen.getByLabelText("密码"), { target: { value: "12345678" } });
    fireEvent.click(screen.getByLabelText("记住我"));
    fireEvent.click(screen.getByRole("button", { name: "登录" }));

    await waitFor(() => {
      expect(auth.signIn).toHaveBeenCalledWith({ username: "demo", password: "12345678", rememberMe: true });
    });
  });

  it("prevents registration when passwords do not match", async () => {
    renderUserPage();

    fireEvent.click(screen.getByRole("button", { name: "注册账号" }));
    fireEvent.change(screen.getByLabelText("用户名"), { target: { value: "demo" } });
    fireEvent.change(screen.getByLabelText("密码"), { target: { value: "12345678" } });
    fireEvent.change(screen.getByLabelText("确认密码"), { target: { value: "87654321" } });
    fireEvent.change(screen.getByLabelText("邀请码"), { target: { value: "1145141919810" } });
    fireEvent.click(screen.getByRole("button", { name: "注册" }));

    expect(await screen.findByText("两次输入的密码不一致")).toBeInTheDocument();
    expect(auth.register).not.toHaveBeenCalled();
  });

  it("submits password reset from the reset tab", async () => {
    renderUserPage();

    fireEvent.click(screen.getByRole("button", { name: "忘记密码" }));
    fireEvent.change(screen.getByLabelText("用户名"), { target: { value: "demo" } });
    fireEvent.change(screen.getByLabelText("邀请码"), { target: { value: "1145141919810" } });
    fireEvent.change(screen.getByLabelText("新密码"), { target: { value: "12345678" } });
    fireEvent.change(screen.getByLabelText("确认新密码"), { target: { value: "12345678" } });
    fireEvent.click(screen.getByRole("button", { name: "重置密码" }));

    await waitFor(() => {
      expect(auth.resetPassword).toHaveBeenCalled();
    });
  });
});
```

- [ ] **Step 2: Run focused test to verify it fails**

Run:

```powershell
pnpm exec vitest run src/pages/UserPage.test.tsx
```

Expected: FAIL because `UserPage.tsx` does not exist.

- [ ] **Step 3: Implement `UserPage.tsx`**

Create `src/pages/UserPage.tsx` with these key behaviors:

```tsx
import { FormEvent, useState } from "react";
import { useAuth } from "../contexts/AuthContext";
import { isInviteCodeValid, validatePassword } from "../lib/auth/credentials";

type Tab = "login" | "register" | "reset";

function Field({
  id,
  label,
  type = "text",
  value,
  onChange
}: {
  id: string;
  label: string;
  type?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="form-field" htmlFor={id}>
      <span>{label}</span>
      <input id={id} type={type} value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

export function UserPage() {
  const auth = useAuth();
  const [tab, setTab] = useState<Tab>("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setMessage("");
    setSubmitting(true);
    try {
      if (tab === "login") {
        await auth.signIn({ username, password, rememberMe });
        setMessage("登录成功");
      } else if (tab === "register") {
        if (password !== confirmPassword) throw new Error("两次输入的密码不一致");
        const passwordResult = validatePassword(password);
        if (!passwordResult.ok) throw new Error(passwordResult.message);
        if (!isInviteCodeValid(inviteCode)) throw new Error("邀请码不正确");
        await auth.register({ username, password, confirmPassword, inviteCode, rememberMe: true });
        setMessage("注册成功");
      } else {
        if (password !== confirmPassword) throw new Error("两次输入的密码不一致");
        await auth.resetPassword({ username, password, confirmPassword, inviteCode });
        setMessage("密码已重置，请登录");
        setTab("login");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "操作失败，请重试");
    } finally {
      setSubmitting(false);
    }
  }

  if (auth.status === "authenticated") {
    return (
      <main className="page-stack account-page">
        <header className="page-heading">
          <h1>用户</h1>
          <p>{auth.profile?.username ? `当前登录：${auth.profile.username}` : "已登录"}</p>
        </header>
        <button type="button" className="primary-action" onClick={() => void auth.signOut()}>
          退出登录
        </button>
      </main>
    );
  }

  return (
    <main className="page-stack account-page">
      <header className="page-heading">
        <h1>用户</h1>
        <p>登录后同步追番和已看集数</p>
      </header>
      <div className="account-tabs" role="tablist" aria-label="账号操作">
        <button type="button" className={tab === "login" ? "active" : ""} onClick={() => setTab("login")}>
          登录
        </button>
        <button type="button" className={tab === "register" ? "active" : ""} onClick={() => setTab("register")}>
          注册账号
        </button>
        <button type="button" className={tab === "reset" ? "active" : ""} onClick={() => setTab("reset")}>
          忘记密码
        </button>
      </div>
      <form className="account-form" onSubmit={submit}>
        <Field id={`${tab}-username`} label="用户名" value={username} onChange={setUsername} />
        <Field id={`${tab}-password`} label={tab === "reset" ? "新密码" : "密码"} type="password" value={password} onChange={setPassword} />
        {tab !== "login" ? (
          <Field
            id={`${tab}-confirm-password`}
            label={tab === "reset" ? "确认新密码" : "确认密码"}
            type="password"
            value={confirmPassword}
            onChange={setConfirmPassword}
          />
        ) : null}
        {tab !== "login" ? <Field id={`${tab}-invite-code`} label="邀请码" value={inviteCode} onChange={setInviteCode} /> : null}
        {tab === "login" ? (
          <label className="check-row">
            <input type="checkbox" checked={rememberMe} onChange={(event) => setRememberMe(event.target.checked)} />
            <span>记住我</span>
          </label>
        ) : null}
        {message ? <p className="form-message">{message}</p> : null}
        <button type="submit" className="primary-action" disabled={submitting}>
          {tab === "login" ? "登录" : tab === "register" ? "注册" : "重置密码"}
        </button>
      </form>
    </main>
  );
}
```

- [ ] **Step 4: Wire routes and user button state**

Modify `src/App.tsx`:

- Import `UserPage`.
- Replace `/user` route element with `<UserPage />`.
- Keep `/following` as is until Task 7.

Modify `src/components/AppShell.tsx`:

- Read `useAuth`.
- If authenticated, add `active` class or `aria-label="用户已登录"` to the user icon button.
- Keep navigation target `/user`.

- [ ] **Step 5: Run focused tests**

Run:

```powershell
pnpm exec vitest run src/pages/UserPage.test.tsx
```

Expected: PASS.

- [ ] **Step 6: Commit**

Run if `git --version` succeeds:

```powershell
git add src/pages/UserPage.tsx src/pages/UserPage.test.tsx src/App.tsx src/components/AppShell.tsx
git commit -m "feat: add account page"
```

---

### Task 6: Add Following Service

**Files:**
- Create: `src/lib/following/followingService.test.ts`
- Create: `src/lib/following/followingService.ts`

- [ ] **Step 1: Write failing following service tests**

Create `src/lib/following/followingService.test.ts`:

```ts
import { describe, expect, it, vi } from "vitest";
import type { AnimeDetail } from "../../types/anime";
import {
  cancelFollowedSubject,
  getFollowedSubjects,
  getSubjectUserState,
  markEpisodeWatched,
  saveFollowedSubject,
  unmarkEpisodeWatched
} from "./followingService";

function subjectFixture(): AnimeDetail {
  return {
    id: 42,
    title: "测试番剧",
    originalTitle: "Test Anime",
    cover: "cover.jpg",
    score: 8.4,
    rank: 12,
    heat: 100,
    tags: [],
    totalEpisodes: 12,
    episodes: [{ id: 7, sort: 1, name: "Episode 1", nameCn: "第一集" }],
    characters: []
  };
}

describe("followingService", () => {
  it("upserts a followed subject snapshot with status", async () => {
    const upsert = vi.fn(async () => ({ error: null }));
    const from = vi.fn(() => ({ upsert }));
    const client = { from } as never;

    await saveFollowedSubject(client, "user-1", subjectFixture(), "watching");

    expect(from).toHaveBeenCalledWith("followed_subjects");
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "user-1",
        subject_id: 42,
        status: "watching",
        title: "测试番剧",
        total_episodes: 12
      }),
      { onConflict: "user_id,subject_id" }
    );
  });

  it("deletes followed subject without touching watched episodes", async () => {
    const eqSubject = vi.fn(async () => ({ error: null }));
    const eqUser = vi.fn(() => ({ eq: eqSubject }));
    const del = vi.fn(() => ({ eq: eqUser }));
    const from = vi.fn(() => ({ delete: del }));
    const client = { from } as never;

    await cancelFollowedSubject(client, "user-1", 42);

    expect(from).toHaveBeenCalledWith("followed_subjects");
    expect(del).toHaveBeenCalled();
    expect(eqUser).toHaveBeenCalledWith("user_id", "user-1");
    expect(eqSubject).toHaveBeenCalledWith("subject_id", 42);
  });

  it("marks and unmarks watched episodes", async () => {
    const upsert = vi.fn(async () => ({ error: null }));
    const eqEpisode = vi.fn(async () => ({ error: null }));
    const eqSubject = vi.fn(() => ({ eq: eqEpisode }));
    const eqUser = vi.fn(() => ({ eq: eqSubject }));
    const del = vi.fn(() => ({ eq: eqUser }));
    const from = vi.fn((table: string) => (table === "watched_episodes" ? { upsert, delete: del } : {}));
    const client = { from } as never;

    await markEpisodeWatched(client, "user-1", 42, { id: 7, sort: 1, name: "Episode 1", nameCn: "第一集" });
    await unmarkEpisodeWatched(client, "user-1", 42, 7);

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: "user-1", subject_id: 42, episode_id: 7, episode_title: "第一集" }),
      { onConflict: "user_id,subject_id,episode_id" }
    );
    expect(eqEpisode).toHaveBeenCalledWith("episode_id", 7);
  });

  it("loads following list by status and subject user state", async () => {
    const order = vi.fn(async () => ({ data: [], error: null }));
    const eqStatus = vi.fn(() => ({ order }));
    const eqUser = vi.fn(() => ({ eq: eqStatus }));
    const select = vi.fn(() => ({ eq: eqUser }));
    const from = vi.fn(() => ({ select }));
    const client = { from } as never;

    await getFollowedSubjects(client, "user-1", "completed");

    expect(from).toHaveBeenCalledWith("followed_subjects");
    expect(eqUser).toHaveBeenCalledWith("user_id", "user-1");
    expect(eqStatus).toHaveBeenCalledWith("status", "completed");

    const maybeSingle = vi.fn(async () => ({ data: null, error: null }));
    const watchedEqSubject = vi.fn(async () => ({ data: [], error: null }));
    const watchedEqUser = vi.fn(() => ({ eq: watchedEqSubject }));
    const followedEqSubject = vi.fn(() => ({ maybeSingle }));
    const followedEqUser = vi.fn(() => ({ eq: followedEqSubject }));
    const stateFrom = vi.fn((table: string) => ({
      select: vi.fn(() => ({
        eq: table === "followed_subjects" ? followedEqUser : watchedEqUser
      }))
    }));

    const state = await getSubjectUserState({ from: stateFrom } as never, "user-1", 42);

    expect(state.follow).toBeNull();
    expect(state.watchedEpisodeIds).toEqual(new Set());
  });
});
```

- [ ] **Step 2: Run focused test to verify it fails**

Run:

```powershell
pnpm exec vitest run src/lib/following/followingService.test.ts
```

Expected: FAIL because `followingService.ts` does not exist.

- [ ] **Step 3: Implement following service**

Create `src/lib/following/followingService.ts`:

```ts
import type { AppSupabaseClient } from "../supabase/client";
import type { AnimeDetail, Episode } from "../../types/anime";

export type FollowStatus = "watching" | "completed";

export type FollowedSubject = {
  id: number;
  user_id: string;
  subject_id: number;
  status: FollowStatus;
  title: string;
  original_title: string | null;
  cover: string | null;
  score: number | null;
  rank: number | null;
  heat: number | null;
  total_episodes: number | null;
  updated_at: string;
  created_at: string;
};

export type SubjectUserState = {
  follow: FollowedSubject | null;
  watchedEpisodeIds: Set<number>;
};

function throwIfError(error: unknown, message: string): void {
  if (error) throw new Error(message);
}

export async function saveFollowedSubject(
  client: AppSupabaseClient,
  userId: string,
  anime: AnimeDetail,
  status: FollowStatus
): Promise<void> {
  const { error } = await client.from("followed_subjects").upsert(
    {
      user_id: userId,
      subject_id: anime.id,
      status,
      title: anime.title,
      original_title: anime.originalTitle || null,
      cover: anime.cover || null,
      score: anime.score ?? null,
      rank: anime.rank ?? null,
      heat: anime.heat ?? null,
      total_episodes: anime.totalEpisodes ?? anime.episodes.length ?? null,
      updated_at: new Date().toISOString()
    },
    { onConflict: "user_id,subject_id" }
  );
  throwIfError(error, "追番状态保存失败，请重试");
}

export async function cancelFollowedSubject(client: AppSupabaseClient, userId: string, subjectId: number): Promise<void> {
  const { error } = await client.from("followed_subjects").delete().eq("user_id", userId).eq("subject_id", subjectId);
  throwIfError(error, "追番状态保存失败，请重试");
}

export async function getFollowedSubjects(
  client: AppSupabaseClient,
  userId: string,
  status: FollowStatus
): Promise<FollowedSubject[]> {
  const { data, error } = await client
    .from("followed_subjects")
    .select("*")
    .eq("user_id", userId)
    .eq("status", status)
    .order("updated_at", { ascending: false });
  throwIfError(error, "追番列表加载失败，请重试");
  return (data ?? []) as FollowedSubject[];
}

export async function getSubjectUserState(
  client: AppSupabaseClient,
  userId: string,
  subjectId: number
): Promise<SubjectUserState> {
  const [{ data: follow, error: followError }, { data: watchedRows, error: watchedError }] = await Promise.all([
    client.from("followed_subjects").select("*").eq("user_id", userId).eq("subject_id", subjectId).maybeSingle(),
    client.from("watched_episodes").select("episode_id").eq("user_id", userId).eq("subject_id", subjectId)
  ]);

  throwIfError(followError, "追番状态加载失败，请重试");
  throwIfError(watchedError, "已看状态加载失败，请重试");

  return {
    follow: (follow as FollowedSubject | null) ?? null,
    watchedEpisodeIds: new Set((watchedRows ?? []).map((row: { episode_id: number }) => row.episode_id))
  };
}

export async function markEpisodeWatched(
  client: AppSupabaseClient,
  userId: string,
  subjectId: number,
  episode: Episode
): Promise<void> {
  const { error } = await client.from("watched_episodes").upsert(
    {
      user_id: userId,
      subject_id: subjectId,
      episode_id: episode.id,
      episode_sort: episode.sort,
      episode_title: episode.nameCn || episode.name || null,
      watched_at: new Date().toISOString()
    },
    { onConflict: "user_id,subject_id,episode_id" }
  );
  throwIfError(error, "已看状态保存失败，请重试");
}

export async function unmarkEpisodeWatched(
  client: AppSupabaseClient,
  userId: string,
  subjectId: number,
  episodeId: number
): Promise<void> {
  const { error } = await client
    .from("watched_episodes")
    .delete()
    .eq("user_id", userId)
    .eq("subject_id", subjectId)
    .eq("episode_id", episodeId);
  throwIfError(error, "已看状态保存失败，请重试");
}
```

- [ ] **Step 4: Run focused tests**

Run:

```powershell
pnpm exec vitest run src/lib/following/followingService.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

Run if `git --version` succeeds:

```powershell
git add src/lib/following/followingService.ts src/lib/following/followingService.test.ts
git commit -m "feat: add following data service"
```

---

### Task 7: Build Following Page With 追番 And 已看完 Tabs

**Files:**
- Create: `src/pages/FollowingPage.test.tsx`
- Create: `src/pages/FollowingPage.tsx`
- Modify: `src/App.tsx`

- [ ] **Step 1: Write failing FollowingPage tests**

Create `src/pages/FollowingPage.test.tsx`:

```tsx
import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getFollowedSubjects } from "../lib/following/followingService";
import { FollowingPage } from "./FollowingPage";

const { auth } = vi.hoisted(() => ({
  auth: {
    status: "anonymous",
    user: null as null | { id: string },
    client: {}
  }
}));

vi.mock("../contexts/AuthContext", () => ({
  useAuth: () => auth
}));

vi.mock("../lib/following/followingService", () => ({
  getFollowedSubjects: vi.fn()
}));

const getFollowedSubjectsMock = vi.mocked(getFollowedSubjects);

describe("FollowingPage", () => {
  beforeEach(() => {
    auth.status = "anonymous";
    auth.user = null;
    getFollowedSubjectsMock.mockReset();
  });

  it("asks anonymous users to log in", () => {
    render(
      <MemoryRouter>
        <FollowingPage />
      </MemoryRouter>
    );

    expect(screen.getByText("登录后可以同步追番和已看集数")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "去登录" })).toHaveAttribute("href", "/user");
  });

  it("loads watching subjects by default and completed subjects after tab switch", async () => {
    auth.status = "authenticated";
    auth.user = { id: "user-1" };
    getFollowedSubjectsMock
      .mockResolvedValueOnce([
        {
          id: 1,
          user_id: "user-1",
          subject_id: 42,
          status: "watching",
          title: "在看番剧",
          original_title: "Watching",
          cover: "",
          score: 8,
          rank: null,
          heat: null,
          total_episodes: 12,
          updated_at: "",
          created_at: ""
        }
      ])
      .mockResolvedValueOnce([
        {
          id: 2,
          user_id: "user-1",
          subject_id: 43,
          status: "completed",
          title: "已看完番剧",
          original_title: "Completed",
          cover: "",
          score: 9,
          rank: null,
          heat: null,
          total_episodes: 12,
          updated_at: "",
          created_at: ""
        }
      ]);

    render(
      <MemoryRouter>
        <FollowingPage />
      </MemoryRouter>
    );

    expect(await screen.findByText("在看番剧")).toBeInTheDocument();
    expect(getFollowedSubjectsMock).toHaveBeenCalledWith(auth.client, "user-1", "watching");

    fireEvent.click(screen.getByRole("button", { name: "已看完" }));

    expect(await screen.findByText("已看完番剧")).toBeInTheDocument();
    expect(getFollowedSubjectsMock).toHaveBeenCalledWith(auth.client, "user-1", "completed");
  });
});
```

- [ ] **Step 2: Run focused test to verify it fails**

Run:

```powershell
pnpm exec vitest run src/pages/FollowingPage.test.tsx
```

Expected: FAIL because `FollowingPage.tsx` does not exist.

- [ ] **Step 3: Implement FollowingPage**

Create `src/pages/FollowingPage.tsx`:

```tsx
import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { StateBlock } from "../components/StateBlock";
import { useAuth } from "../contexts/AuthContext";
import { getFollowedSubjects, type FollowStatus, type FollowedSubject } from "../lib/following/followingService";

function toCardAnime(item: FollowedSubject) {
  return {
    id: item.subject_id,
    title: item.title,
    originalTitle: item.original_title ?? item.title,
    cover: item.cover ?? "",
    score: item.score ?? undefined,
    rank: item.rank ?? undefined,
    heat: item.heat ?? undefined,
    tags: []
  };
}

export function FollowingPage() {
  const auth = useAuth();
  const location = useLocation();
  const [status, setStatus] = useState<FollowStatus>("watching");
  const [items, setItems] = useState<FollowedSubject[]>([]);
  const [loadState, setLoadState] = useState<"idle" | "loading" | "success" | "error">("idle");

  useEffect(() => {
    if (auth.status !== "authenticated" || !auth.user) return;
    let active = true;
    setLoadState("loading");
    getFollowedSubjects(auth.client, auth.user.id, status)
      .then((nextItems) => {
        if (!active) return;
        setItems(nextItems);
        setLoadState("success");
      })
      .catch(() => {
        if (active) setLoadState("error");
      });
    return () => {
      active = false;
    };
  }, [auth.client, auth.status, auth.user, status]);

  if (auth.status !== "authenticated") {
    return (
      <main className="page-stack">
        <StateBlock title="请先登录" detail="登录后可以同步追番和已看集数" />
        <Link className="primary-action center-action" to="/user">
          去登录
        </Link>
      </main>
    );
  }

  return (
    <main className="page-stack">
      <header className="page-heading">
        <h1>追番</h1>
        <p>同步你的追番和已看完列表</p>
      </header>
      <div className="status-tabs" role="tablist" aria-label="追番状态">
        <button type="button" className={status === "watching" ? "active" : ""} onClick={() => setStatus("watching")}>
          追番
        </button>
        <button type="button" className={status === "completed" ? "active" : ""} onClick={() => setStatus("completed")}>
          已看完
        </button>
      </div>
      {loadState === "loading" ? <StateBlock title="加载中" detail="正在读取追番列表" /> : null}
      {loadState === "error" ? <StateBlock title="加载失败，请重试" /> : null}
      {loadState === "success" && items.length === 0 ? <StateBlock title={status === "watching" ? "暂无追番" : "暂无已看完"} /> : null}
      {items.length ? (
        <section className="anime-grid">
          {items.map((item) => {
            const anime = toCardAnime(item);
            return (
              <Link
                className="anime-card"
                to={`/subject/${anime.id}`}
                state={{ backgroundLocation: location }}
                key={item.id}
                aria-label={`查看${anime.title}`}
              >
                <div className="anime-card__cover">
                  {anime.cover ? <img src={anime.cover} alt={anime.title} loading="lazy" /> : <span>暂无封面</span>}
                </div>
                <strong>{anime.title}</strong>
                <div className="anime-card__meta">
                  <span>评分 {anime.score != null ? anime.score.toFixed(1) : "暂无"}</span>
                  <span>{item.total_episodes ? `共 ${item.total_episodes} 集` : "集数未知"}</span>
                </div>
              </Link>
            );
          })}
        </section>
      ) : null}
    </main>
  );
}
```

- [ ] **Step 4: Wire `/following` route**

Modify `src/App.tsx`:

- Import `FollowingPage`.
- Replace `<ComingSoonPage kind="following" />` with `<FollowingPage />`.
- Keep `ComingSoonPage` only if `/user` no longer uses it and another route still needs it; remove unused imports caused by the change.

- [ ] **Step 5: Run focused test**

Run:

```powershell
pnpm exec vitest run src/pages/FollowingPage.test.tsx
```

Expected: PASS.

- [ ] **Step 6: Commit**

Run if `git --version` succeeds:

```powershell
git add src/pages/FollowingPage.tsx src/pages/FollowingPage.test.tsx src/App.tsx
git commit -m "feat: add following page"
```

---

### Task 8: Integrate Follow Status And Episode Action Sheets Into SubjectPage

**Files:**
- Modify: `src/pages/SubjectPage.test.tsx`
- Modify: `src/pages/SubjectPage.tsx`

- [ ] **Step 1: Extend SubjectPage tests**

Modify `src/pages/SubjectPage.test.tsx`:

- Update the `vi.mock("../api/client")` block to keep `getSubject`.
- Add mocks:

```ts
vi.mock("../contexts/AuthContext", () => ({
  useAuth: () => ({
    status: "authenticated",
    user: { id: "user-1" },
    client: {},
  })
}));

vi.mock("../lib/following/followingService", () => ({
  cancelFollowedSubject: vi.fn(async () => undefined),
  getSubjectUserState: vi.fn(async () => ({ follow: null, watchedEpisodeIds: new Set([1]) })),
  markEpisodeWatched: vi.fn(async () => undefined),
  saveFollowedSubject: vi.fn(async () => undefined),
  unmarkEpisodeWatched: vi.fn(async () => undefined)
}));
```

Add tests:

```tsx
it("highlights watched episodes and opens an action sheet instead of navigating immediately", async () => {
  getSubjectMock.mockResolvedValue(subjectFixture());

  render(
    <MemoryRouter initialEntries={["/subject/42"]}>
      <Routes>
        <Route path="/subject/:id" element={<SubjectPage />} />
        <Route path="/watch/:subjectId/:episodeId" element={<p>播放页</p>} />
      </Routes>
    </MemoryRouter>
  );

  expect(await screen.findByText("测试番剧")).toBeInTheDocument();
  const firstEpisode = screen.getByRole("button", { name: /第一集/ });
  expect(firstEpisode).toHaveClass("watched");

  fireEvent.click(firstEpisode);

  expect(screen.getByText("第 1 集")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "取消看过" })).toBeInTheDocument();
  expect(screen.queryByText("播放页")).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "开始观看" }));

  expect(screen.getByText("播放页")).toBeInTheDocument();
});

it("opens follow status actions from the subject page", async () => {
  getSubjectMock.mockResolvedValue(subjectFixture());

  render(
    <MemoryRouter initialEntries={["/subject/42"]}>
      <Routes>
        <Route path="/subject/:id" element={<SubjectPage />} />
      </Routes>
    </MemoryRouter>
  );

  expect(await screen.findByText("测试番剧")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "追番" }));

  expect(screen.getByText("设置追番状态")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "在看" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "看完" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "取消追番" })).toBeInTheDocument();
});
```

- [ ] **Step 2: Run focused tests to verify they fail**

Run:

```powershell
pnpm exec vitest run src/pages/SubjectPage.test.tsx
```

Expected: FAIL because current episode buttons are links and no follow/action sheet exists.

- [ ] **Step 3: Modify SubjectPage behavior**

In `src/pages/SubjectPage.tsx`:

- Import `useState`, `useEffect`, `useAuth`, and following service helpers.
- Replace episode `<Link>` with `<button>`.
- Load subject user state after anime loads when authenticated.
- Add selected follow panel and selected episode panel state.
- Add action handlers:
  - save `watching`
  - save `completed`
  - cancel follow
  - mark watched
  - unmark watched
  - navigate to watch page

Implementation shape:

```tsx
const auth = useAuth();
const [userState, setUserState] = useState<SubjectUserState>({ follow: null, watchedEpisodeIds: new Set() });
const [showFollowPanel, setShowFollowPanel] = useState(false);
const [selectedEpisode, setSelectedEpisode] = useState<Episode | null>(null);
const [statusMessage, setStatusMessage] = useState("");

useEffect(() => {
  if (state.status !== "success" || auth.status !== "authenticated" || !auth.user) {
    setUserState({ follow: null, watchedEpisodeIds: new Set() });
    return;
  }
  let active = true;
  getSubjectUserState(auth.client, auth.user.id, state.data.id)
    .then((nextState) => {
      if (active) setUserState(nextState);
    })
    .catch(() => {
      if (active) setStatusMessage("用户状态加载失败，请重试");
    });
  return () => {
    active = false;
  };
}, [auth.client, auth.status, auth.user, state.status === "success" ? state.data.id : null]);
```

Follow button label:

```ts
const followLabel =
  auth.status !== "authenticated"
    ? "登录后追番"
    : userState.follow?.status === "watching"
      ? "追番状态：在看"
      : userState.follow?.status === "completed"
        ? "追番状态：看完"
        : "追番";
```

Episode button:

```tsx
<button
  type="button"
  className={userState.watchedEpisodeIds.has(episode.id) ? "watched" : ""}
  onClick={() => setSelectedEpisode(episode)}
  key={episode.id}
>
  {episode.sort}. {episode.nameCn || episode.name || "未命名"}
</button>
```

Action sheet structure:

```tsx
{showFollowPanel ? (
  <div className="sheet-backdrop" role="presentation" onClick={() => setShowFollowPanel(false)}>
    <section className="bottom-sheet" role="dialog" aria-label="设置追番状态" onClick={(event) => event.stopPropagation()}>
      <h2>设置追番状态</h2>
      <button type="button" onClick={() => void changeFollowStatus("watching")}>在看</button>
      <button type="button" onClick={() => void changeFollowStatus("completed")}>看完</button>
      <button type="button" onClick={() => void cancelFollow()}>取消追番</button>
      <button type="button" onClick={() => setShowFollowPanel(false)}>关闭</button>
    </section>
  </div>
) : null}
```

Episode sheet:

```tsx
{selectedEpisode ? (
  <div className="sheet-backdrop" role="presentation" onClick={() => setSelectedEpisode(null)}>
    <section className="bottom-sheet" role="dialog" aria-label="集数操作" onClick={(event) => event.stopPropagation()}>
      <h2>第 {selectedEpisode.sort} 集</h2>
      <button type="button" onClick={() => void toggleWatched(selectedEpisode)}>
        {userState.watchedEpisodeIds.has(selectedEpisode.id) ? "取消看过" : "标记为看过"}
      </button>
      <button type="button" onClick={() => navigate(`/watch/${anime.id}/${selectedEpisode.id}`)}>开始观看</button>
      <button type="button" onClick={() => setSelectedEpisode(null)}>关闭</button>
    </section>
  </div>
) : null}
```

- [ ] **Step 4: Run SubjectPage tests**

Run:

```powershell
pnpm exec vitest run src/pages/SubjectPage.test.tsx
```

Expected: PASS.

- [ ] **Step 5: Commit**

Run if `git --version` succeeds:

```powershell
git add src/pages/SubjectPage.tsx src/pages/SubjectPage.test.tsx
git commit -m "feat: add subject follow and episode actions"
```

---

### Task 9: Add Password Reset Cloudflare Function

**Files:**
- Create: `functions/_lib/supabaseAdmin.ts`
- Create: `functions/api/auth/reset-password.test.ts`
- Create: `functions/api/auth/reset-password.ts`

- [ ] **Step 1: Write failing reset password Function tests**

Create `functions/api/auth/reset-password.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseAdmin } from "../../_lib/supabaseAdmin";
import { onRequestPost } from "./reset-password";

vi.mock("../../_lib/supabaseAdmin", () => ({
  createSupabaseAdmin: vi.fn()
}));

const createSupabaseAdminMock = vi.mocked(createSupabaseAdmin);

async function readBody(response: Response) {
  return (await response.json()) as { data?: unknown; error?: { message: string } };
}

function request(body: unknown) {
  return new Request("https://dorigumi.test/api/auth/reset-password", {
    method: "POST",
    body: JSON.stringify(body)
  });
}

describe("reset-password route", () => {
  beforeEach(() => {
    createSupabaseAdminMock.mockReset();
  });

  it("rejects invalid invite code before creating admin client", async () => {
    const response = await onRequestPost({
      request: request({ username: "demo", inviteCode: "wrong", password: "12345678" }),
      env: {}
    } as Parameters<typeof onRequestPost>[0]);
    const body = await readBody(response);

    expect(response.status).toBe(400);
    expect(body.error?.message).toBe("邀请码不正确");
    expect(createSupabaseAdminMock).not.toHaveBeenCalled();
  });

  it("rejects short passwords", async () => {
    const response = await onRequestPost({
      request: request({ username: "demo", inviteCode: "1145141919810", password: "1234567" }),
      env: {}
    } as Parameters<typeof onRequestPost>[0]);

    expect(response.status).toBe(400);
  });

  it("updates the Supabase Auth user by profile username", async () => {
    const updateUserById = vi.fn(async () => ({ error: null }));
    const maybeSingle = vi.fn(async () => ({ data: { user_id: "user-1" }, error: null }));
    const eq = vi.fn(() => ({ maybeSingle }));
    const select = vi.fn(() => ({ eq }));
    const from = vi.fn(() => ({ select }));

    createSupabaseAdminMock.mockReturnValue({
      from,
      auth: { admin: { updateUserById } }
    } as never);

    const response = await onRequestPost({
      request: request({ username: "Demo", inviteCode: "1145141919810", password: "12345678" }),
      env: { SUPABASE_URL: "https://example.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "secret" }
    } as Parameters<typeof onRequestPost>[0]);
    const body = await readBody(response);

    expect(response.status).toBe(200);
    expect(body.data).toEqual({ ok: true });
    expect(eq).toHaveBeenCalledWith("username", "demo");
    expect(updateUserById).toHaveBeenCalledWith("user-1", { password: "12345678" });
  });

  it("returns a generic failure for missing users", async () => {
    const maybeSingle = vi.fn(async () => ({ data: null, error: null }));
    const eq = vi.fn(() => ({ maybeSingle }));
    const select = vi.fn(() => ({ eq }));
    const from = vi.fn(() => ({ select }));

    createSupabaseAdminMock.mockReturnValue({
      from,
      auth: { admin: { updateUserById: vi.fn() } }
    } as never);

    const response = await onRequestPost({
      request: request({ username: "demo", inviteCode: "1145141919810", password: "12345678" }),
      env: { SUPABASE_URL: "https://example.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "secret" }
    } as Parameters<typeof onRequestPost>[0]);
    const body = await readBody(response);

    expect(response.status).toBe(400);
    expect(body.error?.message).toBe("重置失败，请检查信息后重试");
  });
});
```

- [ ] **Step 2: Run focused test to verify it fails**

Run:

```powershell
pnpm exec vitest run functions/api/auth/reset-password.test.ts
```

Expected: FAIL because route/helper files do not exist.

- [ ] **Step 3: Implement service-role helper**

Create `functions/_lib/supabaseAdmin.ts`:

```ts
import { createClient } from "@supabase/supabase-js";

export type SupabaseAdminEnv = {
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
};

export function createSupabaseAdmin(env: SupabaseAdminEnv) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("Supabase service role 环境变量未配置");
  }

  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false
    }
  });
}
```

- [ ] **Step 4: Implement reset route**

Create `functions/api/auth/reset-password.ts`:

```ts
import { apiError, json, noStoreHeaders } from "../../_lib/http";
import { createSupabaseAdmin, type SupabaseAdminEnv } from "../../_lib/supabaseAdmin";
import { isInviteCodeValid, normalizeUsername, validatePassword, validateUsername } from "../../../src/lib/auth/credentials";

type ResetPasswordBody = {
  username?: unknown;
  inviteCode?: unknown;
  password?: unknown;
};

const genericResetError = "重置失败，请检查信息后重试";

export const onRequestPost: PagesFunction<SupabaseAdminEnv> = async ({ request, env }) => {
  let body: ResetPasswordBody;
  try {
    body = (await request.json()) as ResetPasswordBody;
  } catch {
    return apiError("请求格式不正确", 400);
  }

  const username = typeof body.username === "string" ? body.username : "";
  const inviteCode = typeof body.inviteCode === "string" ? body.inviteCode : "";
  const password = typeof body.password === "string" ? body.password : "";

  const usernameResult = validateUsername(username);
  if (!usernameResult.ok) return apiError(usernameResult.message, 400);
  if (!isInviteCodeValid(inviteCode)) return apiError("邀请码不正确", 400);
  const passwordResult = validatePassword(password);
  if (!passwordResult.ok) return apiError(passwordResult.message, 400);

  try {
    const admin = createSupabaseAdmin(env);
    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("user_id")
      .eq("username", normalizeUsername(username))
      .maybeSingle();

    if (profileError || !profile?.user_id) return apiError(genericResetError, 400);

    const { error: updateError } = await admin.auth.admin.updateUserById(profile.user_id, { password });
    if (updateError) return apiError(genericResetError, 400);

    return json({ data: { ok: true } }, { headers: noStoreHeaders() });
  } catch {
    return apiError(genericResetError, 400);
  }
};
```

- [ ] **Step 5: Run focused test**

Run:

```powershell
pnpm exec vitest run functions/api/auth/reset-password.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

Run if `git --version` succeeds:

```powershell
git add functions/_lib/supabaseAdmin.ts functions/api/auth/reset-password.ts functions/api/auth/reset-password.test.ts
git commit -m "feat: add password reset function"
```

---

### Task 10: Add Styles And Style Regression Tests

**Files:**
- Modify: `src/styles/global.test.ts`
- Modify: `src/styles/global.css`

- [ ] **Step 1: Add style regression tests**

Modify `src/styles/global.test.ts` and add:

```ts
  it("styles account tabs and bottom sheets without card nesting", () => {
    expect(cssRule(".account-tabs")).toContain("display: flex");
    expect(cssRule(".bottom-sheet")).toContain("position: fixed");
    expect(cssRule(".sheet-backdrop")).toContain("position: fixed");
  });

  it("highlights watched episode buttons with the brand color", () => {
    expect(cssRule(".episode-grid button.watched")).toContain("background: var(--brand)");
    expect(cssRule(".episode-grid button.watched")).toContain("color: #001113");
  });
```

- [ ] **Step 2: Run style tests to verify they fail**

Run:

```powershell
pnpm exec vitest run src/styles/global.test.ts
```

Expected: FAIL because selectors do not exist yet.

- [ ] **Step 3: Add CSS**

Modify `src/styles/global.css`:

```css
.account-page {
  max-width: 520px;
  margin: 0 auto;
}

.account-tabs,
.status-tabs {
  display: flex;
  gap: 8px;
  overflow-x: auto;
}

.account-tabs button,
.status-tabs button {
  min-height: 42px;
  padding: 0 14px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--muted);
  cursor: pointer;
}

.account-tabs button.active,
.status-tabs button.active {
  color: #001113;
  background: var(--brand);
  border-color: var(--brand);
  font-weight: 700;
}

.account-form {
  display: grid;
  gap: 12px;
}

.form-field {
  display: grid;
  gap: 8px;
  color: var(--muted);
}

.form-field input {
  width: 100%;
  height: 48px;
  padding: 0 14px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--text);
}

.check-row {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--muted);
}

.form-message {
  margin: 0;
  color: var(--brand-strong);
}

.primary-action {
  min-height: 46px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0 16px;
  border: 1px solid var(--brand);
  border-radius: var(--radius);
  background: var(--brand);
  color: #001113;
  font-weight: 700;
  text-decoration: none;
  cursor: pointer;
}

.primary-action:disabled {
  opacity: 0.62;
  cursor: progress;
}

.center-action {
  justify-self: center;
}

.episode-grid button {
  min-height: 42px;
  display: grid;
  align-items: center;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--text);
  text-align: left;
  cursor: pointer;
}

.episode-grid button.watched {
  background: var(--brand);
  color: #001113;
  border-color: var(--brand);
  font-weight: 700;
}

.sheet-backdrop {
  position: fixed;
  inset: 0;
  z-index: 80;
  background: rgba(0, 0, 0, 0.52);
}

.bottom-sheet {
  position: fixed;
  left: 14px;
  right: 14px;
  bottom: calc(14px + env(safe-area-inset-bottom));
  z-index: 81;
  max-width: 480px;
  margin: 0 auto;
  display: grid;
  gap: 10px;
  padding: 14px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: rgba(16, 22, 26, 0.98);
  box-shadow: 0 24px 70px rgba(0, 0, 0, 0.54);
}

.bottom-sheet h2 {
  margin: 0;
  font-size: 18px;
}

.bottom-sheet button {
  min-height: 44px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--text);
  cursor: pointer;
}

.bottom-sheet button.primary {
  border-color: var(--brand);
  background: var(--brand);
  color: #001113;
  font-weight: 700;
}
```

Also update the existing `.episode-grid a` selector to `.episode-grid a, .episode-grid button` only if needed to avoid duplicate declarations. Keep final CSS clean with one source of truth for episode button/link styling.

- [ ] **Step 4: Run style tests**

Run:

```powershell
pnpm exec vitest run src/styles/global.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

Run if `git --version` succeeds:

```powershell
git add src/styles/global.css src/styles/global.test.ts
git commit -m "style: add auth and following UI styles"
```

---

### Task 11: Full Verification And Supabase Runtime Checks

**Files:**
- No new files expected.
- Possible fixes in files touched by Tasks 1-10.

- [ ] **Step 1: Run all unit/component tests**

Run:

```powershell
pnpm exec vitest run
```

Expected: PASS.

- [ ] **Step 2: Run TypeScript check**

Run:

```powershell
pnpm exec tsc --noEmit
```

Expected: PASS.

- [ ] **Step 3: Run production build**

Run:

```powershell
pnpm build
```

Expected: PASS and Vite writes `dist`.

- [ ] **Step 4: Verify Supabase table accessibility and RLS shape**

Use Supabase MCP `execute_sql` against project `lieattnufnvlzgpergiu`:

```sql
select
  schemaname,
  tablename,
  rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in ('profiles', 'followed_subjects', 'watched_episodes')
order by tablename;
```

Expected:

- Three rows.
- `rowsecurity` is `true` for all three.

- [ ] **Step 5: Configure environment variables**

Set these in local and Cloudflare Pages environments without printing secret values:

```text
VITE_SUPABASE_URL
VITE_SUPABASE_ANON_KEY
SUPABASE_URL
SUPABASE_SERVICE_ROLE_KEY
```

Expected:

- Frontend build can read the Vite variables.
- Cloudflare Function can read service-role variables.
- `SUPABASE_SERVICE_ROLE_KEY` is not present in any `VITE_` variable.

- [ ] **Step 6: Manual browser smoke test**

Run:

```powershell
pnpm dev
```

Open the printed local URL and verify:

- `/user` can switch between 登录、注册账号、忘记密码.
- Registration rejects wrong invite code.
- Login with a registered user succeeds.
- `/following` shows 追番 and 已看完 tabs.
- `/subject/:id` opens the follow status sheet.
- Setting 在看 puts the subject in `/following` -> 追番.
- Setting 看完 puts the subject in `/following` -> 已看完.
- 取消追番 removes the subject from both tabs.
- Marking an episode watched highlights that episode.
- Clicking an episode opens the bottom sheet.
- 点击 `开始观看` enters `/watch/:subjectId/:episodeId`.

- [ ] **Step 7: Final commit**

Run if `git --version` succeeds:

```powershell
git status --short
git add package.json pnpm-lock.yaml src functions supabase docs
git commit -m "feat: add Supabase auth and following"
```

If earlier task commits were already made, this final commit should only include remaining fixes.

---

## Self-Review

Spec coverage:

- Username login/register/reset: Tasks 1, 3, 4, 5, 9.
- Fixed invite code: Tasks 1, 3, 5, 9.
- Supabase Auth with no password storage in profiles: Tasks 2, 3, 4.
- Remember me: Tasks 3, 4, 5, 11.
- RLS-protected profiles/followed/watched tables: Task 2 and Task 11.
- 追番/已看完 tabs: Task 7.
- 在看/看完/取消追番 status sheet: Task 8.
- Preserve watched episodes on cancel follow: Task 6 and Task 8.
- Episode bottom sheet and start-watch navigation: Task 8.
- Service-role reset password endpoint: Task 9.
- Styling and responsive UI support: Task 10.
- Full verification: Task 11.

Placeholder scan:

- This plan avoids deferred implementation markers and gives concrete files, code, commands, and expected outcomes.

Type consistency:

- Follow status values are consistently `watching` and `completed`.
- Supabase table names are consistently `profiles`, `followed_subjects`, and `watched_episodes`.
- `user_id`, `subject_id`, and `episode_id` column names match across SQL and TypeScript services.

