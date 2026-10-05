# AGE 独立解析节点部署

主应用沿用既有公开分集解析，取得该集页面实际发布的 iframe；通过专用服务身份传给独立节点。节点只打开经过校验的 `jx.wuzhoupai.com:8443/vip/?url=…` 公开播放器并发现正片，不读取 AGE 分集页、不代理视频、不接收用户登录令牌、不访问 Supabase。主应用继续负责鉴权、MP4/Range 转发和播放进度。节点地址未配置时保留原路径，远程解析失败时回退 iframe。AGE 来源顺序不变。

## 节点条件

- 长期运行的独立 Linux 节点，Node.js 24，已安装完整 Google Chrome，Chromium 沙箱正常可用。
- 能正常加载 `jx.wuzhoupai.com:8443`、`xcdn.khfed.com:8443` 及公开播放器依赖；不修改 CA 或关闭 TLS 校验。AGE 分集页由主应用现有解析负责。
- 主应用可以通过有有效证书的 HTTPS `/resolve` 访问节点。HTTP 仅允许显式 `127.0.0.1` 地址，用于受控加密隧道；不支持公网明文传递服务凭据。
- 专用服务令牌，32–256 个 base64url/hex 字符，与 Supabase、SSH 等身份分开。使用安全绑定或权限 `0600` 的服务器环境文件，不放入 `VITE_`、Git、日志或用户浏览器。

## 构建与节点安装

```bash
node scripts/build-age-resolver.mjs
tar -czf .cache/age-resolver-release.tgz -C .cache/age-resolver-release .
```

发布包含 `age-resolver.mjs` 与运行时 `playwright-core`，不含 Chrome、令牌或数据库配置。将包部署到新节点的独立 release 目录，核对校验和后将 `/opt/dorigumi-age-resolver/current` 指向该目录；保留旧 release 供回滚。

使用系统用户 `age-resolver`，其 home 为 `/var/lib/dorigumi-age-resolver`，目录由该用户拥有。将 [`age-resolver.service`](age-resolver.service) 安装到 systemd。它以非 root 用户运行，允许浏览器使用正常沙箱，写入范围限于独立 home 和临时目录。实际发行版的 Chrome/AppArmor 支持须验证，不添加 `--no-sandbox`。

在 `/etc/dorigumi-age-resolver.env` 中按 [`age-resolver.env.example`](age-resolver.env.example) 配置令牌、浏览器路径、loopback 监听地址与端口。文件仅 root 可读，由 systemd 装载。重载 unit 并启动服务后，`http://127.0.0.1:3011/healthz` 应返回 `200 {"ok":true}`；该检查不代表 AGE 页面已可播放。

对照 [`nginx-age-resolver.conf.example`](nginx-age-resolver.conf.example) 使用真实节点域名和有效 TLS 证书，只开放 `/resolve` 与 `/healthz`，禁止记录解析访问日志。可进一步按主应用实际出站地址限制入站；服务自身仍验证专用 Bearer 令牌。不要在现有主应用服务器上安装此服务来假装解决其出站连接问题。

## 主应用接入和门禁

主应用使用单独的 `/home/ubuntu/dorigumi/age-resolver.env`，仅包含：

```dotenv
DORIGUMI_AGE_RESOLVER_URL=https://age-resolver.example.com/resolve
DORIGUMI_AGE_RESOLVER_TOKEN=<通过安全绑定提供的同一个专用令牌>
```

将其所有者设为运行应用/验收的 `ubuntu` 用户、权限设为 `0600`，用独立 systemd drop-in 的 `EnvironmentFile` 装载。不修改已有数据库密钥或前端构建变量；接入配置时 AGE 原生开关仍须保持关闭。`scripts/check-native-release.sh` 会为隔离验收装载此文件，但不会输出其中的值。

使用已通过单元测试、类型检查和构建的主应用版本，再执行现有真实媒体验收：

1. AGE 两集必须取得实际正片并重新获取第一集地址。
2. 验证 MP4 文件头、200/206/416/HEAD 和文件中点 Range。
3. 1280px/390px 使用实际 `ResumePlayer`，拖到中点并保存，卸载后重新打开并核对实际恢复秒数。
4. 恢复后连续播放至少 30 秒，同时复测动漫巴士。
5. 只有长期节点经上述门禁通过后，才由现有配置工具启用 AGE；然后检查公网、静态资源与 API。隔离进程使用 localStorage 验证播放器，不代替真实用户数据库同步检查。

调用远程服务只发生在 AGE 原生解析中。动漫巴士仍使用本机 Chromium；普通 HLS 代理沿用原路径。AGE 与动漫巴士共用相同上限：全站最多同时解析 2 条、每用户 1 条；视频传输全站最多 16 条、每用户 4 条、每个播放会话 2 条。全站上限由两个来源共享，不按来源分别分配；达到限制统一返回 `429`，取消传输释放名额。会话全站最多 100 个、每用户 2 个，有效期 30 分钟。独立 AGE 服务默认同时解析 2 条，与主应用解析上限一致。限流不保证带宽隔离，应监控服务器带宽与播放错误。

## 工作流验证与回滚

`.github/workflows/age-remote-check.yml` 在授权 runner 启动真实服务，并通过主机身份校验的 SSH 将它临时映射到生产 loopback，运行隔离的真实播放器门禁。它不会修改主应用 release、systemd、Nginx、播放开关或数据库。临时令牌只在内存和加密连接中传递；结束时关闭服务和端口转发。这验证实际跨节点适配，但不能作为长期可用节点或据此开启线上 AGE。

节点停机、超时、媒体失效或结果不匹配时，主应用解析回退 iframe，保护已有精确进度。上线后需要回滚时，关闭 AGE 原生开关并重启主应用；动漫巴士开关保持原状态。主应用旧 release 和节点旧 release 分别保留。节点服务令牌轮换时协调两端配置，不能把它们作为发布包的一部分。
