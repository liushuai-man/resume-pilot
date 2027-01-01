# ResumePilot CI/CD

PR 和非 `main` 分支推送运行 `ci.yml`。推送 `main` 或手动发布时，`deploy.yml` 先调用同一个 `quality.yml`；质量检查通过后才构建前后端镜像并推送至 GHCR，随后通过 SSH 连接 ECS，执行数据库迁移并更新容器。ECS 不再本地构建镜像。

## 发布前检查

- 前后端分别使用冻结锁文件安装，在 Node 22/24 上运行 lint、类型检查、自动发现的单元测试、源码覆盖率与生产构建。
- 独立 PostgreSQL + pgvector / Redis 服务验证全新迁移、重复迁移和 API 集成测试。
- Chromium 桌面/移动端验证游客流程，另检查 Vite HMR；失败保留截图和 trace，报告保存 7 天。
- 在 Node 22 作业中生成生产依赖审计 JSON。审计步骤当前 `continue-on-error`，仅报告，不阻断发布；现有漏洞 backlog 见 [检查报告](../testing/2026-11-02-development-audit.md)。不能把质量门禁通过理解为依赖安全验收通过。

CI 不发送真实模型请求，不使用生产数据库，也不要求 ECS 参与测试。
分支保护需要仓库管理员在 GitHub 中将相应质量作业设为必需检查；仓库中的 YAML 不会自动开启该设置。
本地复现命令见 [开发与验证流程](./development.md)。

## GitHub Secrets

在仓库的 `Settings -> Secrets and variables -> Actions` 中配置：

| Secret | 示例 | 说明 |
| --- | --- | --- |
| `ECS_HOST` | `120.55.2.225` | ECS 公网 IP |
| `ECS_PORT` | `22` | SSH 端口 |
| `ECS_USER` | `root` | 当前部署用户 |
| `ECS_SSH_PRIVATE_KEY` | `-----BEGIN OPENSSH...` | 部署专用私钥完整内容 |

服务器必须保留 `/root/resume-pilot/.env.production`。流水线不会上传或覆盖该文件，也不会删除 PostgreSQL、Redis 和上传文件的数据卷。

## 首次启用

1. 将 CI/CD 文件提交并推送到 `main`。
2. 打开仓库的 `Actions` 页面，查看 `Build and deploy`。
3. 工作流也可以通过 `Run workflow` 手动执行。
4. 部署完成后访问 `http://120.55.2.225` 并检查主要功能。

工作流使用仓库自己的 `GITHUB_TOKEN` 登录 GHCR，不需要额外创建 PAT。镜像可以保持私有，ECS 每次发布时会获得本次任务的临时读取凭据。

## 服务器手动检查

CI/CD 使用独立生产 Compose 文件。需要手动查看时执行：

```bash
cd /root/resume-pilot
docker compose --env-file .env.production -f docker-compose.production.yml ps
docker compose --env-file .env.production -f docker-compose.production.yml logs --since=10m gateway "backend-$(awk 'NR==1 {print $2}' routes/active.conf)"
```

需要手动重新部署当前 GHCR 镜像时执行：

```bash
cd /root/resume-pilot
IMAGE_TAG="$RELEASE_SHA" FORCE_RELEASE=true sh docker/deploy.sh
```

## 资源说明

镜像编译发生在 GitHub Actions。RELEASE_SHA 使用已发布镜像的完整提交 SHA。2 核 2 GB 推荐 low-memory，配置、旧单组迁移、回滚和资源验证见[生产部署](./deployment.md)。
