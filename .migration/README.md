# 本机配置在云端的运行方式

本目录来自 2026 年 10 月 5 日本机实际仓库的导出包。归档 SHA-256、333 个
payload 文件和 11 个 skills 的完整性检查已通过；源码基线为
`6ca16105a0351f42db5a5e3e663801b0520e2e0a`。导入保留现有云端改动和本机原件，
没有覆盖应用源码。详细验证结果见 `VALIDATION.cloud.md`。

## 开发和构建

```bash
cd /workspace/dorigumi
node .migration/bootstrap.mjs
XDG_DATA_HOME="$PWD/.cache/xdg-data" pnpm exec vitest run --maxWorkers=1
node .migration/build.mjs
```

初始化固定 pnpm 11.19.0，并把 pnpm 数据和缓存写入工作区。构建保留继承的
代理及 CA 设置，将前端、Node 服务和 playwright-core 写入
`.cache/cloud-release/`，不覆盖 Git 跟踪的 dist-server。

前端公开 Supabase 配置可通过云环境变量提供；本次工作区已从连接的 Supabase
账号获取公开配置并保存于 `.cloud-handoff/frontend.env`。它不含 service-role
key，未来新 checkout 需重新提供配置。私密包仍保留在本机；DPAPI 文件不能
直接在 Linux 解锁。独立加密导入流程见 `local-export/PRIVATE_README.md`。

启动 Node API 和构建页面，在单独的执行会话运行：

```bash
HOST=127.0.0.1 PORT=3000 DORIGUMI_START_SERVER=true \
DORIGUMI_DIST_DIR="$PWD/.cache/cloud-release/dist" \
DORIGUMI_DOWNLOAD_DIR="$PWD/.cache/downloads" \
DORIGUMI_CHROMIUM_PATH=/usr/bin/chromium \
node --use-env-proxy --env-file=.cloud-handoff/frontend.env \
  .cache/cloud-release/dist-server/node-server.mjs
```

需要前端热更新时，在另一执行会话运行：

```bash
node --env-file=.cloud-handoff/frontend.env node_modules/vite/bin/vite.js \
  --config .migration/vite.config.mts
```

Vite 在 5173 端口将 `/api` 转发到 3000。先核对端口及已有服务，避免覆盖另一
任务的进程。以上为工作区内部启动方式，面向用户的访问应通过产品支持的预览。

## Skills 和原始规则

根 AGENTS.md 已合并本机用户级和外层项目规则；原件在
`local-export/originals/rules/`。完整技能目录见 `SKILLS.md`。当前技能列表若未
刷新，直接读取列出的 SKILL.md 使用；文件部署不代表工具账号已经登录。

互联网技能所需的 Agent Reach 核心工具已固定到官方 v1.5.0 的提交，附属
Python 包也固定版本。新工作区安装和当前会话启用方式为：

```bash
node .migration/bootstrap-tools.mjs
source .migration/tool-env.sh
agent-reach doctor --json
```

初始化需要已安装的 uv 和 Python 3。配置适配器把 Agent Reach 的配置写入
`.cloud-handoff/agent-reach/`，不改变 HOME、Codex 目录或官方库核心实现；这是
本环境对 skill 原有 `~/.agent-reach/` 路径的适配。没有复制本机浏览器 cookies
或平台登录态。当前后端检查见 `agent-reach-status.json`；doctor 的 `ok` 可能
只是工具/路由检查，不能证明真实目标网络可访问。yt-dlp 已安装，YouTube 的
JS runtime 配置和目标平台访问仍需按具体任务检查。

## SSH 配置与上传

GitHub Actions 现已提供构建、上传、版本切换、线上资源检查与自动回滚流程。
配置及触发方式见 `../deploy/github-actions.md`。正常 Git 访问可用于保存
本机规则及 skills；Actions 的实际运行仍需公开构建变量和授权部署私钥。

已导入本机确认的服务器配置及 3 条受信任主机记录。当前没有 SSH 私钥，也没有
到公网服务器的 SSH 路径。云端 raw TCP 要求受支持的私网/VPN 端点和 TCP grants，
不能仅添加 HTTP allowlist 后连接公网 `43.160.200.196`。

在安全绑定授权私钥并配置可用网络后，设置 `DORIGUMI_SSH_KEY_FILE`，运行
`node .migration/install-ssh.mjs`。默认输出 `.cloud-handoff/ssh/`；也可通过
`DORIGUMI_SSH_CONFIG_DIR` 指定可写目录。实际 SSH 命令应保留严格主机校验；
采用私网转发时，保留已信任的主机身份。

生产发布包只包含构建输出 `dist`、`dist-server`、`package.json`。按根规则运行
发布门禁，并使用新 release 目录和保留旧版本的切换流程。迁移配置本身没有
发布到生产、重启服务器或修改数据库。

## 需要在环境设置补齐的项目

- HTTPS：`api.bgm.tv`、`next.bgm.tv`、`lain.bgm.tv`、
  `lieattnufnvlzgpergiu.supabase.co`。保留包管理 preset；媒体网站按任务添加。
- 特权 API：服务端 `SUPABASE_URL` 和 `SUPABASE_SERVICE_ROLE_KEY`，由私密
  runtime bindings 提供。前端公开配置不能替代 service-role key。
- 发布：授权 SSH 身份文件，以及私网/VPN 路径或独立部署 runner。
- 互联网 skill：对应 CLI 后端、目标平台网络和需要的账号授权。

以上配置尚未齐备，当前导入不能视为已经完成真实登录、媒体解析和生产上传验证。
