# Dorigumi Codex 云端迁移包

本包直接导出自本机实际 Git 仓库 `D:\dorigumi\dorigumi`，导出日期为 2026-10-05。外层工作目录为 `D:\dorigumi`。普通压缩包不包含 Supabase 配置值、SSH 私钥、解锁密钥或其他平台 token。

## 仓库基线

- 分支：`main`
- 提交：`6ca16105a0351f42db5a5e3e663801b0520e2e0a`
- 远程仓库：`https://github.com/doritan/dorigumi.git`
- 导出前工作区：干净
- 本机运行时：Node.js `24.19.0`、pnpm `11.19.0`
- 源码快照：162 个 Git 跟踪文件，不包含 Git 历史、依赖目录和构建产物

`manifest.json` 记录每个来源文件及 SHA-256、skill 来源、规则层级、适配项和包内文件。`SHA256SUMS` 校验文件内容。

## 内容布局

| 路径 | 内容 |
| --- | --- |
| `repo/` | 可独立安装和构建的源码快照 |
| `repo/AGENTS.md` | 合并全局与工作目录规则的云端版本，保留优先级 |
| `repo/.agents/skills/` | 11 个完整 skills，包含 references、scripts、agents 元数据 |
| `repo/.migration/` | 初始化、构建、凭据导入和 SSH 配置安装脚本 |
| `originals/rules/` | 两层 AGENTS.md 原件 |
| `originals/skills/` | 全部导出 skills 的字节一致原件 |
| `originals/deployment/` | 本机已有部署脚本及仓库 deploy 配置原件 |
| `deployment/` | 已核实的 SSH 别名配置、云端配置及受信任主机公钥 |
| `credential-inventory.json` | 凭据变量名、存在情况和缺失项，不包含值 |
| `verify-package.mjs` | 文件和 skill 完整性校验 |

Skills：`adding-video-source-rules`、`web-black-screen-troubleshooting`、`apple-design`、`agent-reach`、`generate-code-map`、`karpathy-guidelines`、`subagent-verified-development`、`sol-project-planner`、`luna-milestone-runner`、`supabase`、`supabase-postgres-best-practices`。

两份本机 `agent-reach` 内容一致，已去重，两个来源均记入 manifest。源码目录未发现额外的 AGENTS.md 或 AGENTS.override.md；skill 自带的 AGENTS.md 保留在其目录中。

## 在云端导入

1. 将普通 ZIP 或 tar.gz 传到目标私有云端工作区并解压，不要上传包含本机 `private/` 的整个导出目录。
2. 在解压后的迁移包根目录运行：

   ```bash
   node verify-package.mjs
   ```

3. 使用 `repo/` 作为项目根目录。若云端已经检出同一提交，可先核对 commit，再导入 `repo/AGENTS.md`、`repo/.agents/`、`repo/.migration/` 及 `.gitignore` 的迁移排除项；不要覆盖不一致的工作区。
4. 选择 Node.js 24，安装本次本机已使用的 pnpm 版本：

   ```bash
   npm install --global pnpm@11.19.0
   cd repo
   node .migration/bootstrap.mjs
   ```

5. 私密配置前端 Supabase 变量后运行门禁：

   ```bash
   pnpm exec vitest run
   pnpm typecheck
   node .migration/build.mjs
   ```

6. 需要本地预览时运行 `pnpm dev --host 0.0.0.0`。需要 Node API 预览时，构建后设置 `DORIGUMI_START_SERVER=true`、`HOST=0.0.0.0`、`PORT=3000`，再运行 `pnpm server:start`。

`bootstrap.mjs --check-only` 只检查环境。`build.mjs --check-only` 只验证前端变量和隔离后的构建环境，不写构建产物。

## Supabase 配置与私密凭据

本机仅发现：

- `.env.local` 中的 `VITE_SUPABASE_URL`
- `.env.local` 中的 `VITE_SUPABASE_ANON_KEY`

这两项已独立保存到本机迁移目录的加密凭据库。普通包没有复制 `.env.local`。`.dev.vars` 只有其他平台 token，其值没有读取或导出。

`SUPABASE_URL`、`SUPABASE_SERVICE_ROLE_KEY` 在本机已检查的位置未发现。服务器的 `/home/ubuntu/dorigumi/.env` 未读取，因此本包不代表生产配置的完整备份。已有前端 URL 可以用于配置服务端 URL，但服务角色密钥不能从 anon key 推导。邀请、管理等特权 API 需要单独提供服务端配置。

优先在目标私有环境的 Personal vault / Environment variables 中配置前端变量。前端构建必须直接读取这两项；HTTPS 网络代理占位凭据不能直接作为要打包到浏览器的前端 key。云端相关设置和网络访问方式以目标产品实际界面为准。[官方云端环境说明](https://learn.chatgpt.com/docs/environments/cloud-environments)

本机私密操作请在 PowerShell 7 中，以创建凭据库的 Windows 用户执行，脚本不会把值打印到控制台：

```powershell
& 'D:\dorigumi\codex-cloud-migration-20261005\private-access.ps1' -Action CopyFrontendEnv
```

该操作将两项前端配置复制到剪贴板，供你粘贴进私密变量设置；使用后清空剪贴板，并留意系统剪贴板历史。若只需要配置网络域名，可改用 `-Action CopySupabaseDomain`。

另一种文件导入方式是单独传输 `private/credentials.aesgcm.json`，再通过本机 `private-access.ps1 -Action CopyUnlockKey` 将解锁密钥复制到云端私密变量 `DORIGUMI_MIGRATION_UNLOCK_KEY`，不要粘贴到聊天、任务提示或终端命令。然后在云端执行：

```bash
node .migration/decrypt-credentials.mjs /private-transfer/credentials.aesgcm.json .env.local
```

导入器只接受两项前端变量，验证 AES-GCM 身份认证后创建权限为 600 的新文件，拒绝覆盖已有文件。还可通过第三个参数指定独立安全传输的解锁 key 文件。`--verify-only` 只在内存中验证，不写出配置。

加密凭据库使用 AES-256-GCM；随机解锁 key 使用 Windows DPAPI CurrentUser 保护，并保存在限制 ACL 的 `private/unlock-key.dpapi`。DPAPI 文件只能在原 Windows 用户和原机器的保护上下文中解锁，不能直接作为云端 key 使用。不要丢弃该文件。需要独立文件传输时，本机 `private-access.ps1 -Action ExportUnlockKeyFile` 会在私密目录创建 `cloud-unlock.key`，拒绝覆盖；这个文件是明文解锁材料，必须与加密库分开传输和保存。

## SSH 上传配置

已核实的本机上传目标为 `dorigumi-deploy`，主机 `43.160.200.196`，用户 `ubuntu`，端口 `22`。本机身份文件路径只作为引用保存，没有读取或复制私钥。受信任主机公钥来自本机 known_hosts 的精确主机匹配，共 3 条；没有使用在线扫描替代信任。

本包不会自动赋予云端生产访问权限。先在目标环境安全提供已授权 SSH 身份文件，再执行：

```bash
export DORIGUMI_SSH_KEY_FILE=/secure-path/dorigumi_cloud_ed25519
chmod 600 "$DORIGUMI_SSH_KEY_FILE"
node .migration/install-ssh.mjs
ssh -F ~/.ssh/dorigumi-migration/config dorigumi-deploy 'true'
```

安装器只写独立的 `~/.ssh/dorigumi-migration/`，不会覆盖 `~/.ssh/config`。云端 SSH 配置启用严格主机公钥校验和非交互认证。

通过门禁且确认目标环境实际支持 SSH/scp 网络后，按原项目部署流程打包和上传：

```bash
tar -czf release.tgz dist dist-server package.json
scp -F ~/.ssh/dorigumi-migration/config release.tgz dorigumi-deploy:/tmp/
```

生产目录为 `/home/ubuntu/dorigumi`，活动链接为 `current`，服务为 `dorigumi` 和 `nginx`。部署原件包含历史日期、归档名、资产名和预期旧版本；必须按新发布版本重新核实后使用。保持服务器 `.env` 和下载/Chromium 等运行期配置，不把前端凭据库当作服务器配置替换。

本次只导出本机文件，没有连接生产服务器，没有上传、重启、发布或修改数据库。云端初始化和 SSH 实际连通性尚需在目标环境验证。

## Skills 与工具可用性

云端版本将 skills 放在仓库根目录的 `.agents/skills/`，与官方的仓库技能发现规则一致；全局及外层项目规则合并到仓库根目录，因为外层工作目录不会随 Git checkout 自动迁移。[官方 skills 说明](https://learn.chatgpt.com/docs/build-skills)、[官方 AGENTS.md 说明](https://learn.chatgpt.com/docs/agent-configuration/agents-md)

导出 skill 文件不会安装 Agent Reach 的 CLI 后端、浏览器、Supabase MCP 或多 agent 能力。按具体任务需要在云端另行配置，并用实际调用验证可用性。不要自动迁移本机浏览器登录态、cookie、MCP OAuth token 或其他平台凭据。

`VALIDATION.md` 记录本次实际运行的检查及尚未验证的事项。
