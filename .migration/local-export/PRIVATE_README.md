# 私密凭据保存说明

普通迁移包是 `dorigumi-codex-cloud.zip` 或 `dorigumi-codex-cloud.tar.gz`。二者不包含 `private/`。

`private/credentials.aesgcm.json` 保存本次从实际本机 `.env.local` 提取的两项前端 Supabase 配置。数据使用 AES-256-GCM 加密。

`private/unlock-key.dpapi` 保存 Windows DPAPI CurrentUser 保护的随机解锁材料。请保留在本机原 Windows 用户的保护上下文中；不能仅将此文件上传 Linux 后直接解锁。

`private/` 关闭了 ACL 继承，仅允许创建凭据库的 Windows 用户和 SYSTEM 访问。目录及文件不应加入 Git，也不应与普通迁移包一起上传。

运行 `private-access.ps1` 的操作均为显式选择，默认不会执行：

| Action | 行为 |
| --- | --- |
| `CopyFrontendEnv` | 把两项前端变量复制到剪贴板，供粘贴到私密配置 |
| `CopySupabaseDomain` | 把 Supabase 主机名复制到剪贴板，供配置网络域名 |
| `CopyUnlockKey` | 把随机解锁 key 复制到剪贴板，供粘贴到云端私密变量 |
| `ExportUnlockKeyFile` | 在私密目录创建独立明文解锁文件，拒绝覆盖 |

所有操作不打印值。剪贴板可能由系统历史或同步功能留存，使用后请清空。不要把内容发进聊天、日志或任务提示。

凭据导出授权只覆盖本次两项 Supabase 配置。SSH 私钥、其他平台 token、生产服务器环境文件没有读取或导出。服务器管理 key 在本机未发现，必须单独补齐。
