# 阿里云 ECS 生产部署

以下流程针对新购的单台 x86_64 Linux ECS。发版时两个版本会短暂共存，建议先用 2 核 4 GB 以上实例压测，按实际内存和磁盘调整。数据库、Redis 和上传文件保存在本机命名卷。新实例无法自动恢复已释放实例的文件，旧数据需要从备份恢复。

## 首次上线

1. 安装 Docker Engine、带 `up --wait` 的 Compose v2 插件和 `flock`，确认 ECS 能拉取 GHCR 和 Docker Hub 镜像。部署用户需要 Docker 权限。限制 SSH 来源，同时确保所用 Actions runner 可达。无需开放 4000、5432、6379。
2. 在部署用户的 `~/resume-pilot` 建目录并设置权限 700。将仓库 [生产模板](../../config/env/.env.production.example) 安全复制到该目录的 `.env.production`，权限 600。设置随机数据库密码，同步更新 DATABASE_URL（主机 db），Redis 主机用 redis，后端 PORT=4000。固定保存 JWT_SECRET 和 MODEL_CONFIG_ENCRYPTION_KEY。若恢复旧数据，使用原加密密钥。
3. 建议设置 `APP_PORT=127.0.0.1:8081`，由宿主机 HTTPS 反向代理转发到该端口，保留 Host，禁用流式响应缓冲，读取超时至少 600 秒。配置证书和域名，按公网 HTTPS 地址填写 FRONTEND_URL、CORS_ORIGIN 和 [GitHub OAuth 回调地址](./github-login.md)，设置 COOKIE_SECURE=true。默认 APP_PORT=80 会直接发布 HTTP。对外开放 HTTPS，按需开放 HTTP。
4. 按 [CI/CD](./ci-cd.md) 启用并手动发布 main。脚本自动启动数据库、执行迁移并切换网关。首次为空库时，登录服务器初始化简历模板，已有自定义数据时先核对再执行。

```sh
cd ~/resume-pilot
compose() { docker compose --env-file .env.production -f docker-compose.production.yml "$@"; }
active=$(awk 'NR==1 {print $2}' routes/active.conf)
compose ps
compose exec -T "backend-$active" node dist/init-templates.js
curl -fsS http://127.0.0.1:8081/health
```

确认公网首页、登录、上传、简历编辑和 PDF 输出。若沿用旧版单组容器，在维护窗口备份数据库、上传卷和旧容器 /uploads，停旧前后端并释放入口端口，保留原项目名和卷。不要执行 `down -v`。

## 更新与恢复

使用同一项目目录和 Compose 项目名。网关独占 APP_PORT，各组前后端使用独立网络。只运行发布脚本，直接对所有服务执行 up 会同时重建两组。数据库、Redis 和网关采用 --no-recreate，变更其端口或配置需要单独维护。

发布先迁移共享数据库，再检查候选容器及其 /health。Nginx 重载后检查首页版本头和后端，失败恢复原路由，成功后等待 90 秒再停旧组。超长请求可能中断，已打开的页面需刷新获取新资源。后台任务在双组共存时也可能运行。迁移必须兼容旧版本，提前备份 PostgreSQL、uploads_data、环境文件及密钥。回切路由不会撤销迁移或任务副作用。

发布异常时检查 `head -1 routes/active.conf`、`compose ps -a` 和 `compose logs --since=10m gateway`，对照首页 X-Release。优先在 main 回退问题提交重新发版。紧急情况下确认数据库兼容、旧镜像存在并登录 GHCR 后，用上一版完整 SHA 执行：

```sh
cd ~/resume-pilot
IMAGE_TAG='替换为上一版40位SHA' PROJECT_DIR="$PWD" sh docker/deploy.sh
```

手动回退后暂停自动发布，修复 main 再恢复，否则定时任务会补发 main。定期做异机备份和恢复演练，配置 ECS 到期及磁盘告警。
