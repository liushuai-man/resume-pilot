# 阿里云 ECS 生产部署

以下流程针对新购的单台 x86_64 Linux ECS。2 核 2 GB 优先使用低内存模式，接受更新时短暂不可用。上线前按下文在同规格测试机压测。数据库、Redis 和上传文件保存在本机命名卷。新实例无法自动恢复已释放实例的文件，旧数据需要从备份恢复。

## 首次上线

1. 安装 Docker Engine、带 `up --wait` 和 `start --wait` 的 Compose v2 插件和 `flock`，确认 ECS 能拉取 GHCR 和 Docker Hub 镜像。部署用户需要 Docker 权限。限制 SSH 来源，同时确保所用 Actions runner 可达。无需开放 4000、5432、6379。
2. 在工作流指定的 `/root/resume-pilot` 建目录并设置权限 700。将仓库 [生产模板](../../config/env/.env.production.example) 安全复制到该目录的 `.env.production`，权限 600。设置随机数据库密码，同步更新 DATABASE_URL（主机 db），Redis 主机用 redis，后端 PORT=4000。固定保存 JWT_SECRET 和 MODEL_CONFIG_ENCRYPTION_KEY。若恢复旧数据，使用原加密密钥。
3. 建议设置 `APP_PORT=127.0.0.1:8081`，由宿主机 HTTPS 反向代理转发到该端口，保留 Host，禁用流式响应缓冲，读取超时至少 600 秒。配置证书和域名，按公网 HTTPS 地址填写 FRONTEND_URL、CORS_ORIGIN 和 [GitHub OAuth 回调地址](./github-login.md)，设置 COOKIE_SECURE=true。默认 APP_PORT=80 会直接发布 HTTP。对外开放 HTTPS，按需开放 HTTP。
4. 按 [CI/CD](./ci-cd.md) 启用并手动发布 main。脚本自动启动数据库、执行迁移并切换网关。首次为空库时，登录服务器初始化简历模板，已有自定义数据时先核对再执行。

```sh
cd /root/resume-pilot
compose() { docker compose --env-file .env.production -f docker-compose.production.yml "$@"; }
active=$(awk 'NR==1 {print $2}' routes/active.conf)
compose ps
compose exec -T "backend-$active" node dist/init-templates.js
curl -fsS http://127.0.0.1:8081/health
```

确认公网首页、登录、上传、简历编辑和 PDF 输出。若沿用旧版单组容器，在维护窗口备份数据库、上传卷和旧容器 /uploads，保留原项目名和卷。首次切换自动识别运行中的 backend 和 frontend，补拷 /uploads 中缺少的文件，短暂停机释放端口，失败时重新启动旧容器。若仅有一个仍在运行，先恢复完整旧组。不要执行 `down -v`。

## 更新与恢复

使用同一项目目录和 Compose 项目名。网关独占 APP_PORT，各组前后端使用独立网络。只运行发布脚本，直接对所有服务执行 up 会同时重建两组。数据库、Redis 和网关采用 --no-recreate，变更其端口或配置需要单独维护。

在服务器 .env.production 中按行填写以下选项（无引号，shell 同名变量优先）。新示例推荐低内存，旧配置未指定策略时保持蓝绿。

```dotenv
DEPLOY_STRATEGY=low-memory
DRAIN_SECONDS=90
```

1. GitHub Actions 构建并推送 SHA 镜像。ECS 获取发布锁、校验配置、串行拉取后端和前端，首次还拉取网关。确认 PostgreSQL 和 Redis 健康。保持 Compose 项目名，禁止删卷。
2. `low-memory` 先停止领取任务，优雅停止旧前端和后端，再执行一次性 Prisma 迁移。此时入口可能返回 502。迁移退出后，依次启动候选后端和前端，分别等健康。无双后端重叠。失败时先停候选，直接启动原容器，使用原镜像与原环境。
3. `blue-green` 保持旧组在线完成相同迁移与候选检查。验证候选 /health 后原子替换路由、测试并重载 Nginx，检查首页 X-Release 和 /health。失败时恢复旧路由并验证。两种模式均在验证后保留旧容器和镜像，首次无旧版本时失败仅停候选。不要在回滚窗口清理镜像。
4. 蓝绿切流成功后立即向旧前端发送 SIGQUIT，等待现有请求结束。两层 Nginx 均关闭响应缓冲，读取超时 600 秒。后端收到 SIGTERM 后等待 HTTP 连接和当前任务完成。每组共享 DRAIN_SECONDS 预算（1–600 秒，后端至少 1 秒），空闲即退。超过预算的 SSE、AI 或 OCR 可能中断，已付费请求不自动重发，超时任务按现有规则标记失败。根据实测长请求调整。只有 routes/worker 指定的后端领取任务和定期清理，候选验证期间不运行，旧组退出后再交接。
5. 仅发布向后兼容的迁移。先加可空列或新表并兼容旧读写，待回滚窗口结束再另行收缩。提前备份 PostgreSQL、uploads_data、环境文件和密钥。脚本不逆向迁移，不撤销任务副作用。迁移失败需检查 Prisma 状态。主机断电或 SIGKILL 无法执行退出陷阱，恢复时核对路由、worker 文件、健康和在运行的容器，再按需用 FORCE_RELEASE=true 重发。

发布异常时检查 `head -1 routes/active.conf`、`compose ps -a` 和 `compose logs --since=10m gateway`，对照首页 X-Release。优先在 main 回退问题提交重新发版。紧急情况下确认数据库兼容、旧镜像存在并登录 GHCR 后，用上一版完整 SHA 执行：

```sh
cd /root/resume-pilot
IMAGE_TAG='替换为上一版40位SHA' PROJECT_DIR="$PWD" sh docker/deploy.sh
```

手动回退后修复 main 再恢复正常发布。定期做异机备份和恢复演练，配置 ECS 到期及磁盘告警。

## 在隔离测试机复测

使用 2 vCPU、2 GB 内存和独立卷，不连接生产库或真实模型。先运行 `sh docker/test-deploy.sh` 模拟首次、重复发布、迁移失败、候选健康失败及切流失败。再用实际已构建的镜像 SHA，在测试机一个终端采样，另一个终端依次执行首次和两次更新，分别设置上述策略。每轮检查首页、健康、简历保存、打印、上传文件及 Redis 测试键。用测试专属坏镜像或在测试副本给候选后端覆盖 `healthcheck.test: ["CMD", "false"]`，确认发布非零退出、旧版本恢复、失败组停止。

```sh
while :; do
  date -Is
  free -m
  docker stats --no-stream --format '{{.Name}} {{.MemUsage}}'
  sleep 1
done | tee memory.log
# 另一终端，在测试项目目录运行
IMAGE_TAG="$TEST_SHA" PROJECT_DIR="$PWD" sh docker/deploy.sh
docker compose --env-file .env.production -f docker-compose.production.yml ps -a
docker inspect -f '{{.Name}} {{.State.OOMKilled}} {{.State.ExitCode}}' $(docker compose --env-file .env.production -f docker-compose.production.yml ps -aq)
journalctl -k --since '1 hour ago' | grep -Ei 'out of memory|oom-kill'
```

按 MemTotal 减 MemAvailable 核对整机低负载 1.2 GB、更新峰值 1.7 GB 目标，并检查 Swap 增量。容器统计不含宿主开销，间隔采样可能漏掉短峰。不要用大 Swap 或任意容器硬限制代替验收。
