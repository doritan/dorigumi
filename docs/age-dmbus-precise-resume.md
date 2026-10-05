# AGE 与动漫巴士精确续播

2026-10-05：已发布并通过动漫巴士生产播放验收；AGE 的生产出站连接仍受阻，原生续播保持关闭。实施依据为用户提供的《AGE 与动漫巴士精确续播实施方案》。

## 播放与记录

- AGE、动漫巴士优先请求 Node 原生解析接口。开关未启用、解析不支持或媒体校验失败时使用原 iframe，并显示“此线路仅记录集数，暂不支持按时间续播”。Cloudflare Pages 没有 Node 接口时沿用原解析路径。
- 成功时由本站 `<video>` 播放 MP4，复用 `playback_progress` 保存秒数；每次保存实际 `source_episode_url`。每集保留最近一次精确进度，无数据库迁移。
- 只有来源、资源详情和分集 URL 一致才恢复保存的秒数。旧记录缺少分集 URL 时仅对默认线路尝试兼容续播，并显示说明；手选线路不使用这类旧时间。
- 主动切源允许使用当前播放头近似接续，界面提示线路可能存在时间差。切集清空该时间；距片尾不足 5 秒从头播放。
- 非零断点须在 `seeked` 后核对实际 `currentTime`，确认后再尝试自动播放。同一跳转期间的元数据/可播放事件不会额外消耗次数或取消正在进行的 seek；按 8 秒间隔等待或重试，最多 3 次，失败不保存暂时的零秒。
- 大约每 10 秒同步；暂停、拖动完成、结束、隐藏页面、离页和卸载时补充保存。突然终止浏览器仍可能丢失未成功同步的秒数。
- iframe 不覆盖已有精确记录，即使它属于另一线路；没有精确记录时只保存时间为 `null` 的最近打开记录。读取进度失败时也不使用 iframe 访问覆盖未知记录。
- 原生媒体失败自动重新解析一次，携带最近观察到的播放头；再次失败使用 iframe。用户手动刷新可重新尝试。鉴权失败显示重新登录提示。

## Node 接口与限制

| 接口 | 行为 |
| --- | --- |
| `POST /api/video-sources/native/resolve` | Bearer 令牌通过 Supabase `auth.getUser` 验证；仅接收 `sourceId` 和合法公开分集页 `episodeUrl`。返回原生会话路径或 iframe。 |
| `GET /api/video-sources/native/stream/<session>` | 使用随机 32 字节会话标识，可反复请求单段 Range；不接受客户端指定的媒体地址或请求头。 |
| `HEAD /api/video-sources/native/stream/<session>` | 查询媒体响应头，不转发响应体。 |

共享 [`resolveEpisodeMedia`](../server/videoDownloadResolver.ts) 从隔离、开启沙箱的 Playwright Chromium 中发现媒体，不复制下载解析器。原生播放只选择时长至少 180 秒且已读到视频尺寸的 MP4，排除下载原有的短视频兼容回退。下载入口和开关继续独立工作。

只接受 HTTPS 的 `*.tc.qq.com` MP4；禁止 URL 凭据、非标准端口和非公网地址。每次请求及每个重定向重新校验。创建会话前请求 `bytes=0-31`，校验 `206`、字节范围及 MP4 `ftyp` 文件头。签名媒体地址和采集的请求头只留在服务端内存，不写入播放记录，不返回浏览器。

会话有效期 30 分钟，全站最多 100 个、每用户最多 2 个；同一集刷新可替换空闲旧会话，连续选集可回收最早的空闲会话。原生解析全站最多 2 个并发，每用户最多 1 个。传输每会话最多 2 个、每用户最多 4 个、全站最多 16 个；达到限制返回 `429`。解析限制 60 秒，媒体响应头等待限制 15 秒。服务器重启会清空会话。

媒体响应流式透传 `200`、`206`、`416` 与相关内容头，验证返回的字节范围。拒绝多段或无效 Range；过期或关闭来源的会话返回 `410`。浏览器取消读取或 HTTP 连接关闭会取消上游请求，并释放传输名额。响应均为 `Cache-Control: private, no-store`。不整集读入内存，也不保存视频文件。

## 启用与回滚

两个运行时开关默认关闭，和下载开关、前端构建配置独立：

| 变量 | 当前默认值 |
| --- | --- |
| `DORIGUMI_AGE_NATIVE_PLAYBACK_ENABLED` | `false` |
| `DORIGUMI_DMBUS_NATIVE_PLAYBACK_ENABLED` | `false` |

配置示例见 [`deploy/cloud.env.example`](../deploy/cloud.env.example)。开启前先在生产网络验证相应来源的公开页面、播放器、静态资源、两集 MP4、中途 Range、连续播放和媒体地址重新获取。先验收动漫巴士；AGE 需单独复测此前的生产连接超时。还需配置服务端 Supabase 鉴权与 `DORIGUMI_CHROMIUM_PATH`，保持 Chromium 沙箱和 TLS 验证。

启用时，将 [`deploy/nginx-dorigumi.conf`](../deploy/nginx-dorigumi.conf) 中原生媒体路径的独立 location 合并到实际 Nginx 配置：关闭该路径访问日志与响应缓冲，避免记录会话凭据、避免把视频缓存在代理。普通应用发布包不会替换生产 Nginx 配置。

工作流在实际媒体验收后运行 `scripts/configure-native-playback.py`，只启用报告中通过两集、桌面/手机宽度、秒数恢复和连续播放门禁的来源。它只修改实际应用的 Nginx 站点文件，新增 `/home/ubuntu/dorigumi/native-playback.env` 和 systemd 的 `99-native-playback.conf`；该独立环境文件覆盖主 `.env` 中的播放开关，不读取或改写数据库密钥。每次修改保留配置备份，执行 `nginx -t`、重启服务并重新验证页面、静态资源和 API；失败恢复原配置并重启。未知的 Nginx 布局或不完整验收报告会停止启用。

发布工作流通过 `scripts/check-native-release.sh` 在服务器运行隔离验收进程，使用共享媒体解析器、Range 会话及实际 `ResumePlayer` 组件。每站解析两集并重新获取第一集，验证文件头、中途 Range、416、1280px/390px 播放、跳到中点、保存后重新挂载恢复，以及恢复后连续播放 30 秒。进度仅保存在验收浏览器 localStorage，不写用户数据库；它验证真实浏览器与媒体行为，不能替代登录用户的数据库同步验收。报告和截图保存为 Actions artifact。验收进程的开关不影响生产服务；未通过的来源须保持关闭。

在 `native-playback.env` 中关闭对应开关并重启服务可恢复 iframe 路径，已有播放进度无需删除；新解析不再启动该来源的原生会话。配置修改前的备份保存在服务器 `incoming/native-settings-<release>`，应用旧版本也继续保留。

## 验证记录

- `XDG_DATA_HOME="$PWD/.cache/xdg-data" pnpm exec vitest run --maxWorkers=1`：45 个测试文件、329 项测试通过（已合并主分支首页调整）。覆盖原生接口鉴权、输入约束、MP4 文件头、Range/HEAD/416、重定向、过期和并发限制、空闲会话回收及解析期间并发变化、取消传输、共享解析器、线路匹配、保存与恢复、失败重解析和 iframe 记录保护；其他来源的 HLS 保留原续播行为。
- `node .migration/build.mjs`：TypeScript、前端和 Node 生产构建通过，公开 Supabase 配置与后端密钥隔离检查通过。构建输出为 `.cache/cloud-release/`。
- `python3 -m unittest discover -s scripts/tests -p 'test_*.py' -v`：26 项部署工具测试通过，包括原生解析鉴权、路由上线检查、仅启用通过的来源，以及 Nginx/服务配置失败回滚。
- 本地运行构建后的 Node 服务：首页及引用 JS/CSS 返回 `200` 与预期 MIME；匿名原生解析返回 JSON `401`，无效媒体会话返回不缓存的 JSON `410`，错误方法和未知 API 返回 JSON `404`。
- 已生成本地 MP4 并准备桌面/390px 浏览器验证，但 Chromium 在启动阶段失败：沙箱辅助程序所有者配置不正确，用户命名空间也不可用。没有取得真实浏览器播放或截图结果。
- 当前托管网络未放行 AGE、动漫巴士及相关媒体/播放器主机，本地没有生产 SSH 身份。已确认 GitHub Actions 的独立 runner 配有生产发布身份，且此前发布成功；本次真实媒体与浏览器验收通过该 runner 执行。

自动化用受控测试数据验证契约与事件流程，不构成第三方站点或生产播放成功的证明。

## 生产验收结果（2026-10-05）

[生产发布与真实服务器验收](https://github.com/doritan/dorigumi/actions/runs/37287972894)已完成，应用版本为 `2756bbfd3549`，release 为 `release-37287972894-1-2756bbfd3549`。动漫巴士原生续播已开启，AGE 原生开关保持关闭。实际 Nginx 已配置独立媒体路径、关闭访问日志与响应缓冲；systemd 已加载独立播放配置。重启后的本机与公网页面、静态资源和 API 门禁均通过，旧应用版本及配置备份保留。

已验证动漫巴士两集 MP4、200/206/416/HEAD、文件中点 Range、重新获取媒体地址和原生播放器的保存/恢复。第一集时长 1377.1205 秒，1280px 下从 688 秒恢复至 688.010957 秒；第二集时长 1376.6685 秒，390px 下恢复至 688.002827 秒，两者恢复后均连续播放 30 秒。进度存储为隔离浏览器 localStorage；未使用真实用户账户进行数据库同步验收。报告与截图在该工作流的 `dorigumi-native-check-37287972894-1` artifact 中。

AGE 在真实生产服务器加载公开播放页所需资源时超时，未取得原生媒体验收结果，应继续关闭其原生开关并使用 iframe。进一步定位见下节。

发布包仅包含 `dist`、`dist-server`（含 `playwright-core` 和独立验收程序）和 `package.json`。GitHub Actions 构建、上传、核验 SHA-256、原子切换，并保留旧版本供失败回滚；新增来源仍需完成独立生产验收。

## AGE 超时定位（2026-10-05）

[只读生产诊断](https://github.com/doritan/dorigumi/actions/runs/37291026359)使用当前发布包的 Playwright 和已有沙箱 Chromium，不更改 release、服务、Nginx 或播放开关。`scripts/diagnose-age.mjs` 只输出域名、阶段、状态、耗时与媒体元数据，不输出完整请求路径、签名查询串、响应体或凭据。工作流可以手动重跑，也可在诊断脚本修改后自动执行。

| 检查 | 生产服务器结果 |
| --- | --- |
| AGE 公开播放页 | 正常浏览器请求返回 `200`；没有检测到标题中的验证码/浏览器验证提示。 |
| `xcdn.khfed.com:8443` 静态资源 | CSS、JS 请求在 50 秒后仍等待响应，页面 `readyState` 为 `loading`，没有加载播放器或视频。 |
| `xcdn.khfed.com` 的 443 与 8443 端口 | DNS 解析成功；15 秒请求截止前未建立 TCP 连接。 |
| `jx.wuzhoupai.com:8443` 播放器 | 与页面 HTML 实际引用的 iframe 域名一致；DNS 成功，15 秒内未建立 TCP 连接。使用页面原始公开 iframe 地址和正常 Referer 单独导航也超时。 |
| `dmbus.cc` 对照请求 | DNS、TCP、TLS 成功，返回 `200`，约 0.7 秒。 |

独立 GitHub runner 到播放器域名可以建立 TCP/TLS，普通 HEAD 返回 `403`，不作为播放成功的证明；到静态资源 443/8443 虽能建立 TCP，但标准 TLS 校验分别报 `DEPTH_ZERO_SELF_SIGNED_CERT` 和 `UNABLE_TO_GET_ISSUER_CERT_LOCALLY`。没有关闭 TLS 校验或访问替代域名。

证据表明问题在生产机到 AGE 依赖主机的出站连接，而非保存秒数或 `seeked` 恢复逻辑。忽略 `domcontentloaded` 超时仍不能连接播放器；延长等待时间也不能构成上线验收。已排查常见本机配置原因，尚不能区分云平台外部网络规则与上游连接限制。先恢复原有访问路径到两个依赖主机的 TCP/TLS 连通性，并确认所需静态资源的证书链有效，再重跑两集 MP4/Range 与浏览器续播门禁；通过后才能启用 AGE。

排查后公网首页返回 `200`；AGE 原 iframe 解析接口正常返回 `kind: iframe`，播放器域名仍是 `jx.wuzhoupai.com:8443`。这只验证回退接口，不能证明用户网络中的第三方 iframe 实播成功。本次未改动应用运行代码或部署配置，动漫巴士继续使用此前通过验收的原生续播。

## 执行网络恢复检查（2026-10-05）

用户授权继续恢复依赖连接后，[生产系统与严格 TLS 检查](https://github.com/doritan/dorigumi/actions/runs/37293833986)进一步核对了 DNS、主机路由、防火墙、服务网络限制和可用管理能力。检查脚本为 `scripts/inspect-age-network.mjs`；结果保存为工作流 artifact 的 `network.json`，runner 对照位于 `runner/network.json`。

- `/etc/hosts` 没有这两个域名的覆盖项。系统解析器、Cloudflare/Google 的普通 DNS 与经过严格 TLS 验证的 HTTPS DNS 返回一致，且和独立 runner 的答案指纹相同。静态资源域名的两个公网 IPv4、播放器域名的一个公网 IPv4 均已分别检查。没有证据支持替换生产 DNS 或修改 hosts。
- UFW 未启用，iptables 的 OUTPUT 策略为 `ACCEPT`，没有可从 OUTPUT 到达的拒绝规则；nftables 没有拒绝规则。服务没有 `IPAddressDeny`，也未启用 `PrivateNetwork`。两个域名均通过 `eth0` 的普通网关路由访问，系统 NTP 已同步。
- 生产机对全部解析地址的 TCP 请求仍超时，curl 返回退出码 `28`，尚未到达证书验证阶段。独立 runner 对相同地址能建立 TCP；播放器的证书域名、有效期和证书链验证通过，普通 HEAD 返回 `403`，仍不构成实播成功的证明。
- 静态资源 8443 的叶证书域名匹配且未过期，但 OpenSSL 的严格链验证返回 `20: unable to get local issuer certificate`；Node 与 curl 同样无法验证其证书链。未加入未知 CA、关闭 TLS 验证或修改第三方页面使用的域名/端口。
- AGE 详情接口列出熊猫、暴风、红牛、计算云四条官方线路；各线路第一集的公开解析接口均返回同一个 `jx.wuzhoupai.com:8443` 播放器域名。没有找到可通过现有官方线路避开该依赖的样本。

当前可用通道为 GitHub runner 的生产 SSH 身份。已启用工具没有生产云平台网络控制接口；服务器未检测到 `tccli`、默认腾讯云 CLI profile 或相应环境凭据。已请求用户提供云平台授权连接名称或已有管理配置位置，不请求明文密钥。取得相应身份后应先读取该实例的出站安全组/网络 ACL 和相关路由，依据实际拒绝规则设计仅针对必要目标的可回滚修复；不能凭 TCP 超时猜测规则并放宽全局防火墙。

本轮没有发现有依据可修改的本机配置故障，未改动生产 DNS、防火墙、CA 或播放开关。AGE 精准续播仍未恢复，应用未重新发布；动漫巴士继续使用原已验证发布版本。外部连接和证书链恢复后，仍需重跑现有真实媒体与浏览器恢复门禁，通过后再开启 AGE。
