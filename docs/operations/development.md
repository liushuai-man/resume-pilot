# 开发与验证流程

## 工具与边界

使用 Node 22（`.node-version`）或 24、pnpm 10.33.2、Docker Compose v2。
两端保持独立依赖与锁文件，根目录只有无依赖的命令编排，不是统一 pnpm workspace。
不用在根目录安装依赖，直接执行 `pnpm run setup`。注意使用 `run setup`，避免调用 pnpm 自带的 `setup` 命令。

## 从新检出到源码热更新

```bash
pnpm run setup
pnpm infra:up
pnpm --dir backend prisma:deploy
pnpm dev
```

初始化不会覆盖已有根目录 `.env`，也不会自动迁移或改写数据库。默认数据库密码仅供本机开发，切勿用于生产。若修改它，同时修改该文件的 `DATABASE_URL` 和 `LOCAL_POSTGRES_PASSWORD`。
`JWT_SECRET` 与 OAuth 配置供后端使用；登录前填入 GitHub 应用的 ID、密钥和回调地址。AI 配置加密密钥按 `config/env/.env.production.example` 的格式配置；不把真实凭据放入版本库。

前端在 5173 运行，代理 `/api`、`/uploads` 到 3001；`VITE_API_BASE_URL` 留空使用同源 API。
后端改端口时，在根目录 `.env` 配置 `DEV_API_TARGET`，示例见 `config/env/.env.example`。Vite 只将 `VITE_` 前缀变量暴露给前端应用，凭据不得使用该前缀。
共享的开发 `.env` 省略 `NODE_ENV`，由应用命令决定运行模式，后端开发默认值为 `development`。
Vite 使用严格端口，端口占用会明确失败。根 `pnpm dev` 在一个应用退出时停止另一个应用；Ctrl+C 结束整组进程。
前端组件由 Vite 更新，后端导入的源码和根目录 `.env` 改动由 `tsx watch` 重启。依赖、生成客户端变化后重启开发进程；新增测试文件后重启测试监听。

如果后端启动后出现“岗位任务队列不可用”，先看错误码。缺表或缺列时，检查当前 API 连接的数据库是否应用了[岗位任务迁移](../modules/job-workbench.md#部署与验证)。这一步发生在调用模型之前。连接或权限错误需先检查数据库服务和账号权限。

在仓库根目录执行以下命令查看迁移状态。后端启动时显式加载根目录 `.env`，直接执行 Prisma CLI 不会运行后端加载器。以下命令通过 Node 指定同一文件，已导出的环境变量优先。面试接口返回缺表或缺列时，同步核对 interview_runs、interview_personas、practice_summaries、interview_results 和 interview_review_links。

```bash
pnpm --dir backend exec node --env-file-if-exists=../.env node_modules/prisma/build/index.js migrate status
```

确认目标为预期开发库、已备份重要数据并审阅全部待执行迁移后，停止开发进程，依次运行 `pnpm --dir backend prisma:deploy`、`pnpm --dir backend prisma:generate` 和 `pnpm dev`。部署命令会应用所有待执行迁移。若只补齐了数据库且 API 仍在运行，队列会在 30 秒后重试，连续故障期间每个错误码只记录一次，包含首次失败的阶段，成功后会输出“岗位任务队列已恢复”。

模板初始化是可选的 `pnpm --dir backend init:templates`，模板图片仅在离线开发环境生成。确认目标库后，在 backend 下运行 `pnpm exec playwright-core install chromium`（或设置 CHROMIUM_PATH）和 `pnpm generate:thumbnails`。脚本更新模板记录，输出到 `backend/src/uploads/templates`。首页直接渲染 React 预览，服务器不补图。
`pnpm infra:down` 停止本地基础服务但不删除数据卷。

已有部署可继续使用根目录 `.env.production`，由 Docker Compose 注入。旧版分目录配置需手动将所需项合并到根目录。合并前保留本机备份，合并后移走旧包目录中的 `.env`，避免 Prisma CLI 自动拾取它。测试配置统一使用根目录 `.env.test`，避免与开发数据库混用。

## 日常检查

| 根命令 | 检查范围 |
| --- | --- |
| `pnpm lint` | 两端 ESLint 推荐规则，历史 any/未使用声明暂不强制 |
| `pnpm typecheck` | 前端源码、Vite/Playwright 配置、后端源码及集成测试 |
| `pnpm test` | 自动发现两端 `src/**/*.test.ts`，失败或零测试返回非零状态 |
| `pnpm test:coverage` | 同样的测试，输出源码覆盖率和每个包的 `coverage/` 原始 V8 数据 |
| `pnpm build` | 两端生产构建 |
| `pnpm check` | 依次完成 lint、类型检查、单元测试、构建，遇错即停 |

每个应用均可独立执行对应脚本，前端测试不依赖后端 node_modules。
在应用目录执行 `pnpm test:watch` 可监听测试；真实模型调用不在单元测试之中。
覆盖率只反映被加载的源码，不代表全部仓库代码已被测到；当前没有强设全仓覆盖率阈值。
没有引入批量格式化；`.editorconfig` 规范基础编辑行为，`.gitattributes` 保证 shell/YAML/工具脚本的换行。

## 浏览器与 HMR

```bash
pnpm --dir frontend exec playwright install chromium
pnpm build
pnpm test:e2e
pnpm test:hmr
```

生产冒烟使用 4173，覆盖桌面与移动端：同源 API、游客创建/保存/刷新和导入登录边界。
API 通过固定响应隔离，不代表真实后端或 OAuth/模型服务验收。
HMR 测试在 4174 启动 Vite，更新并清理一个临时模块，确认页面不刷新。
两个命令自行管理服务，不复用已有监听，失败生成截图和 trace，HTML 报告在 `frontend/playwright-report/`。
交互调试可在前端目录使用 `pnpm test:e2e:ui`。

## 隔离数据库集成测试

```bash
pnpm test:services:up
cp -n config/env/.env.test.example .env.test
pnpm --dir backend prisma:deploy:test
pnpm --dir backend build
pnpm --dir backend test:integration
pnpm test:services:down
```

PowerShell 可用 `Copy-Item config/env/.env.test.example .env.test`。复制前确认目标不存在。测试迁移和集成测试都要求数据库名以 `_test` 结尾。外部注入的同名变量优先于文件配置，运行前确认调用环境。
测试 Compose 使用独立项目名、15432/16379 本地端口、临时 PostgreSQL 存储，不触碰本地开发卷。
测试只允许数据库名以 `_test` 结尾，写入随机 ID 的专属记录并清理它们。
CI 对全新数据库执行两次 `migrate deploy`，随后检查认证、简历所有权隔离、软删除和编译后服务器启动。
服务器冒烟临时使用 4311，运行前保持该端口空闲。Docker 镜像下载失败时，不能把这些测试标为通过。

## 提交与发布

按改动运行相关局部测试，提交前用 `pnpm check`。影响游客流程或编辑布局时增加 `pnpm test:e2e`。
PR 与非 main 分支推送运行 CI；main 发布和手动发布复用同一组检查，通过后才构建镜像、部署。
具体配置和依赖审计的限制见 [CI/CD](./ci-cd.md)。真实模型评测遵循 [评测规则](../evals/README.md)，不使用生产凭据做普通测试。
