# Dorigumi 追番想看状态设计

日期：2026-06-30

## 目标

在现有追番系统中新增“想看”状态，使其与“追番”和“已看完”平级。用户可以在番剧详情页把番剧标记为想看，并在追番页通过独立分页查看想看的番剧。

## 当前项目状态

当前追番数据保存在 Supabase `public.followed_subjects` 表中，`status` 字段用于区分列表状态。前端 `FollowStatus` 目前只有：

- `watching`：追番页“追番”分页。
- `completed`：追番页“已看完”分页。

Supabase 当前线上表已存在，且 `followed_subjects` 已启用 RLS。当前 check constraint 为：

```sql
status = any (array['watching'::text, 'completed'::text])
```

因此新增“想看”需要同时修改前端状态类型和数据库约束。

## 已确认决策

- “想看”使用状态值 `wish`。
- `wish` 与 `watching`、`completed` 是平级关系。
- 追番页新增“想看”分页。
- 详情页追番状态面板新增“想看”操作。
- 设置“想看”只更新 `followed_subjects.status`，不自动标记、清除或修改 `watched_episodes`。
- 取消追番仍删除 `followed_subjects` 记录，并继续保留 `watched_episodes`。

## 数据库设计

继续复用 `public.followed_subjects` 表，不新增表。

需要新增迁移，将 `followed_subjects_status_check` 从：

```sql
check (status in ('watching', 'completed'))
```

改为：

```sql
check (status in ('wish', 'watching', 'completed'))
```

RLS policy、grants、索引不需要改变：

- 现有 `(user_id, status, updated_at desc)` 索引仍支持按状态读取列表。
- 现有 RLS policy 已按 `(select auth.uid()) = user_id` 限制用户只能操作自己的记录。
- 现有 authenticated grant 已包含 `select, insert, update, delete`。

## 前端设计

### 状态类型

`src/lib/following/followingService.ts` 中的 `FollowStatus` 扩展为：

```ts
export type FollowStatus = "wish" | "watching" | "completed";
```

### 追番页

`src/pages/FollowingPage.tsx` 的 tabs 改为：

- `wish`：想看。
- `watching`：追番。
- `completed`：已看完。

默认分页建议保持当前“追番”，即 `watching`，避免改变用户进入追番页后的主视图。

空状态文案：

- 想看：`暂无想看` / `想看的番剧会显示在这里`。
- 追番：保留当前文案。
- 已看完：保留当前文案。

### 详情页

`src/pages/SubjectPage.tsx` 的追番状态按钮文案新增：

- `wish`：`追番状态：想看`。
- `watching`：保留 `追番状态：在看`。
- `completed`：保留 `追番状态：看完`。

底部状态面板新增“想看”按钮，调用现有 `updateFollowStatus("wish")` 流程保存番剧快照。

## 测试计划

### Service 测试

更新 `src/lib/following/followingService.test.ts`：

- `saveFollowedSubject` 支持传入 `wish` 并 upsert 到 `followed_subjects.status`。
- `getFollowedSubjects` 支持用 `wish` 过滤。

### 追番页测试

更新 `src/pages/FollowingPage.test.tsx`：

- 已登录用户可以点击“想看”tab。
- 点击后调用 `getFollowedSubjects(client, userId, "wish")`。
- `wish` 空列表显示想看空状态文案。

### 详情页测试

更新 `src/pages/SubjectPage.test.tsx`：

- 状态面板显示“想看”按钮。
- 点击“想看”会调用 `saveFollowedSubject` 并将按钮文案更新为 `追番状态：想看`。

### 数据库验证

迁移后通过 SQL 验证：

```sql
select conname, pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid = 'public.followed_subjects'::regclass
  and conname = 'followed_subjects_status_check';
```

期望约束包含 `wish`、`watching`、`completed`。

## 验收标准

- 用户可以在详情页将番剧设置为“想看”。
- 设置为“想看”后，番剧显示在追番页“想看”分页。
- “想看”不会改变任何已看集数。
- “追番”和“已看完”现有行为不回归。
- 数据库允许 `followed_subjects.status = 'wish'`。
- RLS 仍然开启，用户仍只能操作自己的追番记录。
