# Dorigumi 云端开发接手

本机实际仓库的迁移包已导入 /workspace/dorigumi。源码基线为
6ca16105a0351f42db5a5e3e663801b0520e2e0a，与当前云端 checkout 一致。
用户级和外层项目 AGENTS.md 已用于根规则，11 个完整 skills、SSH 配置、
3 条受信任主机记录和部署原件已保留。导入没有覆盖应用源码或修改线上服务。

日常命令和环境配置见 [运行说明](../.migration/README.md)，任务技能路由见
[技能目录](../.migration/SKILLS.md)，实际检查与未完成项见
[云端验证记录](../.migration/VALIDATION.cloud.md)。本机原始说明和验证结果在
.migration/local-export/；云端修改前规则备份和导入凭据在忽略目录 .cloud-handoff/。

## 初始化与开发

```bash
cd /workspace/dorigumi
node .migration/bootstrap.mjs
node .migration/bootstrap-tools.mjs
source .migration/tool-env.sh
XDG_DATA_HOME="$PWD/.cache/xdg-data" pnpm exec vitest run --maxWorkers=1
node .migration/build.mjs
```

前端与独立 Node 服务构建到 .cache/cloud-release/，包括服务运行所需的
playwright-core。构建不覆盖 Git 跟踪的 dist-server。Node API、前端热更新
及其代理的启动命令见运行说明。依赖安装和外部请求保留继承的网络代理与 CA。

本次工作区已有 .cloud-handoff/frontend.env，保存从连接的 Supabase 账号
取得的公开配置。文件不含服务端特权密钥，也不会进入普通迁移包；新 checkout
仍需注入公开配置。Supabase 项目 lieattnufnvlzgpergiu 已通过连接的插件核实。
插件账户授权、CLI PAT、前端 public/anon key 和 service-role key 各有用途，
不能相互替代。skill 文件不包含账户授权。

## 网络与凭据

当前环境仅开放 package manager preset，尚未配置 runtime secrets、VPN 或
TCP grants。应用 HTTPS 请求需要放行 api.bgm.tv、next.bgm.tv、lain.bgm.tv 和
lieattnufnvlzgpergiu.supabase.co，媒体站点按任务补充。字段清单在
deploy/cloud.env.example，网络及发布清单在 deploy/cloud-requirements.json；
这些文件是配置说明，不是平台可直接导入的环境配置。

特权 API 需要运行时安全绑定 SUPABASE_URL 与 SUPABASE_SERVICE_ROLE_KEY。
本机导出只发现前端配置，私密 AES-GCM 包与 DPAPI 解锁材料仍在本机，未随此次
普通归档上传。Windows DPAPI 文件不能在 Linux 直接解锁。独立传输说明保留在
.migration/local-export/PRIVATE_README.md。不要把服务端密钥放入 VITE_ 变量。

互联网技能的官方 Agent Reach 核心 CLI、yt-dlp 和固定版本 Python 依赖已安装。
平台专属 CLI、浏览器登录态和目标网络仍需逐项核实；本机 cookies 未迁移。
当前会话的原生技能目录尚未列出导入项，根规则和技能目录提供按路径读取方式。
新会话自动索引尚未验证。旧工作流指定的 GPT-5.6 Luna 不在当前可用模型列表中，
不能承诺同名后端；实际执行应使用当前支持且经授权的模型。

## SSH 上传和发布

GitHub Actions 工作流已实现，见 [部署说明](../deploy/github-actions.md)。
它使用仓库公开变量和专用 SSH Secret，由独立 runner 完成公网 SSH 上传。
因此选择该方式后，Codex 开发环境不需要为了上传配置 VPN。真实发布仍需
绑定身份、设置构建变量并运行工作流，文件存在不代表已部署成功。

本机核实的目标是 ubuntu@43.160.200.196:22，别名 dorigumi-deploy。
应用根目录 /home/ubuntu/dorigumi，版本入口 current，服务为 dorigumi，
代理为 Nginx。生产环境文件和下载目录独立于 release；实际运行状态未通过 SSH
核实。历史 deploy 脚本含日期和 Windows 路径，只作为原始参考。

当前没有授权 SSH 私钥，也没有到该公网地址的 SSH 路径。托管云端 raw TCP
需要受支持的私网/VPN 目标及 TCP grants；HTTP allowlist 不能开启公网 SSH。
应为服务器配置私网/VPN 接入，或使用可访问它的独立部署 runner。平台环境设置
变更必须走受支持的配置和用户审核流程；不要修改网络策略文件、绕过代理或
关闭 TLS/主机身份校验。

安全绑定授权私钥并核实网络后，设置 DORIGUMI_SSH_KEY_FILE，执行
node .migration/install-ssh.mjs。默认生成 .cloud-handoff/ssh/config 和
受信任 known_hosts；命令使用 ssh -F .cloud-handoff/ssh/config dorigumi-deploy。
网络采用私网转发时还需正确选择 ProxyCommand、端点和 HostKeyAlias，保留本机
核实的主机身份。未经实际连接验证，不得把离线 ssh -G 通过视为上传成功。

发布包制作命令：

```bash
tar -czf .cache/dorigumi-release.tgz -C .cache/cloud-release dist dist-server package.json
```

scripts/upload-release.sh 在配置授权身份、受信任主机文件及可用端点后，
上传至服务器 incoming 并核对 SHA-256；它不切换版本。发布任务获得授权并通过
门禁后，记录原 current 的真实目标，将发布包解入唯一的新 releases 目录。
确认前后端文件及 playwright-core 完整，通过临时软链接和 mv -Tf 原子切换，
重启 dorigumi，验证 Nginx 配置及页面、资源 MIME 和目标 API。失败时将 current
恢复为旧目录并重启，保留旧版本、生产环境文件及下载文件。

下载运行还依赖 Chromium 和服务器 AppArmor，见 deploy/downloads.conf 与
deploy/dorigumi-chromium.apparmor。仓库中的 Libvio timer 引用当前源码没有的
刷新脚本，不能直接启用。

本次已完成文件、规则、技能及开发工具适配，并验证本地可执行的开发流程。
真实登录、媒体访问和生产上传需要以上网络与授权；这些完成前，云端体验尚未
与本机完全一致。
