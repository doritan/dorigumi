# Dorigumi 第二阶段登录注册与 Supabase 追番设计

日期：2026-06-29

## 目标

第二阶段在第一阶段的番剧浏览基础上接入用户系统和追番状态。核心目标是：

- 用户可以用用户名和密码登录。
- 用户可以通过固定邀请码注册。
- 用户可以通过用户名、固定邀请码和新密码重置密码。
- 登录状态支持“记住我”。
- 用户可以在番剧详情页设置追番状态。
- 用户可以在追番页查看“追番”和“已看完”两个列表。
- 用户看过的集数会保存到 Supabase，并在任意入口进入番剧详情时高亮显示。
- 集数按钮不再直接跳转播放页，而是先弹出底部操作面板。

## 已确认决策

- 入口方案采用现有路由承载：
  - `/user`：登录、注册、忘记密码。
  - `/following`：追番列表。
  - `/subject/:id`：追番状态按钮和集数已看高亮。
- 认证采用 Supabase Auth，不自建密码哈希系统。
- 用户体验为“用户名 + 密码”，底层将用户名映射为内部 email 调用 Supabase Auth。
- `profiles` 表只保存用户名资料，不保存密码或密码哈希。
- 固定邀请码为 `1145141919810`。
- 用户名长度为 3 到 24 个字符，允许中文、英文、数字、下划线和短横线。
- 密码强度只要求至少 8 位，不强制大小写、数字或特殊符号。
- 忘记密码采用简化流程：用户名 + 固定邀请码 + 新密码。
- 追番状态包含：
  - `watching`：在看，显示在追番页的“追番”分页。
  - `completed`：看完，显示在追番页的“已看完”分页。
- 取消追番会移除追番列表记录，但保留已看集数记录。用户重新追番后，已看集数仍会高亮。
- 集数按钮点击后弹出底部操作面板；只有点击“开始观看”才进入 `/watch/:subjectId/:episodeId`。
- 播放页继续保持占位。

## 当前项目状态

实际 Git 仓库位于 `D:\dorigumi\dorigumi`。

当前前端是 React + Vite 单页应用，已存在：

- `/` 推荐页。
- `/search` 搜索页。
- `/schedule` 时间表页。
- `/following` 追番占位页。
- `/user` 用户占位页。
- `/subject/:id` 番剧详情页。
- `/watch/:subjectId/:episodeId` 播放占位页。

当前 API 层是 Cloudflare Pages Functions，已存在 `/api/recommendations`、`/api/search`、`/api/schedule`、`/api/subjects/:id` 等 Bangumi 数据接口。

Supabase 项目状态：

- 项目名：`dorigumi database`。
- 项目 ref：`lieattnufnvlzgpergiu`。
- Postgres：17。
- 当前没有迁移记录。
- 当前没有 Edge Functions。
- 当前 `public` schema 下没有已有表。

## Supabase 官方资料核对

本设计按 Supabase 当前文档和变更记录约束：

- Supabase Auth 用于注册、登录、会话和密码存储。
- Supabase Auth session 默认由客户端库维护。记住我关闭时，需要在应用层选择非持久 storage 或手动清理浏览器持久会话。
- `public` schema 下的用户数据表必须启用 RLS。
- RLS policy 不能只写 `to authenticated`，必须结合用户归属条件。
- policy 中使用 `(select auth.uid()) = user_id`，避免每行重复调用 auth 函数。
- `auth.uid()` 在未登录时返回 `null`，policy 需要自然拒绝未登录请求。
- 2026-04-28 Supabase 变更：新建表可能不会自动暴露到 Data API。若项目 Data API 设置未自动暴露新表，需要显式给 `authenticated` 授权，同时仍由 RLS 控制行级权限。
- 前端不能暴露 `service_role` key。

## 认证设计

### 用户名映射

用户只输入用户名，不输入邮箱。

内部 email 生成规则：

```ts
function usernameToAuthEmail(username: string): string {
  return `${normalizeUsername(username)}@dorigumi.local`;
}
```

`normalizeUsername` 需要：

- 去除首尾空白。
- 将英文字符转为小写。
- 校验长度 3 到 24。
- 只允许中文、英文、数字、下划线和短横线。

这样 Supabase Auth 可以继续使用 email/password API，但用户看到的是用户名登录。

### 注册

注册表单字段：

- 用户名。
- 密码。
- 确认密码。
- 邀请码。

注册流程：

1. 校验用户名格式。
2. 校验密码至少 8 位。
3. 校验确认密码与密码一致。
4. 校验邀请码等于 `1145141919810`。
5. 生成内部 email。
6. 调用 Supabase Auth `signUp`。
7. 在 `profiles` 表插入 `user_id` 与 `username`。
8. 注册成功后进入已登录状态，或显示“注册成功，请登录”，具体以 Supabase Auth 当前 email confirmation 设置为准。

如果 Supabase Auth 开启邮箱确认，因为内部 email 不是真实邮箱，注册会受阻。因此本阶段应关闭 email confirmation，或使用管理员创建用户流程。推荐关闭 email confirmation，保持实现简单。

### 登录

登录表单字段：

- 用户名。
- 密码。
- 记住我。

登录流程：

1. 校验用户名和密码非空。
2. 生成内部 email。
3. 调用 Supabase Auth `signInWithPassword`。
4. 登录成功后读取 `profiles`。
5. 更新全局 AuthContext。

“记住我”行为：

- 勾选：使用 Supabase 默认持久化 session，刷新页面后仍保持登录。
- 不勾选：使用非持久 session，关闭页面后需要重新登录。

### 忘记密码

忘记密码表单字段：

- 用户名。
- 邀请码。
- 新密码。
- 确认新密码。

重置流程：

1. 前端校验用户名、新密码和确认密码。
2. 前端校验邀请码格式，但最终校验必须在服务端再次执行。
3. 调用 `POST /api/auth/reset-password`。
4. 服务端确认邀请码等于 `1145141919810`。
5. 服务端通过 `profiles.username` 找到 `user_id`。
6. 服务端使用 Supabase service role 更新该用户密码。
7. 返回通用成功或失败文案，不暴露敏感细节。

该接口必须在 Cloudflare Pages Functions 中实现，不能在前端使用 service role。

## 数据模型

### `profiles`

用途：保存用户展示和登录辅助资料。

字段：

```sql
user_id uuid primary key references auth.users(id) on delete cascade,
username text not null unique,
created_at timestamptz not null default now(),
updated_at timestamptz not null default now()
```

约束：

- `username` 唯一。
- `char_length(username) between 3 and 24`。
- `username` 匹配中英文、数字、下划线和短横线。

RLS：

- 用户只能读取自己的 profile。
- 用户只能插入自己的 profile。
- 用户只能更新自己的 profile。

### `followed_subjects`

用途：保存用户追番状态和列表展示所需的番剧快照。

字段：

```sql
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
created_at timestamptz not null default now()
```

约束：

- `unique (user_id, subject_id)`，同一用户对同一番剧只有一条追番状态。
- `status in ('watching', 'completed')`。
- `subject_id > 0`。

索引：

- `(user_id, status, updated_at desc)`：用于追番页按分页查询。
- `(user_id, subject_id)`：用于详情页判断当前用户是否追番。

RLS：

- 用户只能读写自己的追番记录。

取消追番：

- 删除 `followed_subjects` 中对应记录。
- 不删除 `watched_episodes`，保留已看集数。

### `watched_episodes`

用途：保存用户看过哪些集数。

字段：

```sql
id bigint generated always as identity primary key,
user_id uuid not null references auth.users(id) on delete cascade,
subject_id integer not null,
episode_id integer not null,
episode_sort numeric,
episode_title text,
watched_at timestamptz not null default now()
```

约束：

- `unique (user_id, subject_id, episode_id)`，避免重复记录同一集。
- `subject_id > 0`。
- `episode_id > 0`。

索引：

- `(user_id, subject_id)`：用于番剧详情页读取该番已看集数。
- `(user_id, subject_id, episode_id)`：用于快速 upsert/delete 单集状态。

RLS：

- 用户只能读写自己的已看集数记录。

## 页面与交互设计

### `/user`

`/user` 替换原占位页，显示账号页。

页面结构：

- 登录 / 注册 / 忘记密码 tabs。
- 已登录时显示用户名、退出登录按钮和简短状态。

登录 tab：

- 用户名输入框。
- 密码输入框。
- 记住我 checkbox。
- 登录按钮。
- 失败时显示中文错误提示。

注册 tab：

- 用户名输入框。
- 密码输入框。
- 确认密码输入框。
- 邀请码输入框。
- 注册按钮。
- 用户名或邀请码错误时显示中文错误提示。

忘记密码 tab：

- 用户名输入框。
- 邀请码输入框。
- 新密码输入框。
- 确认新密码输入框。
- 重置密码按钮。
- 成功后提示回到登录。

### `/following`

`/following` 替换原占位页。

未登录：

- 显示中文提示：登录后可以同步追番和已看集数。
- 提供进入 `/user` 的按钮。

已登录：

- 顶部显示两个 tabs：
  - `追番`
  - `已看完`
- `追番` tab 查询 `followed_subjects.status = 'watching'`。
- `已看完` tab 查询 `followed_subjects.status = 'completed'`。
- 列表使用与推荐页和时间表一致的番剧卡片网格。
- 每张卡片显示：
  - 封面。
  - 标题。
  - 评分。
  - 看过进度，如 `看过 4/12 集`。
- 点击卡片进入 `/subject/:id`，保持现有 overlay 行为。

### `/subject/:id`

详情页保留现有结构，并新增用户状态区域。

新增内容：

- 标题/简介区域加入追番状态按钮。
- 未登录时按钮文案为 `登录后追番`。
- 未追番时按钮文案为 `追番`。
- 在看时按钮文案为 `追番状态：在看`。
- 看完时按钮文案为 `追番状态：看完`。

点击追番状态按钮后弹出底部面板：

- `在看`
- `看完`
- `取消追番`
- `关闭`

按钮行为：

- `在看`：upsert `followed_subjects.status = 'watching'`，并保存番剧快照。
- `看完`：upsert `followed_subjects.status = 'completed'`，并保存番剧快照。
- `取消追番`：删除 `followed_subjects` 记录，保留 `watched_episodes`。

### 集数按钮

当前详情页集数按钮是 `<Link>`，会直接跳转 `/watch/:subjectId/:episodeId`。第二阶段改为普通按钮。

每个集数按钮：

- 未看过：使用普通样式。
- 已看过：使用品牌高亮色。
- 点击后不跳转，而是打开底部操作面板。

底部操作面板显示：

- 当前集数标题，如 `第 4 集`。
- `标记为看过` 或 `取消看过`。
- `开始观看`。
- `关闭`。

按钮行为：

- `标记为看过`：插入或 upsert `watched_episodes`。
- `取消看过`：删除该集 `watched_episodes`。
- `开始观看`：跳转 `/watch/:subjectId/:episodeId`。

已看状态必须与入口无关。无论用户从首页、搜索页、时间表、追番页或直接 URL 进入详情页，都应读取 Supabase 中该用户对该番的已看集数并高亮。

### `/watch/:subjectId/:episodeId`

播放页第二阶段继续保持占位。

从集数面板点击 `开始观看` 后跳转到该路由。

## 前端架构

### Supabase 客户端

新增一个前端 Supabase client 模块，使用：

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

该模块只能使用 anon/publishable key。

### AuthContext

新增全局认证上下文，负责：

- 初始化 session。
- 监听 Supabase Auth 状态变化。
- 提供当前 user、profile、loading 状态。
- 提供登录、注册、退出登录、重置密码封装。

### 追番数据模块

新增追番数据模块，负责：

- 读取当前用户某个 subject 的追番状态。
- upsert 追番状态。
- 取消追番。
- 读取 `/following` 列表。
- 读取某个 subject 的已看集数。
- 标记某集看过。
- 取消某集看过。

番剧快照来自当前 `AnimeDetail` 或 `AnimeCard`，不额外调用 Bangumi。

## API 设计

### 前端直接调用 Supabase

这些操作可由浏览器端通过 Supabase anon key 调用，并由 RLS 保护：

- 注册。
- 登录。
- 登出。
- 读取当前用户 profile。
- 读取和写入当前用户追番。
- 读取和写入当前用户已看集数。

### `POST /api/auth/reset-password`

用途：忘记密码简化流程。

请求：

```json
{
  "username": "demo",
  "inviteCode": "1145141919810",
  "password": "new-password"
}
```

响应：

```json
{
  "data": {
    "ok": true
  }
}
```

错误：

- 参数缺失：400。
- 邀请码错误：400。
- 密码太短：400。
- 用户不存在或更新失败：返回通用 400 文案，不暴露账号枚举信息。

服务端环境变量：

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

该接口不能缓存。

## 环境变量

前端：

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

Cloudflare Pages Functions：

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

安全要求：

- 不读取、不展示、不提交 `.dev.vars` 的真实内容。
- 不把 service role 写入前端环境变量。
- 不把真实 key 写入测试、日志或文档示例。

## 错误处理

用户可见错误必须为中文，且不暴露内部细节。

建议文案：

- `用户名或密码不正确`
- `邀请码不正确`
- `用户名格式不正确`
- `密码至少需要 8 位`
- `两次输入的密码不一致`
- `登录后才能追番`
- `追番状态保存失败，请重试`
- `已看状态保存失败，请重试`
- `重置失败，请检查信息后重试`

服务端日志不能记录密码、token、service role 或完整 session。

## 安全与隐私

- 密码只交给 Supabase Auth 处理。
- `profiles` 不保存密码或密码哈希。
- service role 只在 Cloudflare Pages Functions 中使用。
- 所有用户数据表启用 RLS。
- policy 必须用用户归属条件限制行。
- 不使用 `user_metadata` 做权限判断。
- 不使用 public `SECURITY DEFINER` 函数解决权限问题。
- 忘记密码接口不应明确告诉调用者“该用户存在/不存在”。
- 取消追番不会删除已看集数，避免用户误删历史状态。

## 测试计划

单元测试：

- 用户名标准化和校验。
- 密码校验。
- 邀请码校验。
- 用户名到内部 email 的映射。
- 追番状态类型映射。
- 已看集数 helper。

组件测试：

- `/user` 默认显示登录 tab。
- 登录 tab 可切换到注册和忘记密码。
- 注册密码不一致时显示错误。
- 邀请码错误时不调用 Supabase 注册。
- `/following` 未登录时显示登录提示。
- `/following` 已登录时按 `追番` / `已看完` tab 过滤列表。
- 详情页未登录点击追番按钮提示登录。
- 详情页追番状态按钮能打开状态面板。
- 集数按钮点击后打开底部操作面板，不直接导航。
- 已看集数按钮使用高亮样式。
- 点击 `开始观看` 才导航到 `/watch/:subjectId/:episodeId`。

Functions 测试：

- `POST /api/auth/reset-password` 拒绝缺失字段。
- 拒绝错误邀请码。
- 拒绝短密码。
- 成功路径调用 Supabase admin 更新密码。
- 失败时返回通用错误，不泄露账号枚举信息。

Supabase 验证：

- migration 应创建三张表和必要约束。
- 三张表都启用 RLS。
- 当前用户只能读取自己的 profile、追番和已看集数。
- 用户 A 不能读取或修改用户 B 的追番和已看集数。
- `followed_subjects` 不能重复插入同一用户同一 subject。
- `watched_episodes` 不能重复插入同一用户同一 episode。

构建验证：

- `pnpm test`
- `pnpm typecheck`
- `pnpm build`

## 验收标准

第二阶段完成时应满足：

- 右上角用户按钮进入可用的 `/user` 页面。
- 用户可以注册。
- 用户可以登录。
- 用户可以退出登录。
- 勾选“记住我”后刷新页面仍保持登录。
- 不勾选“记住我”时关闭页面后不应长期保持登录。
- 用户可以通过固定邀请码重置密码。
- 详情页可以设置追番状态为在看或看完。
- 详情页可以取消追番。
- `/following` 有 `追番` 和 `已看完` 两个分页。
- 在看番剧显示在 `追番` 分页。
- 看完番剧显示在 `已看完` 分页。
- 取消追番后番剧从两个分页移除。
- 取消追番后已看集数记录保留。
- 详情页集数按钮已看状态会高亮。
- 已看集数状态从任意入口进入详情页都能看到。
- 点击集数按钮只打开底部面板，不直接跳转播放页。
- 点击 `开始观看` 才进入播放占位页。
- 所有用户可见文案为中文。
- 前端不包含 service role。
- Supabase 用户数据表启用 RLS。

## 后续不进入本阶段

- 真实视频播放。
- 邮箱找回密码。
- 动态邀请码生成和邀请码管理后台。
- 多追番状态如想看、搁置、抛弃。
- 用户头像和公开个人主页。
- 多设备会话管理。
- 管理员后台。

## 参考资料

- Supabase changelog: https://supabase.com/changelog.md
- Supabase JavaScript Auth reference: https://supabase.com/docs/reference/javascript
- Supabase sessions: https://supabase.com/docs/guides/auth/sessions
- Supabase Row Level Security: https://supabase.com/docs/guides/database/postgres/row-level-security
- Dorigumi 第一阶段设计：`docs/superpowers/specs/2026-06-28-dorigumi-phase-1-design.md`
