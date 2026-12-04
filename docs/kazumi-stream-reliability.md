# Kazumi 对照与流可靠性修复

## 直接证据

上一版生产检查 `47360167929` 的动漫巴士 Range 记录为：初始与中间探测 206、越界 416、初次播放 206，离开后重新续播的中间范围返回 **429**。失败时 `paused=true`、`seeking=true`、`readyState=1`、媒体错误码 2。不能把它仅归因于源站慢或 seek 超时。

用真实 Chromium、有效的 90 秒 MP4、受控持续传输和原生产 `NativePlaybackSessions` 复现，保留原会话两条传输上限：

- 使用 `15cebff` 的旧播放器组件，多次离开并重新进入后重现 429、`seeking=true`、错误码 2。
- 修复版连续三次 seek、离开、重新进入均成功，每次卸载后活动传输为 0，所有媒体请求为 206。
- 证据位于本次工作区 `.cache/kazumi-investigation/lifecycle-before-multiple.json` 与 `lifecycle-fixed-multiple.json`。测试使用受控文件，不是生产源站吞吐测量。

AGE 公开分集页目前返回 `https://yyds.wuzhoupai.com:8443/?url=…`。旧独立解析器只接受 `https://jx.wuzhoupai.com:8443/vip/?url=…`，因此在浏览器解析前即返回 400。公开页面和新播放器页面均已实际返回 200。

## Kazumi 的做法与适配边界

核对版本：Kazumi `66caffa212ef152f6420c869bca9aaefc17c3b3c`，KazumiRules `f2cc4121d10f5cf247d2e92cf933a085caa59950`。

- [AGE 规则](https://github.com/Predidit/KazumiRules/blob/f2cc4121d10f5cf247d2e92cf933a085caa59950/AGE.json)和 [DM84 规则](https://github.com/Predidit/KazumiRules/blob/f2cc4121d10f5cf247d2e92cf933a085caa59950/DM84.json)均启用 WebView 解析及原生播放器，未硬编码上述播放器子域名，也没有指定专用 Referer。
- [WebView 媒体发现](https://github.com/Predidit/Kazumi/blob/66caffa212ef152f6420c869bca9aaefc17c3b3c/lib/webview/video/impl/video_webview_impl.dart)识别公开页面实际发起的媒体请求，解析到媒体后卸载页面。
- [播放器生命周期与起播](https://github.com/Predidit/Kazumi/blob/66caffa212ef152f6420c869bca9aaefc17c3b3c/lib/pages/player/controller/player_playback_controller.dart)使用 `media_kit/mpv`，打开媒体时传起播位置和请求头；旧播放器通过 dispose/stop 结束。
- [缓存策略](https://github.com/Predidit/Kazumi/blob/66caffa212ef152f6420c869bca9aaefc17c3b3c/lib/services/player/playback_cache_policy.dart)配置原生解复用器缓存；这不是浏览器 `<video>` 可直接使用的参数。

Dorigumi 复用现有浏览器、Node 和播放器依赖：明确结束旧媒体加载，再进行新一轮续播；保持媒体来源与 HTTP 范围校验。没有移植原生播放器核心、放大并发上限或引入新的播放器依赖。

## 本次修改

1. `ResumePlayer` 卸载/换源时执行 pause、移除 src、load，触发浏览器取消旧 Range。HLS 同样先销毁实例，再重置媒体元素；保存进度仍在重置前进行。
2. AGE 同时接受两条已验证的精确播放器 origin/path，保留 HTTPS、无凭据、参数、DNS 公网和逐请求过滤。媒体 Referer 绑定本次公开播放器，拒绝任意子域名/路径及跨播放器回包。
3. 下载、原生播放和独立 AGE 解析器复用可取消等待，依赖忽略 abort 时调用方仍能按截止时间返回并释放名额。解析和响应头等待不再仅依赖底层操作自行结束。
4. 原生媒体检查逐源保存报告，8 分钟总截止防止浏览器清理挂住整个发布；远程检查失败时仍下载证据并保持失败退出码。

## 验证边界

本地已完成旧版/修复版真实 Chromium 对照、规则与生命周期回归测试、类型检查、构建和部署脚本测试。具体生产结果以本次发布记录和工作区报告为准。

AGE 当前云端浏览器能打开新公开播放器，并观察到腾讯 CDN 视频地址，但未取得正片 duration/width。对该公开媒体地址进行 32 字节 Range 探测，无 Referer 与使用播放器 Referer 均返回 **418**；播放器随后出现媒体错误码 4。当前证据不支持“只改 Referer 即可恢复”。Kazumi 的客户端原生播放和服务器代理访问处于不同网络环境，不能由其规则存在推断生产服务器能访问相同媒体。

本次没有把“放行合法新地址”描述为“AGE 下载已恢复”。仍需在真实生产/解析节点验证媒体元数据、Range、连续播放与续播。缺少正片证据时不降低广告过滤标准，不开启未通过验收的源；继续使用既有公开 iframe 回退或已验证的其他线路。
