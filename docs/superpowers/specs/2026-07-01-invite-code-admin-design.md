# Dorigumi 邀请码与管理员系统设计

日期：2026-07-01

## 目标

本阶段为现有用户名密码系统加入管理员和动态邀请码能力：

- 在数据库中记录用户是否为管理员。
- 迁移现有用户角色：`doritan` 为管理员，其余现有用户为普通用户。
- 管理员可以在个人主页生成邀请码，并复制分享给他人。
- 新用户只能使用管理员生成且未过期、未使用的邀请码注册。
- 管理员生成的邀请码在 12 小时后失效。
- 邀请码被注册使用后与该新账户绑定。
- 绑定后的邀请码用于后续敏感操作，例如重置密码。
- 现有账户统一使用历史邀请码 `1145141919810` 作为绑定邀请码。
- 用户使用已过期或已使用的邀请码注册时，应看到明确提示。

## 已确认决策

- 历史固定邀请码 `1145141919810` 不再允许新用户注册。
- `1145141919810` 只用于已有账户的绑定码和重置密码校验。
- 新注册必须使用管理员生成的邀请码。
- 邀请码生成、注册消耗、密码重置都由服务端 API 处理。
- 浏览器端不直接写入邀请码表，也不持有 service role key。
- 数据库管理员标记采用 `profiles.is_admin boolean`。
- 邀请码不以明文保存，只保存 hash。
- 管理员生成的邀请码只在生成响应中展示一次。

## 当前项目状态

项目位于 `D:\dorigumi\dorigumi`，当前相关实现如下：

- React + Vite 前端。
- Supabase Auth 用于账号密码。
- 用户名映射为内部 email：`<username>@dorigumi.local`。
- `profiles` 表保存 `user_id` 和 `username`。
- 当前注册逻辑在浏览器端调用 Supabase `signUp`，然后插入 `profiles`。
- 当前重置密码已经通过 `POST /api/auth/reset-password` 在服务端用 service role 更新 Supabase Auth 密码。
- 现有固定邀请码定义在 `src/lib/auth/credentials.ts`。
- Node 运行时需要在 `server/node-server.ts` 中显式注册新的 API 路由。

## Supabase 约束

本设计遵循当前 Supabase 约束：

- `public` schema 下表必须启用 RLS。
- RLS policy 需要使用用户归属条件，不能只用 `to authenticated`。
- `service_role` 或 secret key 只能在服务端使用，不能暴露给浏览器。
- 新建 `public` 表可能不会自动暴露到 Data API；本阶段邀请码表不需要由浏览器直接访问。
- `auth.admin.createUser` 只能在服务端调用。

参考资料：

- Supabase Row Level Security: https://supabase.com/docs/guides/database/postgres/row-level-security
- Supabase Auth admin createUser: https://supabase.com/docs/reference/javascript/auth-admin-createuser
- Supabase changelog: https://supabase.com/changelog.md

## 数据模型

### `profiles`

在现有 `profiles` 表上新增字段：

```sql
is_admin boolean not null default false,
invite_code_hash text
```

迁移规则：

- `lower(username) = 'doritan'` 的 profile 设置为 `is_admin = true`。
- 其他 profile 设置为 `is_admin = false`。
- 所有已有 profile 的 `invite_code_hash` 设置为 `1145141919810` 的 hash。
- 回填完成后，将 `invite_code_hash` 设为 `not null`。

`invite_code_hash` 用于重置密码时校验用户提供的邀请码。它不表示这个邀请码仍可用于注册。

### `invite_codes`

新增表保存管理员生成的邀请码记录：

```sql
create table public.invite_codes (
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
```

索引：

```sql
create index invite_codes_active_idx
  on public.invite_codes (expires_at)
  where used_at is null;

create index invite_codes_created_by_idx
  on public.invite_codes (created_by_user_id, created_at desc);
```

RLS：

- 启用 RLS。
- 不给浏览器端直接读写邀请码表的 policy。
- 服务端 API 使用 service role 读写。

过期处理：

- `expires_at <= now()` 的未使用邀请码被视为已销毁，不可注册。
- 为了能向用户返回“邀请码已过期”，过期行可以保留在表中。
- 生成或注册 API 可以顺手删除更早的过期未使用邀请码，但不能影响对当前提交邀请码的过期提示。

## 邀请码 hash

邀请码只在生成时返回明文。数据库保存 hash。

实现建议：

- 生成 20 位以上 URL-safe 随机码。
- 使用 SHA-256 生成十六进制 hash。
- 由于生成的邀请码有足够随机性，SHA-256 足够满足本阶段需求。
- 历史码 `1145141919810` 是已知迁移码，不作为新注册入口。

如果后续希望进一步降低数据库泄露后的离线猜测风险，可以新增服务端环境变量作为 HMAC key，但本阶段不强制引入新的生产 secret。

## API 设计

### `POST /api/auth/invite-codes`

用途：管理员生成邀请码。

认证：

- 前端从 Supabase session 读取 access token。
- 请求头携带 `Authorization: Bearer <access_token>`。
- 服务端用 Supabase Auth 校验 token 并获取 user。
- 服务端读取 `profiles.is_admin`。
- 只有 `is_admin = true` 可以生成邀请码。

请求体：

```json
{}
```

成功响应：

```json
{
  "data": {
    "code": "generated-code",
    "expiresAt": "2026-07-01T12:00:00.000Z"
  }
}
```

错误响应：

- 未登录：`请先登录`
- 非管理员：`只有管理员可以生成邀请码`
- 服务端配置缺失或数据库错误：`邀请码生成失败，请稍后重试`

### `POST /api/auth/register`

用途：新用户注册，并消费邀请码。

请求体：

```json
{
  "username": "demo",
  "password": "password123",
  "inviteCode": "generated-code"
}
```

流程：

1. 校验用户名格式。
2. 校验密码至少 8 位。
3. 对邀请码做 trim 和 hash。
4. 查询 `invite_codes.code_hash`。
5. 找不到记录，返回 `邀请码不正确`。
6. `used_at is not null`，返回 `邀请码已被使用`。
7. `expires_at <= now()`，返回 `邀请码已过期，请联系管理员重新获取`。
8. 使用 `auth.admin.createUser` 创建 Supabase Auth 用户，并设置内部 email 和密码。
9. 插入 `profiles`，保存 `username`、`is_admin = false`、`invite_code_hash`。
10. 用条件更新将邀请码标记为已使用：只更新 `code_hash` 匹配、`used_at is null`、`expires_at > now()` 的行。
11. 如果条件更新失败，说明发生并发抢占或过期边界，删除刚创建的 Auth 用户和 profile，并按邀请码当前状态返回已使用或已过期提示。

成功响应：

```json
{
  "data": {
    "ok": true
  }
}
```

错误响应：

- `邀请码不正确`
- `邀请码已被使用`
- `邀请码已过期，请联系管理员重新获取`
- `用户名已被使用`
- `注册失败，请稍后重试`

说明：

- 注册 API 不直接返回 session。
- 前端注册成功后使用现有登录流程自动登录，保持 AuthContext 结构简单。
- 如果注册成功但自动登录失败，前端显示“注册成功，请登录”。

### `POST /api/auth/reset-password`

用途：通过账户绑定的邀请码重置密码。

现有接口保持路径不变，但邀请码校验逻辑改变：

1. 校验用户名格式。
2. 校验新密码。
3. 通过 `profiles.username` 查找用户。
4. 将提交的邀请码 hash 后与 `profiles.invite_code_hash` 比较。
5. 不匹配则返回 `邀请码不正确`。
6. 匹配后使用 Supabase admin 更新 Auth 用户密码。

旧用户使用 `1145141919810`。

新用户使用当初注册成功时绑定的邀请码。该邀请码即使在 `invite_codes` 中已标记为已使用，仍可用于该账户的重置密码，因为它已经绑定到账户。

## 前端设计

### AuthContext

`Profile` 类型新增：

```ts
is_admin: boolean;
```

读取 profile 时选择：

```ts
user_id, username, is_admin
```

### 认证服务

`registerWithUsername` 改为：

- 本地校验用户名、密码、确认密码。
- 调用 `POST /api/auth/register`。
- 注册成功后调用现有 `loginWithUsername` 自动登录。

新增管理员邀请码服务：

- 从 Supabase session 读取 access token。
- 调用 `POST /api/auth/invite-codes`。
- 返回 code 和 expiresAt。

### 用户页

未登录：

- 登录、注册、忘记密码 tabs 保持。
- 注册 tab 的邀请码说明改为“请输入管理员分享的邀请码”。
- 注册提交后显示服务端返回的明确错误，例如已使用或已过期。

已登录普通用户：

- 显示当前用户名。
- 显示退出登录按钮。

已登录管理员：

- 在普通账户信息下显示管理员区域。
- 提供“生成邀请码”按钮。
- 生成后显示邀请码、过期时间和复制按钮。
- 邀请码只显示当前生成结果；刷新页面后不再从数据库恢复明文。

## 错误提示

注册时的邀请码错误需要区分：

- 不存在：`邀请码不正确`
- 已使用：`邀请码已被使用`
- 已过期：`邀请码已过期，请联系管理员重新获取`

重置密码时：

- 邀请码与该用户绑定码不匹配：`邀请码不正确`
- 用户不存在或更新失败：继续返回通用错误 `重置失败，请检查信息后重试`

管理员生成时：

- 未登录：`请先登录`
- 非管理员：`只有管理员可以生成邀请码`
- 失败：`邀请码生成失败，请稍后重试`

## 安全与隐私

- 不在数据库保存邀请码明文。
- 不在日志中输出邀请码、密码、token 或 service role。
- `service_role` 只在 Functions 和 Node server 环境变量中使用。
- 前端只使用 Supabase anon/publishable key。
- `is_admin` 存储在数据库 `profiles` 表，不使用用户可编辑 metadata 做权限判断。
- 管理员权限由服务端读取数据库确认，不能仅依赖前端显示。
- `invite_codes` 启用 RLS，浏览器端无直接读写权限。
- 注册 API 创建用户后如邀请码并发消费失败，需要尽力删除刚创建的 Auth 用户，避免孤儿账户。

## 测试计划

单元测试：

- 邀请码 hash helper 对同一 code 产生稳定 hash。
- 注册服务会调用 `/api/auth/register`。
- 注册成功后自动登录。
- 注册 API 区分邀请码不存在、已使用、已过期。
- 重置密码 API 使用 profile 绑定 hash 校验，而不是固定邀请码。
- 管理员生成 API 拒绝未登录和非管理员。
- 管理员生成 API 返回 code 和 12 小时过期时间。

组件测试：

- 普通已登录用户不显示管理员邀请码区域。
- `doritan` 或 `is_admin = true` 用户显示生成邀请码区域。
- 点击生成后显示邀请码和过期时间。
- 注册页显示已使用和已过期的邀请码错误。

数据库验证：

- `profiles` 存在 `is_admin` 和 `invite_code_hash`。
- `doritan` 的 `is_admin = true`。
- 其他 profile 的 `is_admin = false`。
- 现有 profile 的 `invite_code_hash` 非空。
- `invite_codes` 启用 RLS。
- 普通 authenticated 用户不能直接读取或写入 `invite_codes`。

全量验证：

- `pnpm exec vitest run`
- `pnpm exec tsc --noEmit`
- `pnpm build`
- Supabase schema/RLS 查询验证
- 本地或生产 smoke test：
  - 管理员生成邀请码。
  - 新用户用生成的邀请码注册成功。
  - 同一个邀请码第二次注册提示已使用。
  - 过期邀请码注册提示已过期。
  - 新用户用注册邀请码重置密码成功。
  - 旧用户用 `1145141919810` 重置密码成功。
  - `1145141919810` 不能注册新用户。

## 验收标准

- 数据库中可以区分管理员和普通用户。
- 只有 `doritan` 是管理员。
- 管理员可在个人主页生成、复制邀请码。
- 生成的邀请码 12 小时后不可注册。
- 生成的邀请码只能注册一次。
- 已使用邀请码再次注册时提示 `邀请码已被使用`。
- 已过期邀请码注册时提示 `邀请码已过期，请联系管理员重新获取`。
- 新注册账户会绑定使用的邀请码。
- 新账户重置密码必须使用绑定邀请码。
- 现有账户重置密码可以使用 `1145141919810`。
- `1145141919810` 不能再注册新账户。
- 前端不暴露 service role。
- 邀请码明文不保存到数据库。

## 后续不进入本阶段

- 管理员查看邀请码历史列表。
- 管理员撤销未使用邀请码。
- 管理员重置某个用户的绑定邀请码。
- 多管理员管理后台。
- 邀请链接形式的分享页。
- 定时任务物理删除过期邀请码。
