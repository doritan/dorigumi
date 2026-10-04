# 本机迁移技能目录

11 个本机 skills 已安装在项目 `.agents/skills/`。当前聊天的运行时技能列表未
刷新这些文件；按下表匹配任务并直接读取对应 SKILL.md，可立即使用其流程和
参考资料。新会话需核实自动发现结果，不能将文件复制视为账号或工具安装。

| Skill | 使用场景 | 入口 |
| --- | --- | --- |
| adding-video-source-rules | 新增或修改视频源解析规则 | `.agents/skills/adding-video-source-rules/SKILL.md` |
| web-black-screen-troubleshooting | 网站或播放器黑屏、资源和发布问题 | `.agents/skills/web-black-screen-troubleshooting/SKILL.md` |
| apple-design | Apple 风格界面、手势、动画和交互 | `.agents/skills/apple-design/SKILL.md` |
| karpathy-guidelines | 实施小范围、可验证的代码改动 | `.agents/skills/karpathy-guidelines/SKILL.md` |
| generate-code-map | 生成有源码证据的代码地图 | `.agents/skills/generate-code-map/SKILL.md` |
| agent-reach | 互联网信息检索及平台后端路由 | `.agents/skills/agent-reach/SKILL.md` |
| supabase | Supabase 数据、认证、CLI 和 MCP | `.agents/skills/supabase/SKILL.md` |
| supabase-postgres-best-practices | Postgres 查询、结构和性能 | `.agents/skills/supabase-postgres-best-practices/SKILL.md` |
| subagent-verified-development | 用户要求并允许的多任务子代理实施 | `.agents/skills/subagent-verified-development/SKILL.md` |
| sol-project-planner | 大项目的方案和分阶段规划 | `.agents/skills/sol-project-planner/SKILL.md` |
| luna-milestone-runner | 执行已有 PLAN 和 PROGRESS 的批准计划 | `.agents/skills/luna-milestone-runner/SKILL.md` |

每个 skill 的触发条件和边界以文件正文为准。规则原件、原始 skill 文件和
历史发布脚本保存在 `.migration/local-export/originals/`；保留历史脚本用于参考，
执行新发布前需替换日期、归档名和旧版本假设。

Supabase 插件账号连接已在此聊天验证；迁移文件不包含 MCP OAuth 登录态。
代码地图校验器已在 Linux Node 24 运行附带样例，通过结构及引用检查，未核对
样例的原始源码。Agent Reach 的各平台后端和登录态需用 doctor 逐项核实。
当前工具没有 `GPT-5.6 Luna` 模型选项；执行相关里程碑流程前应明确采用目标
环境支持的模型，不以现有文件作为该模型可用的证明。
