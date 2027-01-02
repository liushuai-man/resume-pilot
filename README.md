# Resume Pilot · AI 简历助手

用一份简历准备一个目标岗位。先写下项目经历，再对照职位描述找出缺少的细节，最后在模拟面试里练习回答追问。

[离线交互原型](./resume-pilot-prototype-v2-refined.html) · [启动项目](#本地启动) · [配置登录与模型](#登录与模型配置) · [开发与测试](#开发与测试) · [文档中心](./docs/README.md)

## 项目版本

当前开发版本为 **0.2**。以根目录 `package.json` 的 `version` 为准，前后端同步使用完整版本号 `0.2.0`。文档中的 V2、V3 表示产品规划阶段。

整体优化完成并确认发布后，将三个清单同步更新到 `1.0.0`，用同一提交部署服务器并发布 GitHub Release `v1.0.0`。

## 选一种体验方式

| 想做什么 | 从哪里开始 | 数据与限制 |
| --- | --- | --- |
| 快速浏览界面 | 下载根目录的单文件 HTML，用浏览器打开 | 无需安装。登录、对话和分析均为演示 |
| 写简历、预览、导出 PDF | 启动应用，点击「不登录，直接使用」 | 游客草稿留在当前浏览器。清除站点数据前请导出备份 |
| 保存到账号、使用自己的材料分析 | 配置 GitHub 登录，在「设置」中添加聊天模型 | 真实 AI 请求会将相关材料发送到你选择的服务，可能产生费用 |

## 从一段经历开始

例如，简历中只有一句「负责新用户注册流程优化」。面试官可能会问，你发现了什么问题，为什么要改，怎么知道改动有效？

| 入口 | 可以尝试的操作 |
| --- | --- |
| 我的简历 | 补充你亲自做过的工作，调整模块顺序，检查分页。应用建议后，可在优化历史里查看记录、撤销符合条件的改动 |
| Chat | 选中简历，问「这段项目经历还缺哪些事实？请先提问」。可以添加岗位描述（JD），也可以不选简历直接讨论求职计划 |
| 模拟面试 | 围绕同一段经历逐题作答，中途可恢复场次。完成后查看逐题评价和报告 |
| 岗位信息 | 保存 JD，确认岗位画像，分别检查简历结构、内容质量与岗位匹配。结构检查（ATS）分数不能预测录用结果 |

在「设置 → 外观」中可以选择跟随系统、浅色或深色。简历预览保留白纸效果。

## 本地启动

准备 Node.js 22.13+（22 系列）或 24、pnpm 10.33.2，以及支持 Compose 的 Docker。Windows 可用 Docker Desktop。以下命令从仓库根目录运行。

### 1. 安装依赖并启动基础服务

```bash
pnpm run setup
pnpm infra:up
```

请写完整的 `pnpm run setup`，避免调用 pnpm 自带的 setup。脚本按前后端各自的锁文件安装依赖，生成 Prisma Client。根目录缺少 `.env` 时，会从[开发模板](./config/env/.env.example)创建。若检测到旧版应用目录中的配置，请先将其合并到根目录。

[本地 Compose](./docker-compose.local.yml) 提供 PostgreSQL 17（含 pgvector）和 Redis 8，默认端口为 5432 和 6379。

### 2. 应用迁移并运行

**先确认根目录 `.env` 的 `DATABASE_URL` 指向本地开发库。** 迁移命令会修改目标数据库。

```bash
pnpm --dir backend prisma:deploy
pnpm dev
```

打开 [应用首页](http://localhost:5173/)，点「不登录，直接使用」创建一份简历。访问 [后端健康接口](http://localhost:3001/health) 应看到 `"status": "ok"`。

- 需要内置模板时，迁移后另开终端执行 `pnpm --dir backend init:templates`。生成缩略图需要 Puppeteer 浏览器环境。
- 日常启动只需在基础服务运行时执行 `pnpm dev`。依赖或 Prisma schema 改动后重跑 setup，有新迁移时再执行部署迁移命令。
- 按 Ctrl+C 停止开发进程。执行 `pnpm infra:down` 可停止基础服务并保留数据卷。

## 登录与模型配置

1. 按 [GitHub 登录配置与排查](./docs/operations/github-login.md) 核对或注册 OAuth 应用。默认本地回调地址为 `http://localhost:3001/api/auth/github/callback`，须与服务端配置一致。
2. 在根目录 `.env` 填写 `GITHUB_CLIENT_ID`、`GITHUB_CLIENT_SECRET`、`GITHUB_REDIRECT_URI`，运行 `pnpm check:github` 核对配置后重启服务。未配置授权时仍可使用游客模式。
3. 登录后进入 [设置 → AI 模型](http://localhost:5173/settings?tab=models)，添加 OpenAI 兼容服务的地址、模型名和 API Key，设为默认聊天模型。在 Chat 发送普通问题验证连接。诊断脚本使用的 Key 不会自动成为账号的默认模型。

聊天模型用于问答、润色、分析和面试。向量模型用于长期记忆检索，可选配。向量服务不可用时可回退到关键词检索。

### 保存与数据安全

- 登录后，编辑器在停止修改约 2 秒后自动保存。出现版本冲突时，先复制尚未保存的内容，再刷新核对。撤销与后续手动编辑冲突时会保留新内容。
- 建议先用合成材料测试。简历、岗位描述和面试回答可能随请求发送给模型服务。部分分析遇到截断或格式错误会重试，可能额外计费。运行真实模型评测前需确认目标与授权，详见 [AI 评测与校准](./docs/evals/README.md)。
- 密钥只放在服务端配置或账号的模型设置中。不要提交本地环境文件，也不要在 `VITE_` 变量中存放密钥。

## 常见问题

| 现象 | 排查方法 |
| --- | --- |
| Windows 上 `node -v` 正常，`pnpm` 却提示找不到 Node 22 | 在 PowerShell 运行 `Get-Command node,pnpm -All` 查看命令来源。若多套版本管理器冲突，可临时用 `npm exec --yes --package=pnpm@10.33.2 -- pnpm dev` 启动 |
| 拉取镜像时出现 `auth.docker.io/token` 或 `EOF` | 检查 Docker Desktop 的代理设置。使用系统代理，或仅填写代理软件实际监听的 URL。用 `docker compose --env-file .env -f docker-compose.local.yml pull` 单独重试下载 |
| Prisma 报 `P1001` | 运行 `docker compose --env-file .env -f docker-compose.local.yml ps`，确认 `db` 和 `redis` 健康，核对 `DATABASE_URL` 的主机和端口后再执行迁移 |
| 首页能打开，API 请求失败 | 先检查后端健康接口。Vite 默认把 `/api` 和 `/uploads` 转发到 `http://localhost:3001`。更改后端 `PORT` 时同步调整根目录 `.env` 的 `DEV_API_TARGET`，重启开发进程 |

## 开发与测试

前后端独立维护 `package.json` 和 `pnpm-lock.yaml`。根目录的 [package.json](./package.json) 通过 [scripts/project.mjs](./scripts/project.mjs) 统一调度命令。添加依赖时使用 `pnpm --dir frontend add <包名>` 或 `pnpm --dir backend add <包名>`。

| 目录 | 职责 |
| --- | --- |
| [frontend/src](./frontend/src/) | React 18、TypeScript、Vite。页面和组件位于 `pages/`、`components/`，Zustand 状态位于 `store/`，请求封装位于 `api/` |
| [backend/src](./backend/src/) | Express、TypeScript。路由、控制器和业务逻辑分别位于 `routes/`、`controllers/`、`services/` |
| [backend/src/ai](./backend/src/ai/) | LangChain 与 LangGraph 工作流、提示词、模型接入和记忆检索 |
| [backend/prisma](./backend/prisma/) | 数据模型和数据库迁移 |
| [config/env](./config/env/) | 开发、测试和生产配置模板。实际使用的 `.env`、`.env.test`、`.env.production` 放在根目录，不提交凭据 |
| [frontend/e2e](./frontend/e2e/) · [backend/src/evals](./backend/src/evals/) | 浏览器回归用例和 AI 固定评测样本 |

### 验证改动

```bash
pnpm check
pnpm --dir frontend exec playwright install chromium
pnpm test:e2e
pnpm test:hmr
```

- `pnpm check` 依次运行两端的 lint、类型检查、单元测试和生产构建。只跑单测可用 `pnpm test`，查看覆盖率可用 `pnpm test:coverage`。
- 首次运行浏览器测试前安装 Chromium。`pnpm test:e2e` 使用前端构建产物，覆盖桌面和移动端的游客流程、Chat、简历切换和保存等场景。测试拦截 API，真实数据库与模型需分别验证。
- `pnpm test:hmr` 验证 Vite 热更新。隔离数据库测试使用独立的 `.env.test` 和以 `_test` 结尾的数据库，操作见[开发与验证流程](./docs/operations/development.md)。

### 修改界面

共享组件位于 [components/common](./frontend/src/components/common/)。增删查改使用 [CrudButton](./frontend/src/components/common/CrudButton.tsx)，悬浮提示使用 [AppTooltip](./frontend/src/components/common/AppTooltip.tsx)。主题和组件颜色集中在 [colors.css](./frontend/src/theme/colors.css)。修改实际界面后，记得同步根目录原型，保留历史评审快照。

## 部署与贡献

- **生产部署**　从[生产模板](./config/env/.env.production.example)准备根目录 `.env.production`，按[部署指南](./docs/operations/deployment.md)构建容器、执行迁移并检查服务。勿复用开发密钥或将凭据写入 `VITE_` 变量。
- **产品范围**　[文档中心](./docs/README.md)区分已实现行为和后续目标。3.0 的发布条件见[集中验收清单](./docs/testing/v3-acceptance-checklist.md)。
- **参与开发**　先阅读[仓库约定](./AGENTS.md)及对应的[前端指南](./frontend/AGENTS.md)或[后端指南](./backend/AGENTS.md)。提交与发布检查见 [CI/CD](./docs/operations/ci-cd.md)。

## 使用范围

仅用于学习、研究与项目展示。正式商用前请补充许可证、隐私政策和模型服务合规说明。
