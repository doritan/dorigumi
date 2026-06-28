# Dorigumi 第一阶段设计

日期：2026-06-28

## 目标

Dorigumi 第一阶段先做成一个中文、深色模式、移动端优先的动漫浏览网站。核心目标是把 Bangumi 的番剧浏览体验跑通：

- 首页推荐 / 热门番剧。
- 按番名搜索。
- 本周时间表。
- 番剧详情。
- 集数按钮跳转到播放占位页。

登录、注册、Supabase 追番、用户状态、Cloudflare Turnstile 人机验证不进入第一阶段实现。它们只保留入口和“即将开放”页面，保证后续功能接入时导航结构不用重做。

## 已确认决策

- 前端：React + Vite。
- 托管：Cloudflare Pages。
- API 层：Cloudflare Pages Functions，统一放在 `/api/*`。
- 番剧数据来源：Bangumi 官方 API。
- 浏览器端不直接携带 Bangumi 私人 token 请求 Bangumi。
- 首页推荐逻辑：混合推荐，优先近期 / 当季放送番剧，再按热度和评分综合排序。
- 界面语言：中文。
- 主题：默认深色模式。
- Logo：使用 `D:\dorigumi\dorilogo.png`，实现时复制到站点 public 资源目录，并完整显示原图。
- 评论区：可选功能。能稳定从 Bangumi 查询到 BBCode 评论时才显示；查询不到或接口不稳定时，不显示评论区。

## 当前项目状态

实际 Git 仓库位于 `D:\dorigumi\dorigumi`。设计时仓库内只有：

- `.gitattributes`
- `.gitignore`
- `LICENSE`

当前 logo 文件位于仓库外的 `D:\dorigumi\dorilogo.png`。它是黑底宽图，包含完整 `dorigumi` 字样和角色图。实现时应复制到类似 `public/dorilogo.png` 的位置。

## 信息架构

### 全局外壳

应用是移动端优先的单页应用，包含固定的顶部和底部导航。

顶部区域：

- 中间始终显示完整 `dorilogo.png`。
- 点击 logo 返回首页推荐页 `/`。
- 右上角显示搜索图标和用户图标。

底部导航：

- `推荐`
- `时间表`
- `追番`

移动端底部导航固定在底部；桌面端可以继续保留底部导航，也可以等价地展示在更适合宽屏的位置，但入口必须一致。

### 页面路由

`/`

- 默认首页。
- 展示混合推荐番剧。
- 点击任意番剧封面或卡片进入详情页。

`/search`

- 从右上角放大镜进入。
- 输入番名后按回车搜索。
- 搜索结果支持按 `匹配程度`、`热度`、`评分` 排序。

`/schedule`

- 时间表页。
- 顶部有星期切换。
- 展示本周某一天更新的番剧。
- 支持按 `热度`、`评分`、`匹配程度` 排序。

`/following`

- 第一阶段为追番占位页。
- 显示中文提示：追番功能将在登录系统上线后开放。

`/user`

- 第一阶段为用户占位页。
- 显示中文提示：登录系统开发中。

`/subject/:id`

- 番剧详情页。
- 展示番名、封面、简介、元数据、集数按钮、标签、角色，以及可选评论区。

`/watch/:subjectId/:episodeId`

- 播放占位页。
- 展示番名、集数、封面（如可用）和 `播放功能后续开放`。

## UI 设计

### 视觉方向

整体参考 `https://anime.girigirilove.com` 的紧凑内容排布，但使用 Dorigumi 自己的深色品牌风格。首页第一屏应该直接出现番剧内容，不做营销式 hero 页面。

默认深色模式：

- 页面背景：接近黑色或深炭灰。
- 内容面板：比背景略浅的深灰。
- 主强调色：取自 logo 的青绿色。
- 辅助强调色：少量蓝色、粉色、琥珀色，只用于状态和细节。
- 文字：高对比中文排版。

避免大面积渐变、装饰光球、漂浮卡片堆叠，以及过度营销化的首屏。

### Logo 规则

`dorilogo.png` 必须完整显示原图。

实现要求：

- 用 `<img>` 渲染。
- 使用 `object-fit: contain`。
- 保持原始宽高比例。
- 不裁切、不遮罩、不模糊、不重新上色。
- 不只截取角色或文字部分。
- 不把 logo 当背景图铺在容器里。
- 小屏幕只做等比缩放，不能丢失任何边缘内容。
- 点击 logo 返回 `/`。

### 移动端

手机竖屏是主要适配目标：

- 顶部栏紧凑固定。
- 底部导航方便拇指点击。
- 推荐、搜索、时间表优先使用双列封面网格。
- 标题最多两行。
- 评分、排名、热度放在卡片下方的小信息行。
- 排序按钮按需求放在右下角，移动端以浮动按钮呈现。

手机横屏不能让 logo 占用过高空间，内容仍需可读。

### 平板和桌面

iPad 和桌面端使用居中限宽内容区：

- 推荐和搜索页使用更多列封面网格。
- 详情页顶部使用左右布局：左侧封面，右侧标题、简介、元数据。
- 集数、标签、角色、可选评论区放在详情页下方。
- 桌面 16:9 和 16:10 下不能出现导航、logo、内容互相重叠。

### 中文文案

所有用户可见文案必须是中文，包括导航、按钮、空状态、加载状态、错误提示、排序选项和占位页。

常用文案：

- `推荐`
- `时间表`
- `追番`
- `搜索番剧`
- `按匹配程度`
- `按热度`
- `按评分`
- `暂无结果`
- `加载失败，请重试`
- `播放功能后续开放`
- `登录系统开发中`

## 数据与 API 设计

前端只调用 Dorigumi 自己的 `/api/*`。Cloudflare Pages Functions 负责请求 Bangumi、缓存、排序和数据标准化。

### `GET /api/recommendations`

首页推荐接口。

建议逻辑：

- 拉取近期 / 当季动画。
- 只保留 Bangumi 类型 `2`（动画）。
- 综合播出日期、收藏热度、评分排序。
- 尽量排除没有可用封面的条目。
- 返回统一的番剧卡片结构。

### `GET /api/search?q=&sort=match|heat|score`

搜索接口。

Bangumi 参考：

- `POST /v0/search/subjects`
- `filter.type = [2]`
- Bangumi 排序包含 `match`、`heat`、`rank`、`score`

Dorigumi 排序映射：

- `match` -> `匹配程度`
- `heat` -> `热度`
- `score` -> `评分`

### `GET /api/schedule?weekday=&sort=heat|score|match`

时间表接口。

Bangumi 参考：

- `GET https://api.bgm.tv/calendar`
- 返回结构按星期分组，包含 `weekday` 和 `items`

Dorigumi API 负责：

- 标准化星期 id 和中文名称。
- 按选中的星期过滤。
- 按热度、评分或匹配程度排序。
- 默认排序可尽量贴近 Bangumi 原始顺序。

### `GET /api/subjects/:id`

详情页聚合接口。

建议上游请求：

- `GET /v0/subjects/:id`
- `GET /v0/episodes?subject_id=:id&type=0`
- `GET /v0/subjects/:id/characters`

返回内容：

- 番剧 id。
- 中文标题，缺失时回退到原名。
- 原名。
- 封面。
- 简介。
- 播出日期和平台。
- 评分和排名。
- 收藏数据。
- 标签。
- 主要角色。
- 集数列表。

### `GET /api/subjects/:id/comments`

可选评论接口。

如果能稳定查询到 Bangumi 番剧评论，并且返回 BBCode 字符串，则返回评论数据。如果查询不到或接口不稳定，前端不显示评论区，不显示损坏占位。

## 标准化类型

番剧卡片：

```ts
type AnimeCard = {
  id: number;
  title: string;
  originalTitle: string;
  cover: string;
  date?: string;
  score?: number;
  rank?: number;
  heat?: number;
  summary?: string;
  tags: string[];
};
```

番剧详情：

```ts
type AnimeDetail = AnimeCard & {
  platform?: string;
  totalEpisodes?: number;
  episodes: Episode[];
  characters: CharacterPreview[];
  collection?: {
    wish: number;
    doing: number;
    collect: number;
    onHold: number;
    dropped: number;
  };
};
```

集数：

```ts
type Episode = {
  id: number;
  sort: number;
  name: string;
  nameCn?: string;
  airdate?: string;
};
```

## BBCode 评论渲染

Kazumi 文档和实现说明：Bangumi 评论区内容可能是 BBCode 字符串，Kazumi 使用 ANTLR v4 解析，再用 RichText 显示。

Dorigumi 是 React 网站，因此采用同样的架构思路，但不照搬 Flutter / Dart 实现：

1. 将 BBCode 解析为安全 token。
2. 将 token 渲染成 React 节点。
3. 不使用 `dangerouslySetInnerHTML` 渲染评论内容。

第一阶段支持：

- `[b]...[/b]`
- `[i]...[/i]`
- `[u]...[/u]`
- `[s]...[/s]`
- `[quote]...[/quote]`
- `[mask]...[/mask]`
- `[url]...[/url]`
- `[url=https://example.com]...[/url]`
- `[user=name]display[/user]`
- `[img]https://...[/img]`
- `[photo]https://...[/photo]`
- `[size=10]...[/size]`
- `[color=grey]...[/color]`
- `(bgm35)` 这类 Bangumi 表情
- `(musume_07)` 这类娘表情
- `(TAT)`、`(=A=)`、`(=w=)`、`(LOL)` 等常见字符表情

未知标签或格式错误的 BBCode 降级为纯文本。

渲染行为：

- 链接在新标签页打开，并设置安全的 `rel`。
- 图片限制最大尺寸，避免撑破评论布局。
- `mask` 默认隐藏，点击后显示。
- `quote` 使用弱化颜色和引用样式。
- `color` 只允许安全命名颜色和合法 hex。
- `size` 限制在安全范围内。
- 表情映射已知时显示 Bangumi 表情图片，未知时保留原文本。

## 错误处理

用户不应看到原始上游错误。

API 层：

- `/api/*` 返回统一 JSON 错误。
- 错误文案面向中文用户。
- 记录调试所需信息，但不记录 token。

前端：

- 首次加载显示骨架屏或轻量加载状态。
- 搜索未输入时显示 `输入番名后按回车搜索`。
- 无结果显示 `暂无结果`。
- 上游失败显示 `加载失败，请重试`。
- 详情页局部失败时不影响主要内容：
  - 角色失败：隐藏角色区或显示小型重试状态。
  - 评论失败：直接不显示评论区。
  - 集数失败：保留详情主体，并显示集数加载失败提示。

## 缓存

Cloudflare Functions 应尽量缓存 Bangumi 响应。

建议：

- 推荐页：30 到 60 分钟。
- 时间表：30 到 60 分钟。
- 搜索：按查询和排序缓存 5 到 15 分钟。
- 详情：10 到 30 分钟。
- 集数和角色：10 到 30 分钟。
- 评论：如果实现，短缓存或不缓存，取决于接口稳定性。

缓存键必须包含路由、查询词、subject id、星期和排序方式等参数。

## 安全与隐私

- Bangumi 私人 token 不进入前端代码。
- 如果使用 Bangumi token，放在 Cloudflare 环境变量里。
- 不记录 token。
- 前端只接收标准化后的数据。
- BBCode 链接做安全处理。
- 不把 Bangumi 评论当 HTML 直接渲染。
- 第一阶段不接入 Supabase 和 Turnstile 运行时代码。

## 第二阶段预留

第二阶段加入：

- Supabase 登录和注册。
- 安全密码处理，不明文存储。
- 记住我 / 持久会话。
- Cloudflare Turnstile 登录和注册验证。
- 用户追番列表。
- 追番状态：
  - `在看`
  - `想看`
  - `搁置`
  - `看过`
  - `抛弃`
- 详情页设置追番状态。
- 登录后的用户页。

后续 Supabase 建议：

- 优先使用 Supabase Auth，而不是自己手写密码登录系统。
- 资料表与认证凭据分离。
- 追番表用用户 id + Bangumi subject id 关联。
- 用户数据表启用 RLS。

## 测试计划

单元测试：

- Bangumi 番剧卡片标准化。
- 时间表标准化。
- 匹配程度、热度、评分排序。
- 详情数据标准化。
- BBCode 核心标签解析。
- 错误 BBCode 降级为文本。
- BBCode 渲染不使用原始 HTML 注入。

集成测试：

- mock `/api/recommendations`。
- mock `/api/search`。
- mock `/api/schedule`。
- mock `/api/subjects/:id`。
- 覆盖加载、成功、空结果和失败状态。

响应式验证：

- 手机竖屏。
- 手机横屏。
- iPad 竖屏。
- iPad 横屏。
- 桌面 16:9。
- 桌面 16:10。

重点检查：

- logo 完整显示且不裁切。
- 底部导航不遮挡内容。
- 搜索页面可用。
- 排序按钮可点击。
- 封面网格不跳动。
- 详情页内容不重叠。
- 集数按钮可点击。

## 验收标准

第一阶段完成时应满足：

- 网站能本地运行。
- 首页默认是 `推荐`。
- 首页显示真实或成功标准化后的 Bangumi 番剧数据。
- 右上角搜索入口可用。
- 搜索支持回车触发。
- 搜索结果支持 `匹配程度`、`热度`、`评分` 排序。
- 时间表支持星期切换。
- 时间表支持 `热度`、`评分`、`匹配程度` 排序。
- 点击番剧封面或卡片进入详情页。
- 详情页显示番名、完整封面、简介、元数据、集数、标签和角色。
- 集数按钮进入播放占位页。
- `追番` 和 `用户` 入口显示中文即将开放页面。
- UI 默认为深色模式。
- 所有用户可见文案为中文。
- `dorilogo.png` 作为完整原图显示，不裁切。
- 评论不可用时，不出现损坏的评论区。

## 参考资料

- Bangumi OpenAPI: https://github.com/bangumi/api/blob/master/open-api/v0.yaml
- Bangumi calendar: https://api.bgm.tv/calendar
- Cloudflare Pages Functions: https://developers.cloudflare.com/pages/functions/
- Kazumi BBCode 文档：`C:\Users\Xinran Wang\Downloads\BBCode 解析 - Kazumi 文档 - Kazumi 官网.html`
- Kazumi BBCodeWidget: https://raw.githubusercontent.com/Predidit/Kazumi/main/lib/bbcode/bbcode_widget.dart
- Kazumi BBCode 语法: https://raw.githubusercontent.com/Predidit/Kazumi/main/assets/bbcode/BBCode.g4
