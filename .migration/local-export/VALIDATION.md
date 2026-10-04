# 验证记录

日期：2026-10-05（用户所在时区 Australia/Sydney）。验证在本机 Windows 上执行，尚未进入目标云端环境。

## 导出与隐私检查

| 检查 | 实际结果 |
| --- | --- |
| 实际 Git 根目录、分支和 commit | 已核实；见 manifest |
| 原仓库 `git status --porcelain=v1`、`git diff --stat` | 导出前后均为空 |
| 162 个跟踪文件 | 与原仓库逐一比对通过；导出 `.gitignore` 追加了凭据排除项 |
| 86 个规则、skill 和部署原件 | SHA-256 / 字节一致性比对通过 |
| 11 个 skills 的完整目录 | 已导出；含支持文件；重复 Agent Reach 已去重 |
| SSH 实际配置 `ssh -G dorigumi-deploy` | 主机、用户、端口 22、IdentitiesOnly 已核实，没有连接服务器 |
| known_hosts | 精确匹配目标主机，导出 3 条已有信任记录 |
| Supabase 凭据保存 | AES-256-GCM 独立加密；未输出值 |
| DPAPI 保存后解密往返 | 通过，在实际桌面用户上下文完成 |
| AES-GCM 篡改认证标签拒绝 | 通过 |
| PowerShell 加密与 Node 解密互通 | 通过，`--verify-only` 未写出明文 |
| 私密目录 ACL | 禁用继承，实际桌面用户与 SYSTEM 两条显式访问规则 |
| 普通迁移目录凭据扫描 | 打包前检查两项实际前端配置值、私钥头、secret key 和 JWT 特征 |

## 迁移脚本

- Node 语法检查、Python AST 检查、三个 PowerShell 脚本 AST 检查均通过。
- `_local/verify-tools.mjs` 通过：凭据导入、仅验证模式、拒绝覆盖、错误 key 拒绝、篡改拒绝、前端 anon/service role 检查、SSH 配置预检、运行时预检。
- 使用本机实际 `.env.local` 在内存运行 `build.mjs --check-only`，前端变量与 key 角色检查通过；值没有输出或写入普通迁移目录。
- 封包校验初次发现黑屏排查 skill 原件带 UTF-8 BOM，计数器未识别；云端副本已移除 BOM，原件保持一致，校验器也支持前导空白与 BOM。
- SSH 配置预检使用非真实测试文件，只验证配置装配和文件路径；没有冒充 SSH 登录验证。

## 源码快照门禁

在独立导出副本执行，复用本机现有依赖；不在原仓库写构建产物。构建使用合成测试 Supabase URL / anon JWT，只验证真实源码、依赖和构建流程，不验证远程 Supabase 服务。

1. 首次 `pnpm exec vitest run` 被 pnpm 11 的依赖自动同步中止：`ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`。没有批准或执行依赖目录重建。随后使用已核实的 `--config.verify-deps-before-run=false` 关闭自动同步。
2. `pnpm --config.verify-deps-before-run=false exec vitest run`：42 个测试文件，41 通过、1 失败；274 项测试，272 通过、2 失败。失败位于 `server/downloadManager.test.ts` 的完成缓存到期清理和旧任务到期清理，同时有 `ENOTEMPTY` 文件操作错误。
3. 原仓库直接调用 `node node_modules/vitest/vitest.mjs run server/downloadManager.test.ts`：1 个文件、10 项测试全部通过。此前一次原仓库 pnpm 命令因本机命令启动器解析问题报告 `vitest` 未识别，因此改用已安装依赖的实际 Node 入口。
4. 导出副本 `node node_modules/vitest/vitest.mjs run --fileParallelism=false`：42 个文件，41 通过、1 失败；274 项测试，273 通过、1 失败。失败为旧缓存导出新剧集名，报“任务尚未完成”及 `ENOTEMPTY`。结合第 3 步，表现存在时序不稳定；本次没有继续定位根因或修改源码。
5. `pnpm --config.verify-deps-before-run=false typecheck`：通过。
6. `node .migration/build.mjs`：真实执行 package.json 的 `tsc --noEmit`、前端 Vite 构建、Node 服务端 Vite 构建和 playwright-core 依赖复制，全部通过；前端变量标记检查通过。存在原项目的大 chunk 提示（超过 500 kB），未调整代码分包。

迁移包的源码保持原样。上述测试失败没有被隐藏，也没有把完整应用测试门禁标为通过。

## 尚未验证与缺失项

- 未在目标 Codex 云端执行安装、skill 自动发现、测试、页面预览或发布。
- 没有 SSH 私钥，未验证云端到生产服务器的 SSH/scp 网络和认证。
- 本机未发现 `SUPABASE_URL` 和 `SUPABASE_SERVICE_ROLE_KEY`，未读取生产服务器 `.env`，未验证特权管理 API。
- 未迁移或登录 Agent Reach 平台后端、浏览器、MCP OAuth 等工具状态。
- 未连接生产服务器、未修改数据库、未上传发布包、未切换 release 或重启服务。
