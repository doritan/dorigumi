# Dorigumi Subject Detail Bulk Episode And Metadata Design

日期：2026-06-30

## 目标

本次迭代增强番剧详情页的信息展示和集数状态操作能力，保持现有单集操作逻辑不变，同时加入更适合长篇番剧的批量操作。

目标包括：

- 在集数区加入自由多选模式，允许用户任意选择多集后批量标记为看过或取消看过。
- 保留单集按钮原有逻辑：非多选模式下点击单集仍打开单集操作面板。
- 简介优先显示中文版；没有中文版时再显示原文简介。
- 在角色区块下面新增制作团队区块。
- 在详情页醒目位置显示首播时间、每周更新时间和当前播出状态。
- 在同一信息区域显示是否完结；无法可靠判断时显示未知或不展示明确结论。

## 当前项目上下文

详情页实现位于 `src/pages/SubjectPage.tsx`。当前页面已经支持：

- 读取 `/api/subjects/:id` 的番剧详情。
- 显示封面、标题、评分、排名、热度、简介、集数、标签和角色。
- 登录用户可以设置追番状态。
- 登录用户可以单集标记或取消看过。
- 点击单集默认打开底部操作面板，再由“开始观看”进入播放页。

追番和已看集数持久化位于 `src/lib/following/followingService.ts`，当前使用 Supabase 表 `watched_episodes` 保存单集观看记录。本次设计复用该表，不新增数据库表。

Bangumi API 详情数据当前由 `functions/api/subjects/[id].ts` 聚合：

- `/v0/subjects/:id`
- `/v0/episodes?subject_id=:id&type=0&limit=200`
- `/v0/subjects/:id/characters`

本次需要扩展归一化类型和详情接口返回字段，而不是在页面中直接处理原始 API 结构。

## 数据设计

### 简介字段

现有 `AnimeCard.summary` 只保存一个简介字段，默认来自 Bangumi `summary` 或 `short_summary`。

本次扩展为：

```ts
summary?: string;
summaryOriginal?: string;
```

显示规则：

- 如果 `summary` 有内容，则显示 `summary`，并且不额外显示 `summaryOriginal`。
- 如果 `summary` 为空且 `summaryOriginal` 有内容，则显示 `summaryOriginal`。
- 如果两者都为空，则显示 `暂无简介`。

归一化规则：

- `summary` 保存可直接优先展示的中文简介或现有兼容简介。
- `summaryOriginal` 仅在上游能提供独立原文简介时保存。
- 如果上游同时提供中文简介和原文简介，页面只显示中文简介。
- 如果上游只提供一个简介字段，则保持当前兼容行为，将它作为 `summary` 展示，不制造一个不存在的“原文简介”。

### 制作团队字段

新增类型：

```ts
export type StaffPreview = {
  id: number;
  name: string;
  relation?: string;
  image?: string;
  career?: string[];
};
```

`AnimeDetail` 新增：

```ts
staff: StaffPreview[];
```

详情接口增加可降级的 staff 请求。若上游 staff 请求失败，返回空数组，不影响详情页主体加载。

展示规则：

- 制作团队显示在“角色”区块下面。
- 使用紧凑列表或小型网格，优先展示 `relation`，其次展示 `career`，再展示 `name`。
- 只展示前端已拿到的有效条目，不制造缺失信息。
- 无数据时不显示该区块。

### 播出信息字段

新增类型：

```ts
export type AiringStatus = "upcoming" | "airing" | "completed" | "unknown";

export type AiringInfo = {
  firstAirDate?: string;
  weekday?: number;
  weekdayLabel?: string;
  time?: string;
  status: AiringStatus;
};
```

`AnimeDetail` 新增：

```ts
airing?: AiringInfo;
```

字段来源：

- `firstAirDate` 优先使用 Bangumi subject `date` 或兼容字段 `air_date`。
- `weekday` 和 `time` 优先从 subject `infobox` 中的放送星期、放送时间、首播/放送开始等条目解析。
- `status` 通过可验证字段推导：
  - 首播日期在今天之后：`upcoming`。
  - 已有总集数，并且最后一集 airdate 已经过今天：`completed`。
  - 不将 `eps`/`total_episodes` 当作已播进度；它们只能作为集数元数据参考，不能单独触发 `completed`。
  - 已开播但未满足完结条件：`airing`。
  - 数据不足时：`unknown`。

显示文案：

- `upcoming`：未开播
- `airing`：连载中
- `completed`：已完结
- `unknown`：状态未知

如果没有首播或更新时间字段，不显示空占位；但如果 `status` 能判断，则仍显示状态。

## 交互设计

### 播出信息展示

在详情页 hero 信息区中，评分、排名、热度附近新增一个醒目的信息条或信息网格：

- 首播：`2026-07-04`
- 更新：`每周六 23:30`
- 状态：`连载中` 或 `已完结`

该区域应靠近标题和追番按钮，让用户进入详情页第一屏即可看到。

### 集数多选模式

集数区标题行调整为：

- 左侧：`集数`
- 右侧：`多选` / `完成`

默认模式：

- 点击单集仍打开现有底部操作面板。
- 底部操作面板仍包含“标记为看过 / 取消看过”“开始观看”“关闭”。

多选模式：

- 点击“多选”后进入选择模式。
- 点击任意集数只切换该集是否选中，不打开单集操作面板。
- 已看过状态继续使用当前品牌色高亮。
- 已选中状态使用额外边框、勾选标记或选中阴影，与“已看过”状态同时可见。
- 底部显示批量操作条：
  - `已选择 N 集`
  - `标记看过`
  - `取消看过`
  - `完成`

批量按钮行为：

- `标记看过`：对当前选中且尚未看过的集数批量写入 `watched_episodes`。
- `取消看过`：对当前选中且已看过的集数批量删除 `watched_episodes`。
- 操作成功后更新本地 `watchedEpisodeIds`，清空选中集数，保留多选模式或退出多选模式均可；推荐保留多选模式，方便连续操作。
- `完成`：退出多选模式并清空选中集数。

未登录行为：

- 未登录用户点击“多选”时跳转 `/user`，与现有追番按钮逻辑保持一致。
- 未登录用户仍可查看集数，但不能写入观看状态。

### 单集逻辑保留

非多选模式下，现有单集行为保持：

- 点击单集打开底部操作面板。
- 点击“标记为看过”写入一条 watched record。
- 点击“取消看过”删除该集 watched record。
- 点击“开始观看”进入 `/watch/:subjectId/:episodeId`。

多选模式不会改变播放入口；用户需要退出多选后才能通过单集面板进入播放页。

## 架构设计

### 类型层

修改 `src/types/anime.ts`：

- 新增 `StaffPreview`。
- 新增 `AiringStatus` 和 `AiringInfo`。
- `AnimeCard` 增加 `summaryOriginal?`。
- `AnimeDetail` 增加 `staff` 和 `airing?`。

### 归一化层

修改 `src/lib/bangumi/normalize.ts`：

- 新增 `normalizeStaff`。
- 新增 `normalizeAiringInfo` 或等价 helper。
- 扩展 `normalizeSubject`，保留原有字段兼容。
- 解析 `infobox` 时只处理已知 key，无法识别则忽略。

归一化 helper 要保持纯函数，方便 Vitest 覆盖。

### API 层

修改 `functions/api/subjects/[id].ts`：

- 保留现有三个请求。
- 新增 staff 请求，并在失败时降级为空数组。
- 将 `subjectRaw`、episodes 和 staff 一起传给归一化层，生成 `airing` 与 `staff`。

API 错误策略：

- subject 主请求和 episodes 请求失败仍视为详情加载失败。
- characters 和 staff 请求失败不阻断主详情。

### 页面层

修改 `src/pages/SubjectPage.tsx`：

- 增加多选模式状态：
  - `isSelectingEpisodes`
  - `selectedEpisodeIds`
- 增加批量操作 handler：
  - `markSelectedEpisodesWatched`
  - `unmarkSelectedEpisodesWatched`
- 单集点击 handler 根据模式分流：
  - 多选模式：切换选中。
  - 默认模式：打开单集 sheet。
- 新增播出信息展示组件或局部 JSX。
- 新增制作团队区块。
- 简介展示使用中文优先回退逻辑。

### 服务层

修改 `src/lib/following/followingService.ts`：

- 新增批量标记 helper：

```ts
export async function markEpisodesWatched(
  client: AppSupabaseClient,
  userId: string,
  subjectId: number,
  episodes: Episode[]
): Promise<void>
```

- 新增批量取消 helper：

```ts
export async function unmarkEpisodesWatched(
  client: AppSupabaseClient,
  userId: string,
  subjectId: number,
  episodeIds: number[]
): Promise<void>
```

实现策略：

- 批量标记使用 Supabase `upsert` 数组，复用 `user_id,subject_id,episode_id` conflict target。
- 批量取消使用 `delete().eq("user_id", userId).eq("subject_id", subjectId).in("episode_id", episodeIds)`。
- 空数组直接返回，不发起 Supabase 请求。

## 错误处理

用户可见错误保持中文：

- 批量标记失败：`批量更新观看记录失败，请稍后重试`
- 制作团队加载失败：不显示错误，只隐藏制作团队区块。
- 播出信息字段不足：不显示缺失字段或显示 `状态未知`。

批量操作失败时：

- 不修改本地 `watchedEpisodeIds`。
- 保留用户选择，方便重试。
- 在页面或批量操作条附近显示状态提示。

## 测试计划

### 归一化测试

扩展 `src/lib/bangumi/normalize.test.ts`：

- 中文简介存在时优先显示中文简介。
- 中文简介缺失时回退原文简介。
- staff 条目能归一化为 `StaffPreview`。
- 首播日期能归一化到 `airing.firstAirDate`。
- 已开播、未开播、已完结和未知状态能按规则推导。

### API route 测试

扩展 `functions/api/routes.test.ts`：

- subject route 聚合 staff 字段。
- staff 请求失败时详情仍返回成功，`staff` 为空数组。
- subject route 返回 `airing` 字段。

### 服务层测试

扩展 `src/lib/following/followingService.test.ts`：

- `markEpisodesWatched` 使用数组 upsert。
- `unmarkEpisodesWatched` 使用 `in("episode_id", ids)` 删除多集。
- 空数组不调用 Supabase。
- Supabase 返回错误时抛出中文错误。

### 详情页组件测试

扩展 `src/pages/SubjectPage.test.tsx`：

- 默认模式点击单集仍打开单集 sheet。
- 点击“多选”后进入选择模式。
- 多选模式点击单集不会打开 sheet，而是切换选中样式。
- 已选择 N 集文案正确。
- 点击“标记看过”调用批量标记 helper 并高亮选中集。
- 点击“取消看过”调用批量取消 helper 并移除高亮。
- 未登录点击“多选”跳转 `/user`。
- 简介优先显示中文简介，不同时显示原文简介。
- 没有中文简介时显示原文简介。
- 制作团队显示在角色下方。
- 首播、更新和完结状态显示在 hero 信息区。

### 样式测试

扩展 `src/styles/global.test.ts`：

- 多选操作条固定在安全区域上方。
- 已选中集数样式与已看过样式可以共存。
- 播出信息区不使用嵌套卡片。

## 验收标准

- 用户可以在详情页进入集数多选模式。
- 多选模式下可以任意选择多集。
- 多选模式下点击集数不会触发单集操作面板。
- 批量标记看过会更新 Supabase 和页面高亮。
- 批量取消看过会更新 Supabase 和页面高亮。
- 非多选模式下单集操作逻辑保持不变。
- 中文简介存在时只显示中文简介。
- 中文简介不存在时显示原文简介。
- 角色区块下方显示制作团队。
- 首播时间、每周更新时间和是否完结显示在详情页醒目区域。
- 无法判断的播出字段不制造假信息。
- 不新增数据库表。
- 相关单元测试、组件测试、类型检查和构建通过。

## 非目标

- 不实现范围选择、反选、全选或快捷键。
- 不改变追番状态枚举。
- 不新增播放能力。
- 不新增数据库迁移。
- 不引入新的 UI 库。
- 不在前端直接处理 Bangumi 原始响应的大量结构。

## 参考

- Bangumi API 文档：https://bangumi.github.io/api/
- Bangumi OpenAPI v0 schema：https://raw.githubusercontent.com/bangumi/api/master/open-api/v0.yaml
