# AGE 与动漫巴士网页下载实现记录

## Kazumi 的做法

Kazumi 不从番剧索引网站获取现成的“下载文件”。它先用规则拼出分集播放页，再用原生 WebView 观察播放器中的 `<video>` 地址和媒体请求，取得 MP4 或 M3U8 的实际 URL，最后由下载管理器将直链文件或 HLS 分片保存到本地。其 [解析服务](https://github.com/Predidit/Kazumi/blob/cc8f67a129c5cc78e70ad38943a26a18adb3d102/lib/services/video_source/webview_video_source_service.dart)、[Linux WebView 实现](https://github.com/Predidit/Kazumi/blob/cc8f67a129c5cc78e70ad38943a26a18adb3d102/lib/webview/video/impl/video_webview_linux_impl.dart)、[下载控制器](https://github.com/Predidit/Kazumi/blob/cc8f67a129c5cc78e70ad38943a26a18adb3d102/lib/pages/download/download_controller.dart) 和 [下载管理器](https://github.com/Predidit/Kazumi/blob/cc8f67a129c5cc78e70ad38943a26a18adb3d102/lib/services/download/download_manager.dart) 分别承担这些步骤。Kazumi 的动漫巴士规则也指向 `dmbus.cc`，见 [DM84.json](https://github.com/Predidit/Kazumi/blob/cc8f67a129c5cc78e70ad38943a26a18adb3d102/assets/plugins/DM84.json)。

Kazumi 是 GPL-3.0 项目。本项目只参考流程，使用独立的 TypeScript 实现，不复制其代码。普通网页不能读取跨站 iframe 的 DOM，因此 Dorigumi 用服务端 Chromium 解析播放页；用户仍只需使用网站。

## 2026-09-27 的公开样本验证

用户提供的是《死亡笔记》的两条本站观看链接。以下抽查的是相应资源详情页的第 1 集；尚未验证它们与本站链接中的 Bangumi 集数 ID `7696` 完全对应。

| 来源 | 播放页 | 浏览器解析结果 | 服务端下载验证 |
| --- | --- | --- | --- |
| 动漫巴士 | `https://dmbus.cc/p/859-1-1.html` | 正片 `<video>` 指向 `om.tc.qq.com` 的带临时参数 MP4；约 1377 秒，1920×1080 | 前 1024 字节返回 `206 video/mp4` 与 `ftyp`；完整传输 319,968,116 字节，响应总长度与落盘长度一致。测试文件随后从临时目录清理。 |
| AGE | `https://www.agedm.io/play/20060008/1/1` | 正片 `<video>` 指向 `apd-vlive.apdcdn.tc.qq.com` 的带临时参数 MP4；约 1377 秒，1920×1080 | 前 1024 字节返回 `206 video/mp4` 与 `ftyp`；尚未完整下载此来源的样本。 |

两站的第 37 集也分别抽查了浏览器解析与前 1024 字节响应，结果仍是相应 CDN 上的有效 MP4。其余分集未逐集验证。AGE 的这些解析与文件头检查在非生产网络完成；生产服务器目前不能复现。

目前实现仅接受经过上述域名范围验证的 `*.tc.qq.com` MP4。其他 CDN 或 HLS 线路会返回明确失败状态，不会把 iframe、广告地址或不完整分片伪装成可下载视频。未在 Apple 内置播放器上实机验证完整文件的音视频编码。

## 本站实现

- 播放页提供“下载本集”“整季下载”和“下载管理”。底部主导航依次为“推荐 / 时间表 / 下载 / 追番中”；下载页列出当前登录账号的全部任务，并显示当前文件的实时字节进度。整季按当前播放线路收集常规分集，每集保存为独立 MP4。
- Node 服务端以 Playwright Core 启动隔离的 Chromium 页面，正常打开 AGE 或动漫巴士公开分集页，从实际 `<video>` 元素取得正片 MP4 地址。临时媒体地址不写入任务记录，也不返回浏览器。
- 全局串行下载，单用户最多两个排队/运行任务；每任务最多 60 集、20 GB，全站已保存文件最多 30 GB，并保留至少 3 GB 磁盘空间。失败或取消的任务可以重试。
- 登录用户只能查看和操作自己的任务。完成后单集以 MP4 保存到本地；整季以一个不压缩的 TAR 文件下载，macOS Finder 可以解包得到逐集 MP4。下载链接使用 60 秒、单次有效的票据。
- 单集保存名为“番剧名 第01集.mp4”，整季保存名为“番剧名 共N集.tar”，包内每集同样按番剧名和集数命名。番剧名中的文件系统保留字符会替换为空格；旧任务仍按原服务器路径读取，但重新保存时使用新文件名。
- 单集文件支持 HTTP Range 续传；整季 TAR 目前采用按需流式生成，下载中断后需要重新保存 TAR，已完成的服务器端分集任务无需重新下载。
- 下载文件存放在 `DORIGUMI_DOWNLOAD_DIR` 指定的绝对路径中，位于发布目录之外。任务状态写入同目录；服务重启后继续排队。用户可在下载管理页手动删除任务及服务器上的文件。已完成任务的缓存保留 7 天，从完成时间起算；服务启动时及之后每 15 分钟检查一次，到期删除任务记录与服务器文件。进行中的任务和正在向用户传输的文件不会被清理，失败或取消的任务仍由用户手动处理。

## 生产部署与验证（2026-09-27）

当前发布版本位于 `/home/ubuntu/dorigumi/releases/release-20260927-downloads-naming`，此前版本保留在 `/home/ubuntu/dorigumi/releases/release-20260927-downloads-nav-cache` 以便回滚。下载任务与文件放在发布目录外的 `/home/ubuntu/dorigumi/downloads`。服务端浏览器位于 `/opt/dorigumi-chromium/chrome-headless-shell-linux64/chrome-headless-shell`，保持 Chromium 沙箱开启；Ubuntu 24.04 的 user namespace 限制通过为该固定可执行文件配置 `/etc/apparmor.d/dorigumi-chromium` 处理，配置副本见 [`deploy/dorigumi-chromium.apparmor`](../deploy/dorigumi-chromium.apparmor)。发布包包含 `dist`、`dist-server`（包括 `playwright-core`）及 `package.json`，不包含生产密钥。

生产构建从服务器现有配置中读取前端所需的 Supabase URL 与 publishable/anon key，[`deploy/build-production.mjs`](../deploy/build-production.mjs) 核对 JS 含前端配置且不含 service role key；构建时设置 `VITE_AGE_DOWNLOAD_ENABLED=false`。systemd drop-in 设置 `DORIGUMI_DOWNLOAD_DIR`、`DORIGUMI_CHROMIUM_PATH` 和 `DORIGUMI_AGE_DOWNLOAD_ENABLED=false`，配置副本见 [`deploy/downloads.conf`](../deploy/downloads.conf)。AGE 下载按钮在前端隐藏，服务端也拒绝 AGE 新任务；播放功能不受该开关影响。

本地 TypeScript 类型检查通过，Vitest 全量 42 个文件、260 个测试通过（包括文件命名和旧缓存重新导出、实时进度、缓存到期删除、进行中任务和活跃文件传输保护，以及旧任务记录的到期迁移）；生产构建成功。生产机隔离构建环境此前用真实动漫巴士分集完成过单集任务：保存 319,968,116 字节 MP4，验证文件头、长度及 HTTP Range `206`，随后清理了测试媒体。新版本公网首页、下载页和新版 JS/CSS 返回 `200` 且 MIME 正确，未登录的 `/api/downloads` 返回 `401`。此前带沙箱的 Chromium 已在 320px、390px 和 1280px 宽度下验证四项导航不重叠、下载页可打开且页面错误数为 0；本次命名更新没有重新执行浏览器截图检查。Nginx 配置检查通过且服务正常运行。

AGE 的公开详情页可从生产机访问，但所需静态资源主机 `xcdn.khfed.com:443` 与播放器主机 `jx.wuzhoupai.com:8443` 连接超时，无法稳定取得正片媒体地址。因此当前只开放动漫巴士下载。若日后网络恢复，应先在生产机重新完成解析、文件头和完整文件测试，再同时调整前后端开关。尚未用真实登录用户在公网完成任务创建与浏览器保存，也未在 Apple 内置播放器上实机检查编码兼容性；整季 TAR 与取消后立即重试已由定向自动化测试覆盖，未做生产全流程实测。
