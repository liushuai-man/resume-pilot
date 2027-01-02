# ResumePilot CI/CD

PR 和非 main 分支推送运行 ci.yml。main 推送走 deploy.yml，复用同一份 quality.yml。仓库变量 `ECS_DEPLOY_ENABLED` 未设为 `true` 时仅做质量检查，定时任务跳过。

## 发布规则

- **自动发布**　每次 push 到 main（含合并）通过质量门禁后构建两个 SHA 标签的 GHCR 镜像。临时 runner 用独立数据库运行两次部署，初始化模板并在切换时每秒探测 /health。通过后才部署到阿里云 ECS。
- **每日补发**　北京时间 02:15（UTC 18:15）通过 SSH 对比 main 和服务器 routes/active.conf 首行的提交号。相同则跳过检查和构建，不同或首次上线则走完整流程。要求默认分支为 main，Actions 调度可能延后。此检查不代替可用性监控。
- **手动重发**　在 Actions → Build and deploy → Run workflow 选择 main，可强制重新部署同一提交，例如更新服务器环境变量后。其他分支跳过。回滚操作见[生产部署指南](./deployment.md)。
- 三种入口共用生产并发组，发布前重新核对 main 提交号，避免过期任务覆盖新提交。服务器另用 flock 互斥。SSH、拉取或迁移失败时查看工作流日志并修复，定时任务会在下一次调度时重新核对。

## 发布前检查

- 前后端分别使用冻结锁文件安装，在 Node 22/24 上运行 lint、类型检查、自动发现的单元测试、源码覆盖率与生产构建。
- 独立 PostgreSQL + pgvector / Redis 服务验证全新迁移、重复迁移和 API 集成测试。
- Chromium 桌面/移动端验证游客流程，另检查 Vite HMR；失败保留截图和 trace，报告保存 7 天。
- 在 Node 22 作业中生成生产依赖审计 JSON。审计步骤当前 `continue-on-error`，仅报告，不阻断发布；现有漏洞 backlog 见 [检查报告](../testing/2026-11-02-development-audit.md)。不能把质量门禁通过理解为依赖安全验收通过。

CI 不发送真实模型请求，不使用生产数据库，也不要求 ECS 参与测试。
分支保护需要仓库管理员在 GitHub 中将相应质量作业设为必需检查；仓库中的 YAML 不会自动开启该设置。
本地复现命令见 [开发与验证流程](./development.md)。

## 启用阿里云发布

1. 按[生产部署指南](./deployment.md)准备 ECS、HTTPS 和部署用户的 `~/resume-pilot/.env.production`。部署用户需能使用 Docker，流水线不上传环境文件。
2. 在 GitHub Settings → Environments 创建 production，限制仅 main 可部署。若启用人工审批，定时检查与发布也需要审批。将下列凭据配置为该环境的 Secrets。

| 名称 | 内容 |
| --- | --- |
| ECS_HOST | 新 ECS 的 IP 或主机名 |
| ECS_PORT | SSH 端口，例如 22 |
| ECS_USER | 部署用户名 |
| ECS_SSH_PRIVATE_KEY | 与服务器 authorized_keys 对应的部署专用私钥 |
| ECS_KNOWN_HOSTS | 从阿里云控制台核对的主机公钥行，标准端口用 `主机名 ssh-ed25519 公钥`，其他端口用 `[主机名]:端口 ssh-ed25519 公钥`，主机名与 ECS_HOST 一致 |

3. 确认仓库 Actions 对两个 GHCR 包有读写权限。构建任务使用可写 GITHUB_TOKEN，验收与服务器拉取仅使用只读权限，服务器使用临时 Docker 登录目录。
4. 将工作流合入 main 后，在 Settings → Secrets and variables → Actions → Variables 添加**仓库变量** `ECS_DEPLOY_ENABLED=true`，手动执行首次发布。仅修改变量不会触发 push。完成模板初始化和公网验收。
5. 暂停后续自动发布时将变量改为 `false`，同时检查已在执行的任务。清理旧镜像前保留回滚所需的 SHA。
