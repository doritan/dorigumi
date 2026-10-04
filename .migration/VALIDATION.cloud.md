# 云端导入验证记录

日期：2026 年 10 月 5 日，悉尼时间。执行位置：/workspace/dorigumi。
应用源码基线：6ca16105a0351f42db5a5e3e663801b0520e2e0a。

## 本机包及导入

上传归档 dorigumi-codex-cloud.tar.gz 的 SHA-256 为
52824595aeeef22b14e3d4b186a6b0fcf8bea1a1f3fceba182cc63991113af37，
与用户提供的 ARCHIVE_SHA256SUMS 一致。433 个归档条目通过安全检查；333 个
payload 文件逐项验证大小和哈希。随后运行经读取检查的原包 verify-package.mjs，
再次通过文件、SHA256SUMS 和 11 个完整 skills 的验证。

云端与本机 source 基线一致。162 个跟踪文件的快照比较中，157 个字节一致、
4 个仅行尾差异，其余为 AGENTS.md 和 .gitignore 的迁移内容。没有覆盖应用
源码。保留现有云端适配文件，备份原云端 AGENTS.md 与 .gitignore。

已导入两层本机规则的合并版、11 个完整 skills、部署参考和 3 条受信任 SSH
主机记录。保存的 rules、skills 和部署原件共 89 个文件，在导入后再次与原
manifest 对照，字节和 SHA-256 全部一致。有效副本中的 SSH 命令及迁移脚本
已适配当前 Linux 工作区；原件没有修改。

## 已通过的开发验证

| 检查 | 结果与范围 |
| --- | --- |
| 锁定依赖初始化 | bootstrap.mjs 成功，Node 24.19.0、pnpm 11.19.0；缓存位于工作区 |
| 完整应用测试 | 42 个文件、274 项通过；命令为 pnpm exec vitest run --maxWorkers=1，配置工作区 XDG_DATA_HOME |
| 类型与前后端构建 | .migration/build.mjs 成功；使用实际公开 Supabase 配置，输出 .cache/cloud-release |
| 构建配置检查 | 公开 key 角色检查、公开变量注入、服务端密钥隔离及前端标记检查通过；包含独立 playwright-core |
| 技能文件 | 11 个 SKILL.md 名称及相对引用存在；完整原件已保留 |
| code-map 脚本 | 官方示例格式验证通过，14 nodes、20 edges；没有生成或认证应用语义图 |
| SSH 安装器 | 使用合成临时身份文件检查路径、权限、3 条信任记录、严格校验和拒绝覆盖；未连接服务器 |
| 脚本语法 | 修改的 Node/Python/shell 脚本检查通过 |
| 官方互联网工具 | Agent Reach v1.5.0、yt-dlp 2026.08.19 可执行；依赖固定，bootstrap-tools 重复运行通过 |
| Node 服务 | HTML 和 JS/CSS 资源 200 及 MIME 正确；未知 API JSON 404；匿名 downloads 401 |
| Vite 开发服务 | HTML、@vite/client 200；/api 代理返回后端 JSON 404 |
| 浏览器 | 正常执行上下文中保持 Chromium sandbox=true，生产页面和 Vite 页面均渲染用户名/密码表单，注册 tab 切换成功，无 pageerror |
| 热更新连接 | Vite 浏览器控制台确认 [vite] connected；没有改动源文件测试一次实际热更新 |

构建有既有的大 chunk 警告。本机记录的下载缓存时序失败本次没有复现；没有
修改该测试或应用逻辑，不能因此声称已修复。

浏览器在默认命令沙箱中不能使用 SUID helper；通过正常工具审批执行上下文后
启动成功，始终保持浏览器安全沙箱，没有修改系统 helper 或关闭沙箱。data URL
导航被浏览器管理策略拒绝，随后在本项目本地 HTTP 服务上验证渲染。测试脚本
的表单选择器按实际标签及 tab 角色更正后，最终检查全部通过。

浏览器检查只切换表单，不提交注册、登录或重置请求。最终本地检查结果保存于
.cloud-handoff/dev-smoke.json，渲染截图为 .cache/cloud-login-smoke.png。
临时 Node/Vite/Chromium 进程已关闭，未动其他服务。

## 工具与运行时能力

Agent Reach 固定官方提交 f65526cbaaad3879473acc1ba6dbefd195caf2be，
其 Python 依赖见 agent-reach-requirements.txt。工作区配置适配器仅指定
配置目录，调用官方 CLI，没有改写官方核心；没有更改 HOME 或登录平台。
doctor 结果见 agent-reach-status.json。GitHub、RSS、网页路由报告 ok；
YouTube、Twitter、V2EX、雪球报告 warn；其余平台后端 off。网页路由的 ok
本身不执行网络探测，不能证明 Jina 或其他目标的实际请求成功。yt-dlp 的 Node
JS runtime 配置仍需按任务设置。没有安装每个平台的可选后端或迁移 cookies。

当前原生 executor skills 列表为空，已提供根规则和 SKILLS.md 的路径路由。
新会话自动发现未验证。当前工具没有旧工作流要求的 GPT-5.6 Luna；对应旧模型
体验未验证。CodeGraph 目录不存在，按规则跳过初始化。

## 未完成的联网及发布验证

导入验证时的环境观察为 current=true、running，spec revision 6。HTTP restricted
策略已 enforced，只有 package_managers preset，应用域名没有放行；没有
runtime variables、secrets、outbound identities，VPN=false 且 TCP grants 为空。
通过插件核实的 Supabase 项目账户连接不代表应用的 HTTPS 网络和特权凭据就绪。

工作区已有忽略保存的前端公开配置。此次上传没有 AES-GCM 私密包、DPAPI 解锁
材料、SUPABASE_SERVICE_ROLE_KEY、SUPABASE_ACCESS_TOKEN 或 SSH 私钥。
没有读取生产环境文件。以下尚未验证，必须补齐实际配置后才能确认完整一致性：

- 真实 Bangumi 和 Supabase 请求、真实账号登录及特权 API。
- 视频源、媒体播放和下载的真实外部请求。
- 依赖本机浏览器会话或平台专属 CLI 的互联网技能。
- 到生产服务器的 SSH 连接、上传校验、版本切换和回滚。

需要配置的 HTTPS 域名与凭据字段见 README.md 和 deploy/cloud-requirements.json。
SSH 需要授权私钥文件及受支持的私网/VPN 路径，或可访问公网服务器的独立部署
runner；仅设置 HTTP allowlist 无法开启公网 SSH。未创建 runner、配置 VPN、
推送 Git、部署、重启线上服务或修改数据库。本次完成云端文件导入和可运行开发
流程验证，尚未实现全部联网能力与本机无异。

## GitHub Actions 实施后的验证

用户已明确授权网络、Supabase 配置和 GitHub Actions 上传实施。本次环境
观察为 revision 8、current=true、running；网络仍只有包管理预设，runtime
variables/secrets 及 outbound identities 仍为空。云环境保存和凭据绑定接口
没有作为工具开放，因此没有声称这些设置已生效。

GitHub 插件确认 doritan/dorigumi 为私有仓库，具有 admin/push 权限；正常
Git 连接核实 main 仍为上述基线。executor 的 gh API 请求因 api.github.com
未放行而失败。配置程序已用实际公开配置通过 check-only，实际变量设置请求
失败，未获得写入成功确认；没有显示凭据值，也没有提供 SSH 私钥。

新发布实现通过以下本地门禁：

- 18 项部署工具测试通过：实际归档检查、符号链接/路径越界拒绝、哈希错误
  不激活、已有 release 不覆盖、依赖缺失不激活、健康失败和重启失败回滚，
  以及模拟 SSH/SCP 的严格校验、脚本传输和不安全标识拒绝。
- health checker 在实际构建的 Node 服务上检查成功：当前 HTML 与 JS/CSS
  内容哈希、MIME、JSON 404 和匿名下载 401。临时服务已关闭。
- 固定的 actionlint 1.7.7 检查两个工作流通过；官方 action 的 v4 refs 经
  Git 查询后固定为完整 SHA。shell 语法和 Git diff whitespace 检查通过。

回滚测试模拟服务命令和外部健康状态；它们验证发布事务，并非真实生产验证。
真实线上域名、服务器连接、GitHub 配置成功和实际 Actions 发布尚待验证。

迁移和工作流已推送至私有仓库的 codex/cloud-migration-deploy 分支，并创建
PR #1。首次 GitHub Actions 的应用测试、类型检查和部署工具测试通过；实际
公开构建变量未配置，构建步骤跳过并发出明确提示。setup-node 最后的缓存保存
步骤因默认 pnpm store 与工作区 store 不一致而失败。最终工作流删除该默认
store 的自动缓存，保留初始化脚本指定的工作区 store，后续运行需确认完整成功。
