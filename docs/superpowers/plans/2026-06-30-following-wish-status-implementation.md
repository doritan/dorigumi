# Following Wish Status Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a `wish` follow status that is parallel to `watching` and `completed` across the subject detail page, following list page, and Supabase schema.

**Architecture:** Reuse the existing `followed_subjects.status` model rather than adding a new table. The frontend expands the `FollowStatus` union and existing status-driven UI. Supabase keeps the current RLS, grants, and indexes while replacing the status check constraint to allow `wish`.

**Tech Stack:** React 19, Vite 8, TypeScript 6, Vitest, React Testing Library, Supabase Postgres.

---

## Execution Notes

- Current project root: `D:\dorigumi\dorigumi`.
- `git` is not available in PATH in this environment, so commit steps should be skipped and changed files reported.
- `supabase` CLI is not available in PATH in this environment, so create the local migration file manually and apply the DDL through Supabase MCP `_apply_migration`.
- Supabase project id: `lieattnufnvlzgpergiu`.
- Existing online migrations:
  - `20260629141630_phase_2_auth_following_schema`
  - `20260629142341_phase_2_tighten_auth_following_grants`

## File Structure

- Modify `src/lib/following/followingService.ts`: expand `FollowStatus`.
- Modify `src/lib/following/followingService.test.ts`: add a type-level status test and runtime query coverage for `wish`.
- Modify `src/pages/FollowingPage.tsx`: add a `想看` tab and empty-state text.
- Modify `src/pages/FollowingPage.test.tsx`: cover `想看` loading and empty state.
- Modify `src/pages/SubjectPage.tsx`: add `wish` button and label handling.
- Modify `src/pages/SubjectPage.test.tsx`: cover the new subject-page action.
- Create `supabase/migrations/20260630000000_add_wish_follow_status.sql`: local schema history for the status constraint update.

---

### Task 1: Add Wish Status To Following Service And Following Page

**Files:**
- Modify: `src/lib/following/followingService.test.ts`
- Modify: `src/lib/following/followingService.ts`
- Modify: `src/pages/FollowingPage.test.tsx`
- Modify: `src/pages/FollowingPage.tsx`

- [ ] **Step 1: Add failing service tests**

In `src/lib/following/followingService.test.ts`, update the save test to use `wish` without a cast:

```ts
await saveFollowedSubject(createClient(from), "user-1", anime, "wish");

expect(upsert).toHaveBeenCalledWith(
  {
    user_id: "user-1",
    subject_id: 101,
    status: "wish",
    title: "Test Anime",
    original_title: "Original Test Anime",
    cover: "cover.jpg",
    score: 8.4,
    rank: 12,
    heat: 3456,
    total_episodes: 12,
    updated_at: now
  },
  { onConflict: "user_id,subject_id" }
);
```

Also update the list test to call:

```ts
const result = await getFollowedSubjects(createClient(from), "user-1", "wish");

expect(statusEq).toHaveBeenCalledWith("status", "wish");
```

- [ ] **Step 2: Verify the service type test fails**

Run:

```powershell
pnpm exec tsc --noEmit --pretty false
```

Expected: FAIL with a TypeScript error because `"wish"` is not assignable to `FollowStatus`.

- [ ] **Step 3: Add failing FollowingPage tests**

In `src/pages/FollowingPage.test.tsx`, add this test inside `describe("FollowingPage", ...)`:

```tsx
it("loads the wish list when clicking the wish tab", async () => {
  getFollowedSubjectsMock.mockImplementation((_client, _userId, status) =>
    Promise.resolve(status === "wish" ? [followedSubject(3, "wish", "Wish Subject")] : [])
  );

  const auth = renderFollowingPage(createAuthMock("authenticated"));

  fireEvent.click(await screen.findByRole("tab", { name: "想看" }));

  expect(await screen.findByText("Wish Subject")).toBeInTheDocument();
  await waitFor(() => {
    expect(getFollowedSubjectsMock).toHaveBeenLastCalledWith(auth.client, "user-1", "wish");
  });
});
```

Add a second test for the empty state:

```tsx
it("shows an empty state for the wish tab", async () => {
  getFollowedSubjectsMock.mockResolvedValue([]);

  renderFollowingPage(createAuthMock("authenticated"));

  fireEvent.click(await screen.findByRole("tab", { name: "想看" }));

  expect(await screen.findByText("暂无想看")).toBeInTheDocument();
  expect(screen.getByText("想看的番剧会显示在这里")).toBeInTheDocument();
});
```

- [ ] **Step 4: Verify the FollowingPage tests fail**

Run:

```powershell
pnpm exec vitest run src/pages/FollowingPage.test.tsx
```

Expected: FAIL because there is no `想看` tab yet.

- [ ] **Step 5: Implement minimal service and FollowingPage changes**

In `src/lib/following/followingService.ts`, change:

```ts
export type FollowStatus = "watching" | "completed";
```

to:

```ts
export type FollowStatus = "wish" | "watching" | "completed";
```

In `src/pages/FollowingPage.tsx`, replace the `tabs` constant with:

```ts
const tabs: Array<{ id: FollowStatus; label: string }> = [
  { id: "wish", label: "想看" },
  { id: "watching", label: "追番" },
  { id: "completed", label: "已看完" }
];
```

Add this helper above `FollowingPage`:

```ts
function emptyStateForStatus(status: FollowStatus) {
  if (status === "wish") {
    return {
      title: "暂无想看",
      detail: "想看的番剧会显示在这里"
    };
  }
  if (status === "watching") {
    return {
      title: "暂无追番",
      detail: "追番后会显示在这里"
    };
  }
  return {
    title: "暂无已看完",
    detail: "看完的番剧会显示在这里"
  };
}
```

Then replace the empty-state JSX with:

```tsx
{loadStatus === "success" && items.length === 0 ? (
  <StateBlock
    title={emptyStateForStatus(followStatus).title}
    detail={emptyStateForStatus(followStatus).detail}
  />
) : null}
```

Keep the default `useState<FollowStatus>("watching")`.

- [ ] **Step 6: Verify Task 1 passes**

Run:

```powershell
pnpm exec vitest run src/lib/following/followingService.test.ts src/pages/FollowingPage.test.tsx
pnpm exec tsc --noEmit --pretty false
```

Expected: PASS for the focused tests and no TypeScript errors from the new `wish` status.

---

### Task 2: Add Wish Status To Subject Detail Actions

**Files:**
- Modify: `src/pages/SubjectPage.test.tsx`
- Modify: `src/pages/SubjectPage.tsx`

- [ ] **Step 1: Add failing SubjectPage tests**

In `src/pages/SubjectPage.test.tsx`, update the existing `"opens follow status actions from the follow button"` test to assert the new button:

```ts
expect(screen.getByRole("button", { name: "想看" })).toBeInTheDocument();
```

Add this new test inside `describe("SubjectPage", ...)`:

```tsx
it("saves wish status from the follow status sheet", async () => {
  getSubjectMock.mockResolvedValue(subjectFixture());

  render(
    <MemoryRouter initialEntries={["/subject/42"]}>
      <Routes>
        <Route path="/subject/:id" element={<SubjectPage />} />
      </Routes>
    </MemoryRouter>
  );

  fireEvent.click(await screen.findByRole("button", { name: "追番" }));
  fireEvent.click(screen.getByRole("button", { name: "想看" }));

  await waitFor(() =>
    expect(saveFollowedSubjectMock).toHaveBeenCalledWith(authClient, "user-1", subjectFixture(), "wish")
  );
  expect(await screen.findByRole("button", { name: "追番状态：想看" })).toBeInTheDocument();
});
```

- [ ] **Step 2: Verify the SubjectPage tests fail**

Run:

```powershell
pnpm exec vitest run src/pages/SubjectPage.test.tsx
```

Expected: FAIL because the status sheet does not render a `想看` button.

- [ ] **Step 3: Implement minimal SubjectPage changes**

In `src/pages/SubjectPage.tsx`, update `followButtonLabel` to include `wish`:

```ts
const followButtonLabel =
  auth.status !== "authenticated"
    ? "登录后追番"
    : followStatus === "wish"
      ? "追番状态：想看"
      : followStatus === "watching"
        ? "追番状态：在看"
        : followStatus === "completed"
          ? "追番状态：看完"
          : "追番";
```

Inside the follow status sheet, before the existing `在看` button, add:

```tsx
<button type="button" className="primary" onClick={() => void updateFollowStatus("wish")}>
  想看
</button>
```

- [ ] **Step 4: Verify Task 2 passes**

Run:

```powershell
pnpm exec vitest run src/pages/SubjectPage.test.tsx
pnpm exec tsc --noEmit --pretty false
```

Expected: PASS for SubjectPage tests and no TypeScript errors.

---

### Task 3: Add And Apply Supabase Migration

**Files:**
- Create: `supabase/migrations/20260630000000_add_wish_follow_status.sql`

- [ ] **Step 1: Create the local migration file**

Create `supabase/migrations/20260630000000_add_wish_follow_status.sql` with:

```sql
alter table public.followed_subjects
  drop constraint if exists followed_subjects_status_check;

alter table public.followed_subjects
  add constraint followed_subjects_status_check
  check (status in ('wish', 'watching', 'completed'));
```

- [ ] **Step 2: Apply the migration through Supabase MCP**

Call Supabase MCP `_apply_migration` with:

- `project_id`: `lieattnufnvlzgpergiu`
- `name`: `add_wish_follow_status`
- `query`:

```sql
alter table public.followed_subjects
  drop constraint if exists followed_subjects_status_check;

alter table public.followed_subjects
  add constraint followed_subjects_status_check
  check (status in ('wish', 'watching', 'completed'));
```

Expected: migration applies successfully.

- [ ] **Step 3: Verify the online constraint**

Run Supabase MCP `_execute_sql`:

```sql
select conname, pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid = 'public.followed_subjects'::regclass
  and conname = 'followed_subjects_status_check';
```

Expected: the returned definition contains `wish`, `watching`, and `completed`.

- [ ] **Step 4: Verify RLS remains enabled**

Run Supabase MCP `_execute_sql`:

```sql
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename = 'followed_subjects';
```

Expected: `rowsecurity` is `true`.

---

### Task 4: Full Verification

**Files:**
- No new files expected.
- Possible fixes only in files touched by Tasks 1-3.

- [ ] **Step 1: Run focused tests**

Run:

```powershell
pnpm exec vitest run src/lib/following/followingService.test.ts src/pages/FollowingPage.test.tsx src/pages/SubjectPage.test.tsx
```

Expected: PASS.

- [ ] **Step 2: Run all tests**

Run:

```powershell
pnpm exec vitest run
```

Expected: PASS.

- [ ] **Step 3: Run TypeScript check**

Run:

```powershell
pnpm exec tsc --noEmit --pretty false
```

Expected: PASS.

- [ ] **Step 4: Run production build**

Run:

```powershell
pnpm build
```

Expected: PASS.

- [ ] **Step 5: Report changed files**

Because `git` is unavailable, report the touched files explicitly:

```text
docs/superpowers/specs/2026-06-30-following-wish-status-design.md
docs/superpowers/plans/2026-06-30-following-wish-status-implementation.md
src/lib/following/followingService.ts
src/lib/following/followingService.test.ts
src/pages/FollowingPage.tsx
src/pages/FollowingPage.test.tsx
src/pages/SubjectPage.tsx
src/pages/SubjectPage.test.tsx
supabase/migrations/20260630000000_add_wish_follow_status.sql
```

---

## Self-Review

Spec coverage:

- `wish` is added to the frontend status union in Task 1.
- The following page gets a `想看` tab and empty state in Task 1.
- The subject detail sheet gets a `想看` action and label in Task 2.
- Watched episode logic is intentionally untouched in Tasks 1-2.
- The Supabase check constraint is updated and verified in Task 3.
- RLS remains enabled and is verified in Task 3.

Placeholder scan:

- The plan contains no TBD, TODO, or undefined implementation steps.

Type consistency:

- The status value is consistently `wish`.
- The Chinese label is consistently `想看`.
- Existing `watching` and `completed` values remain unchanged.
