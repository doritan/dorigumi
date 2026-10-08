# 底层优化复核与实施记录

复核日期：2026-10-08（UTC）。原始基线：`7091559153a344e25145a3316792c60a0291e9c3`。

用户已授权本次完成方案后实施三个批次并逐批推送 GitHub。使用独立分支
`codex/performance-optimization-20261009`，不合并 main、不触发部署、不修改数据库。
UI、CSS、文案、布局、动画、路由和业务排序保持。存在确定行为差异的候选如下明确列出。

## 当前版本验证

- Node 24.19.0，pnpm 11.19.0，锁文件安装；447 个应用测试、28 个 Python 测试通过。
- TypeScript、前端与 Node 服务构建通过；输出使用忽略的 `.cache/cloud-release/`。
- 原入口 JS 1,065.07 kB，gzip 319.19 kB；页面和 hls.js 静态引入。
- 本地请求桩和模拟数据只验证边界及计算潜力，不构成线上响应时间承诺。

## 候选与实施方案

### 1. 目录筛选和排序（第一批，优先级高）

依据：`functions/api/catalog.ts:39-43` 每页重新全量筛选、复制、排序；
`functions/_lib/animeCatalog.ts:17-19` 保留当前和上一快照。

实现：新增服务端目录查询助手，以快照对象为 WeakMap 键，再用标签、平台、
小写搜索词、排序及方向为查询键。标签仅在缓存键中排序副本。offset/limit 不入键。
LRU 同时限制查询条数、保存的卡片引用数和键长度；超预算结果不缓存。
仅保存现有卡片引用，命中后切片。对象身份避免同时间戳替换快照误命中。
不改现有比较器、409、预览搜索分支、后台刷新、响应字段、no-store 或磁盘快照。

收益：重复分页由每页筛选和排序变成一次计算后切片；首次查询、序列化仍有成本。
风险：键遗漏、快照失效错误、将降序反转实现升序会改变数量和顺序。
验证：完整分页 JSON 等价；AND 标签、平台及原文搜索；评分缺失/零/同分 ID；
当前/上一/更旧快照；同时间戳新对象；LRU/引用/键预算；预览分支；固定 30,000 条模拟数据多轮测量。

### 2. 详情请求并发共享（第一批，优先级高）

依据：`functions/_lib/subjectData.ts:18-28` 只有失败时的历史成功缓存；
完整详情分别读取 subject、episodes、characters、persons。

实现：共享单个 provider 的原始请求和 JSON 读取，不共享业务校验与整条 fallback 链。
键包含路径、token、备用配置及 provider。各调用方继续独立校验和 remember；
成败均按 Promise 身份清理。保持 6 秒请求超时、4xx 禁止备用、备用 URL 约束、
不转发凭据、24 小时/256 项历史缓存及来源标识。不增加成功 TTL 或额外重试。

收益：5 个同配置/路径的重叠有效调用可共享 1 个主源请求，备用也能共享。
行为差异：重叠调用共享同一响应，后来加入者共享更早请求的剩余超时预算。
顺序调用仍读取上游。历史缓存分支原有校验行为保持。
验证：并发请求数；配置隔离；不同校验器分别接受主源/转备用；4xx、无效 JSON、
超时、失败后重试、历史数据、主源恢复和完整详情部分失败。

### 3. 提醒读取（第二批，优先级高，错误路径例外已获授权）

依据：`FollowingUpdates.tsx:33-35` 已获取关注列表，`followingUpdates.ts:67-70`
通过 getSubjectUserState 再查询关注。提醒使用观看状态和播放进度决定 target/href/排序，不能删除。

实现：单独读取 watched_episodes 的 helper，仅替换提醒处的调用。保持 user_id、
subject_id、观看记录排序和错误、3 个工作线程、部分失败及账号切换。
不重构详情页 getSubjectUserState，避免改变其错误优先顺序。

收益：每番 Supabase 读取由 3 次降为 2 次，不含列表读取。
行为差异：冗余关注请求原先失败会让该提醒失败，删除后此路径消失。用户明确同意此小范围例外。
验证：固定输入的全部提醒字段和排序；请求数；最多 3 个番剧并发；集数/观看/进度失败；
停止后不启动新任务；重试、换账号、桌面/移动 DOM 和截图。

精简详情端点暂缓：完整接口仍返回原字段，不能将角色/人员置空。新端点是新契约，
仅获取 episodes 会移除 subject 失败路径；后续须复用内部读取并分别验证。
批量状态暂缓：不能全局 limit 后分组；必须每番最新进度、等待用户写入、保证 RLS、
分页和部分失败粒度，再用真实查询证据评估。

### 4. HLS 与路由加载（第二批拆 HLS，路由另行评估）

依据：`ResumePlayer.tsx:2` 唯一运行时 HLS 使用处为静态导入，`App.tsx:4-12` 所有页面 eager。

实现：共享动态 import Promise，非原生 HLS 时加载模块；同步返回 effect 清理，
卸载/切源后的迟到完成不能创建实例。保留 loadSource/attachMedia 次序和 destroy。
失败使用现有播放提示样式和“播放地址解析失败，请稍后重试。”文案，并调用已有可选播放错误回调。
正常路径保留全部 DOM 和续播占位。仅在确定需要引擎后加载，避免提前加载 MP4/iframe/原生 HLS。

收益：首页入口移除 HLS 模块，产物体积和实际模块请求可测。
行为差异：增加异步初始化、chunk 请求失败和首次 HLS 等待；不增加可见加载步骤。
验证：MP4、iframe、原生 HLS 不加载；HLS 初始化、自动播放、进度先后到达、切源、
加载期间卸载及失败清理；固定桌面/移动截图和 DOM。真实 Safari 不可由 Chromium/jsdom 代替。
路由懒加载后置：背景弹层双 Routes 的 Suspense 可能隐藏背景或改变焦点/加载流程。

### 5. 搜索取消（第二批，优先级高）

依据：`videoSources.ts:175-185` 只有 Promise.race，底层请求无 signal。

实现：每个关键词尝试内部拥有 AbortController，通过 fetcher 适配器向该次搜索的
所有请求传递 signal；保留已有信号。超时先返回原错误并取消尝试。
整个共享搜索组拥有这些控制器，不将单个调用方取消接到共享请求。

收益：超时后停止未完成请求及响应体读取，不承诺线上延迟提升。
风险：错归属导致其他调用者失败、取消下一次尝试、丢失合并结果。
验证：每次尝试 4 秒/SOTVLA 6 秒，不是整组期限；关键词顺序、OVA 变体、
来源顺序、重复共享、超时后重试、响应体 abort、成功结果合并及备用来源。

### 6. Context（第一批，优先级中）

依据：`FollowStatusContext.tsx:95-103,152` open、retry、value 每次重建；
statuses/busyIds 已 memo，卡片直接消费 Context。

实现：useCallback 稳定 retry/open，open 完整依赖 auth.status/userId/navigate/statuses/busyIds；
useMemo 构造 value。保留乐观更新、失败回滚、token、账号和路径检查，不普遍添加 React.memo。
收益：弹层及错误提示局部更新减少 Context 消费者渲染；用 React Profiler 实测。
风险：漏依赖造成旧状态或账号闭包；真实状态变更不能被屏蔽。
验证：开/关 sheet 的固定卡片 Profiler；真实保存/取消、失败回滚、重试、换账号及路由变化。

### 7. 搜索缓存和下载写入尾部（第二批，优先级中）

依据：搜索缓存只删除命中的过期 key，默认 fetcher 的桶长期存在；
`downloadManager.ts:181-192` 完成/失败后保留 writeTails，手动 delete 未清理。

实现：清扫所有过期条目、有限容量 LRU，保留 ready-only 和原 60 秒 TTL；
下载 await next 用 try/finally，仅尾部仍等于该 Promise 时删除，保留串行和原子 rename。
不淘汰播放代理会话。取消后立即删除与最终 persist 的现存竞态单独验证，
必要时删除等待 active.finished；不盲目删除仍在使用的队列。

收益：限制搜索结果驻留、释放已完成写入引用。
行为差异：容量淘汰可使 60 秒内重新请求并看到更新数据；删除等待后台收尾可能增加等待。
验证：TTL、容量、共享请求、旧 Promise 不删除新尾部、成功/失败后清理；取消/重试/
手动删除/活跃传输/过期清理；文件内容、保存次序、不会删除后重建。

### 8. 媒体流与冗余代码（第三批，媒体有条件、清理低优先级）

依据：`node-server.ts:261` 逐块 Buffer.from(value)。Node 支持 Uint8Array 写入，
但普通 ReadableStream 不保证缓冲区所有权。下载文件/tar、原生媒体和代理有不同生产者。
当前 Node24 实现的行为不能替代部署运行时契约。

决策：保持通用复制路径，先补字节一致性、offset、复用缓冲区、慢消费者、背压、断开、
HEAD/Range/响应头验证与隔离量测。未证明安全不删除复制，不报告收益。

确认可清理：无路由引用的 ComingSoonPage；只有测试引用的 scoreRecommendation 和
sortRecommendations 及专用测试；sourceSearchKeywords 空包装；SubjectPage 中没有
任何 loading/error 赋值的 sourceStatus 提示和类型。保留 SOTVLA OVA 关键词转换及组级错误 UI。
收益主要是维护性，已被 tree shaking 去除的代码不称运行速度优化。
验证：全仓库引用、推荐顺序、排序边界、来源弹层/错误/迟到响应、类型和构建。

## 后续候选复核（本次暂缓，低优先级）

- 图片搜索：`functions/_lib/imageSearch.ts:158` 顺序处理最多 6 个作品；作品内已有
  Promise.allSettled、最多 4 个候选和共享 read Promise，角色别名读取最多取 10 个额外角色。
  后续可用 2 个作品 worker、按原索引写回，保留作品/季/角色顺序、部分失败、截断标志与
  `functions/api/image-search.ts:51` 的整体 60 秒期限。并发可能改变期限内完成的作品和限流概率，
  不能认定完全等价；先用可控延迟、失败与限流桩验证并测上游负荷。
- 用户资料：`src/contexts/AuthContext.tsx:57,139,154,177,207` 的初始化、auth 事件、登录及刷新
  都能调用同一读取。后续只共享同 client/userId 的重叠读取，完成后清理，不加 TTL；
  显式刷新不能拿到已失效的旧账号响应。需要先记录实际重叠次数，验证账号切换、signOut、
  手动刷新与资料失败仍回 null，再决定收益是否值得引入状态。
- 下载列表：`src/pages/DownloadsPage.tsx:29-40` 在请求结束后等 3 秒再轮询，
  轮询自身不会因慢请求无限重叠；`action:53` 的操作后刷新可以与轮询重叠。
  后续只考虑同 client/账号的 in-flight 共享，操作后的读取可能需要等待旧读取后再刷新，
  避免返回操作前状态。保持原轮询时机；间隔调整会改变及时性，应另行评估。
- 最新播放进度索引：只读证据及后续门槛见下节，本次不生成迁移。

## 数据库只读证据

已用连接的 Supabase 核实项目并查询 pg_indexes，未读取用户业务行：
playback_progress 有 (user_id, subject_id, episode_id) 主键和 (user_id, updated_at DESC)
recent 索引，未发现候选 (user_id, subject_id, updated_at DESC)。
使用全零虚拟 UUID、subject_id=42 的非 ANALYZE EXPLAIN 选择 recent 索引，按 subject_id 过滤。
这不是代表性用户/RLS/真实耗时测量，不能证明瓶颈或索引收益。本次不生成迁移、不改数据库。
后续需经授权的代表性工作负载和 RLS 执行计划、扫描行数、写放大/空间成本后决定。

## 分批门禁与回退

每个批次独立修改、补必要行为边界测试、运行相关测试及全量 Vitest、Python、typecheck、
隔离生产构建、git diff 审查，再提交和推送优化分支。涉及渲染/加载复用固定数据，比较
桌面/移动 DOM、截图和交互。记录每批 SHA；回退使用独立 revert 提交，禁止 force push。
main 的 push 会触发部署，本次不推送 main。

## 实施证据

第一批：目录查询缓存、原始 provider 并发共享、Context callback/value 稳定化已完成。
460 个应用测试、28 个 Python 测试通过，typecheck 和隔离前后端构建通过；独立只读审查通过。
固定 24 个消费者的 React Profiler 对比原提交：打开及关闭 sheet 各从 24 次消费者提交降至 0 次，
实际追番变化继续触发更新。Chromium 的 1440×1000 和 390×844 固定数据检查覆盖 5 条页面路由、
提醒、追番 sheet、背景详情弹层及返回；16 组 DOM 完全一致，14 组截图逐像素一致，另两组仅
头像边缘 56/71 个低强度像素差异（各低于 0.005%，通道最大差 9），CSS 没有变更。

`node scripts/benchmark-catalog.mjs`：Node24、30,000 张固定模拟卡片、50 页、7 轮，
全部 350 页序列化结果一致。重复筛选排序中位数 369.99 ms，缓存路由处理含 Response 读取
中位数 15.47 ms。该实验不包含数据库或网络，不能外推线上提升。
5 个相同并发详情调用在请求桩测试中只产生 1 次主源请求，完成后的下一次调用仍访问主源。

第二批：独立完成提醒观看读取、HLS 按需加载、搜索超时取消、搜索缓存清理和下载写入尾部清理。
492 个应用测试（60 个文件）、28 个 Python 测试、typecheck 和隔离前后端构建通过；只读审查通过。
首屏入口 JS 从 1,065.07 kB / gzip 319.19 kB 降为 556.03 kB / gzip 161.09 kB；
另有按需 HLS chunk 508.78 kB / gzip 157.30 kB。这是构建产物测量，不代表线上首屏时间提升。

Chromium 151 的桌面/移动固定数据检查：16 组 DOM 完全一致，10 组截图逐像素一致，
另 6 组低强度像素差异每组低于 0.005%，最大通道差 9；焦点恢复、Escape、背景路由和返回正常。
真实本地 14 秒 H.264 MP4/HLS 媒体：MP4、iframe、原生 HLS 不请求引擎 chunk，
续播至保存的 4 秒并自动播放（浏览器测试启用允许自动播放的策略）。
该 Chromium 支持原生 HLS；仅将 canPlayType 对 HLS 的返回改为空，再验证实际 hls.js 的
MSE/blob 播放、4 秒续播、迟到模块完成时不请求媒体及离开后资源清理。引擎没有被 mock。
真实 Safari 尚未验证；原生分支单元测试与 Chromium 不能替代 Safari 实机。

搜索缓存限制为 128 组、4,096 个结果引用、8,192 个 key 字符，按读写活动清扫到期条目；
这是数量预算，不是固定字节内存上限。共享请求由组持有，每关键词 4 秒/SOTVLA 6 秒到期中止底层请求。
下载保存成功/失败均释放尾部引用，旧 Promise 不清除新队列；串行、原子文件内容和失败后恢复通过。
取消后删除现在等待后台最终保存并重检，避免目录被重建；两种并发重试注册顺序均拒绝误删恢复任务。
删除等待是明确的时序变化。最终重检与 rm 之间原有的删除/新重试/新传输竞态仍存在，
本次没有扩大为完整任务锁重构，也不宣称消除了所有删除并发问题。

第三批：确认的无引用代码、空包装及不可达分支已清理；现有业务排序和组级片源错误保持。
通用媒体复制保留，只导出内部 writer 供验证，没有改变 HTTP 字段或传输实现。
499 个应用测试（61 个文件）、28 个 Python 测试、typecheck、隔离前后端构建及只读复查通过。
测试数量相对第二批是新增 11 个媒体契约测试、删除 4 个仅对应已删除函数的测试。

媒体测试覆盖非零 byte offset、生产者复用缓冲区时排队数据保持、drain 前不读取下一块、
读取中/等待 drain 时断开取消、锁与监听器清理、bodyless 和上游错误。
真实本地 HTTP 转发验证 4 MiB 固定字节流及 Range 子集的 SHA256、状态和响应头，客户端初始暂停
20 ms 并实际触发背压。它验证预先构造的 HEAD/206 Response，不代替路由 Range 解析；
Range/HEAD 路由继续由 nativePlayback/downloadManager 的现有测试回归覆盖。
没有测持续限速消费者的内存，没有减少媒体复制，不报告该项优化收益。

`node scripts/benchmark-media.mjs`：Node24、32 MiB 固定字节流、256 KiB 块，预热 1 次后 5 轮，
全部字节/哈希相同、每轮 128 次写入及背压，中位墙钟 83.66 ms；初始暂停客户端 50 ms 的一轮
126.94 ms。该记录单独执行，没有并行启动本次测试/构建；客户端 SHA256 与服务端在同一进程。
这是现有复制路径的本地基线，不隔离复制成本，不包含磁盘、上游或线上性能。

最终桌面/移动固定数据扩展到 20 组页面状态，加入片源选择及片源失败提示，20 组 DOM 完全一致。
可复现脚本的最终运行有 19 组截图逐像素一致，桌面播放页仅 85 个低强度像素有差异
（0.0059%，最大通道差 4），通过预设的小于 0.01%、通道差不超过 12 的比较门槛。
片源弹层的元素几何与计算样式一致。测试统一指针并仅在测试中禁用动画，生产 CSS/动画没有修改。
真实 MP4、原生 HLS 和 hls.js/MSE 的第三批回归通过；Safari 实机仍未验证。
最终入口 JS 555.80 kB / gzip 161.06 kB，HLS chunk 508.78 kB / gzip 157.30 kB。

## 可复现的检查与回退

```sh
XDG_DATA_HOME="$PWD/.cache/xdg-data" pnpm exec vitest run --maxWorkers=1
python -m unittest discover -s scripts/tests -p 'test_*.py'
pnpm typecheck
node .migration/build.mjs
node scripts/benchmark-catalog.mjs
node scripts/benchmark-media.mjs
```

浏览器脚本 `scripts/check-performance-ui.mjs` 使用纯合成账号/数据，拦截本项目的 Supabase 与 API
请求，不读取真实用户记录。它需要与前端构建相同的公开 VITE_SUPABASE_URL，以及可用的 Chromium。
在原始提交的隔离 checkout 构建并保存 baseline-dist 后，分别预览基线和当前 `.cache/cloud-release/dist`。
当前环境使用 4173/4174 两个本地端口和 `/usr/bin/chromium`。截图比较需要 Python Pillow。
真实媒体 fixture 可用 ffmpeg 在忽略目录创建（命令只覆盖这些合成文件）：

```sh
mkdir -p .cache/performance/media
ffmpeg -y -hide_banner -loglevel error -f lavfi -i testsrc=size=320x180:rate=25 -t 14 -c:v libx264 -pix_fmt yuv420p -g 50 -keyint_min 50 -sc_threshold 0 -hls_time 2 -hls_list_size 0 .cache/performance/media/index.m3u8
ffmpeg -y -hide_banner -loglevel error -f lavfi -i testsrc=size=320x180:rate=25 -t 14 -c:v libx264 -pix_fmt yuv420p -movflags +faststart .cache/performance/media/video.mp4
DORIGUMI_TEST_CHROMIUM=/usr/bin/chromium node scripts/check-performance-ui.mjs baseline http://127.0.0.1:4173
DORIGUMI_TEST_CHROMIUM=/usr/bin/chromium node scripts/check-performance-ui.mjs batch3 http://127.0.0.1:4174 --media
python scripts/compare-performance-ui.py batch3
```

第一批检查点为 `8634ce3`，第二批为 `5ac315b`。第三批运行代码及媒体测试范围为
`5ac315b..d784b90`，检查脚本和最终记录另有提交。完整最终检查点见 GitHub 分支头及交付消息。
回退可从所需检查点创建恢复分支；要保留后续改动时，在新分支 revert 明确批次的提交区间、
运行同样门禁后提交。不要 reset 共享分支或 force push。实际部署版本需另行按发布流程切换，
本次 GitHub 推送没有修改线上发布。
