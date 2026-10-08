# GitHub Actions 发布

项目的私有仓库是 doritan/dorigumi。有效本机规则、11 个 skills 和云端
初始化文件随此次变更保存到仓库；原始规则和部署参考仍保留在 .migration/。

## 工作流

- Verify Dorigumi：PR、main 和迁移分支触发；运行应用测试、类型检查和部署
  工具测试。有实际公开 Supabase key 时构建，没有时明确报告构建未验证。
- Deploy Dorigumi：main 的应用/部署文件变更或 main 上手动执行时触发。
  检查配置，运行测试和实际构建，保留发布包，然后通过专用身份上传。

发布工作流串行执行，不取消已经开始的发布。构建只使用公开配置，不需要
复制服务器 service-role key。部署以现有 Ubuntu 用户和服务权限为前提：
Node 22 或更高、Python 3、flock、非交互式 sudo 可重启 dorigumi、校验及
reload Nginx。现有环境文件和下载目录不会覆盖。

服务器在新的 releases 目录解包；激活前逐项检查归档路径、类型、文件和
SHA-256，并拒绝覆盖已有版本。以原子软链接切换 current，重启服务后检查
本机及公开域名的 HTML、JS/CSS 内容哈希和 MIME、未知 API 的 JSON 404、
匿名 downloads 401。失败会恢复旧软链接并重启；旧 release 始终保留。
若恢复命令本身失败，日志明确要求人工恢复，不报告回滚成功。

番剧完整目录保存在 `shared/catalog/anime-catalog.json`。新 release 的
`.cache/catalog` 链接到此目录；首次升级从旧 release 的有效目录文件迁移，
已有共享目录不会被覆盖。新版本与回滚版本均保留已完成的目录数据，
避免每次更新后重新阻塞首屏。没有完整目录时应用先返回分页快速预览。

## GitHub 配置

仓库 Settings → Secrets and variables → Actions：

| 类型 | 名称 | 来源 |
| --- | --- | --- |
| Variable | VITE_SUPABASE_ANON_KEY | 项目的 publishable/anon key，不能填后端密钥 |
| Secret | DEPLOY_SSH_PRIVATE_KEY | 已获授权、服务器已信任且无需交互解锁的专用部署身份 |

URL 固定为当前 Supabase 项目。已核实的 3 条主机公钥保存在
.migration/deployment/known_hosts，工作流直接使用，严格检查主机身份。
SSH endpoint 为 ubuntu@43.160.200.196:22，公开验证域名 anime.dorigumi.com。
生产环境文件由现有服务器保留，后端密钥不进入 GitHub 构建或发布包。

配置程序使用官方 gh CLI，通过 stdin 传入值；不会把凭据显示在聊天/日志
或放进命令行参数。程序只操作此仓库和明确指定的文件。GitHub CLI 需要
可访问 api.github.com，并具有该仓库的 variables/secrets 写权限。

当前云端仅检查公开配置的命令：

```bash
python3 .migration/configure-github.py \
  --frontend-env .cloud-handoff/frontend.env --check-only
```

有正常 GitHub CLI 授权和网络的本机，可使用明确选择的真实文件执行：

```text
python .migration/configure-github.py --frontend-env .env.local --ssh-key <实际部署私钥路径>
```

不传 --ssh-key 时只配置公开变量。只有 --check-only 不写 GitHub；其余模式
会实际设置列出的变量和显式选中的身份。私钥只传入 GitHub Secret，不加入源码。
本机没有该私钥或服务器尚未信任对应公钥时，必须先补齐身份。

## 当前云环境配置

字段列表在 .migration/cloud-settings.json。它是具体设置清单，不是平台
可直接导入的 API 请求。当前工具只有 environment_status，没有环境保存、
Secret/文件绑定或 GitHub Actions Secrets 写入接口。普通 Git 访问可用，
而 executor 内 gh 对 api.github.com 的请求被 HTTP 策略拒绝。GitHub 插件
的仓库管理权限不意味着所有秘密管理 API 已作为工具开放。

应用需要 HTTPS：api.bgm.tv、next.bgm.tv、lain.bgm.tv、
lieattnufnvlzgpergiu.supabase.co、anime.dorigumi.com。配置 GitHub CLI 时
还需 api.github.com。保留 package_managers preset，媒体站点按任务补充。
VITE_SUPABASE_URL、VITE_SUPABASE_ANON_KEY 和 SUPABASE_URL 应在新任务
中可用；SUPABASE_SERVICE_ROLE_KEY 用安全运行时 Secret 提供。当前工作区
只有公开配置，不能从 publishable key 推导特权凭据；本次没有读取服务器环境。

授权已获得，剩余问题是配置接口和凭据不可用。部署工作流配置不足时先停止，
不会盲目连接或激活生产版本。线上发布结果仍需真实 Actions 运行验证。
