# 3.0 模块功能与字段核对

2026-12-10，基于当前 checkout 的路由、页面、后端服务和 schema 静态核对，以及单文件原型。表中“已满足”表示源码覆盖目标行为，业务验收仍须按[集中验收](./v3-acceptance-checklist.md)实测。其余状态为“部分满足”“需修改”“仅原型演示”“证据不足”。原型含固定响应和临时状态，不用来推断真实 AI 效果或持久化已经实现。

## 功能差距

证据列中的前端路由统一以[路由表](../../frontend/src/router/routes.ts)为准。原型锚点可在[历史快照](https://github.com/liushuai-man/resume-pilot/blob/a22f4e83cf927c3c6e9be0ed6552b6f5938e6259/docs/design/prototypes/resume-pilot-prototype-v2-refined.html)中查找。

| 编号及目标 | 状态与证据 | 验收场景 |
| --- | --- | --- |
| R1 简历列表、创建、模板、导入 | **已满足**。原型 `resume-grid`。实际有 [HomePage](../../frontend/src/pages/HomePage.tsx)、[简历路由](../../backend/src/routes/resume.routes.ts)和[上传路由](../../backend/src/routes/upload.routes.ts)。 | 账号创建及导入样本，游客创建本机简历，重开列表验证来源和权限。 |
| R2 独立编辑、预览、导出、优化历史 | **已满足**。原型 `editor-paper-slot`。实际有[编辑器](../../frontend/src/pages/ResumeEditorPage.tsx)、[优化历史](../../frontend/src/pages/ResumeOptimizationHistoryPage.tsx)和简历导出、撤销接口。 | 旧简历编辑项目描述后保存，预览与 PDF 使用同一正文，验证撤销保护后续手工改动。 |
| R3 新导航与带简历进入 Chat | **部分满足**。原型卡片有图标，对齐了 Chat 快捷入口；其侧栏顺序早于最新决定。实际 [WorkbenchPage](../../frontend/src/pages/WorkbenchPage.tsx) 读取 `resume` 查询参数。 | 核对一级顺序、手机抽屉和卡片跳转。从两份简历进入各自 Chat，校验无权限和已删除 ID。 |
| J1 JD 管理、生成、编辑与确认画像 | **已满足**。原型 `jc-workspace`。实际有 [JobCenterPage](../../frontend/src/pages/JobCenterPage.tsx) 和[岗位 API](../../backend/src/routes/job.routes.ts) 的创建、详情、删除、分析、画像更新、确认。 | 录入原文，重生成后核对版本，修改并确认画像，旧画像仍可用于历史证据归属。 |
| J2 结构检查、内容质量和匹配归属 | **部分满足**。岗位页和 API 已有独立能力，最新匹配 DTO 带版本及过期状态。原型结果固定。目标需把结构检查与岗位匹配的区别及过期原因跨入口一致呈现。 | 同一简历对两份画像运行匹配，修改简历或确认新画像后重开旧结果，核对标识与证据。无岗位时可运行结构检查。 |
| J3 岗位出发进入 Chat 或面试 | **仅原型演示**。快照 `job-optimize`、`job-practice` 带岗位；实际 Chat 路由只读取简历和会话，现有面试创建可接 `jobProfileId`。 | 已选岗位进入 Chat 或准备页，保留正确 JD 与画像。画像未确认或已删除时要求用户处理，不静默替换。 |
| I1 准备与记录合页 | **需修改**。原型 `iv-welcome` 与 `practice-records` 同页。当前 `/interviews` 进入 [InterviewPage](../../frontend/src/pages/InterviewPage.tsx)，历史使用[独立页面](../../frontend/src/pages/InterviewHistoryPage.tsx)；当时的 `InterviewCenterPage` 未挂载，后续已清理。 | 同页上部选择简历/岗位、下部显示记录，提交开始前无答题框。从岗位或 Chat 进入时预填材料。 |
| I2 冻结、题数、报告和重试 | **已满足**。原型仅固定三题。实际[面试路由](../../backend/src/routes/interview.routes.ts)和[面试服务](../../backend/src/services/interview.service.ts)定义会话、回答、结果、重试和材料快照。 | 用正式简历开场，途中编辑正文及画像，检查该场材料保持不变；重复提交、固定/自适应题数、报告失败后重试。 |
| I3 当前场次恢复与历史展示 | **部分满足**。已有会话与报告接口及历史入口；目标合页、跨入口归属、旧恢复资料的实际表现待验证。 | 断线、刷新、跨简历及账号切换后恢复正确场次。记录显示当时材料、进度、时间与状态，旧链接仍到达对应历史结果。 |
| C1 通用与简历会话 | **部分满足**。原型按简历记住本页消息。实际 [Chat 路由](../../backend/src/routes/ai.routes.ts) 与[会话服务](../../backend/src/services/workbench-chat.service.ts)已有创建、列表、读写、删除和归属约束。数据库及记忆隔离待验收。 | 两账号、两简历和一个通用会话并行，查阅旧消息及摘要，验证没有串用和迟到写入。 |
| C2 已有岗位、确认 JD、两类分析 | **仅原型演示**。原型 `wb-job-context`、`renderChatTask` 执行页面内逻辑。业务接口可以复用，但 Chat 服务当前以文本回合为主。 | 在 Chat 选择已有岗位并确认新增 JD，岗位页看到同一条记录。结构检查与匹配共享业务结果与失败状态。 |
| C3 正式应用、撤销与运行恢复 | **仅原型演示**。消息内应用仅更新本页正文。现有正式优化 API 与历史可复用，当前 Chat 路由没有对应改动集写入协议。 | 确认、跳过、重复应用及冲突保护通过；刷新后编辑器、预览、导出和优化历史一致；断流可恢复。 |
| X1 系统级旧数据、隔离、真实模型效果 | **证据不足**。无本轮数据库或真实模型结果。 | 以升级库、游客迁移、两账号和经授权真实模型样本执行集中验收。 |

## 字段与兼容

持久层以 [Prisma schema](../../backend/prisma/schema.prisma) 为准。以下目标是复用判断，新增字段或迁移须在实现时以真实旧数据样本验证后决定。

| 数据 | 当前映射与复用判断 | 缺口及旧数据验证 |
| --- | --- | --- |
| 简历与项目 | `Resume.id/title/template_id/content/updated_at` 对应正式资源与修订依据。项目对应 [ProjectItem](../../frontend/src/types/resume-document.ts) 的 `id/name/role/startDate/endDate/description/techStack/achievements` 与旧 `content.projects`；原型描述字段复用 `description`，技术栈仍是列表。见[转换代码](../../frontend/src/utils/resume-migration.ts)。 | 验证旧条目缺 ID、重复 ID、空时间、空列表和文本往返；导出及旧恢复快照不得吞掉字段。 |
| JD 与画像 | `JobDescription.id/title/company/raw_text/source_url` 对应 JD；`JobProfile.job_description_id/version/status/job_title/confirmed_at` 及职责、技能、关键词和解析版本对应画像。前端 [Job DTO](../../frontend/src/types/job.ts) 使用 camelCase。 | 原型只有名称和原文，复用现有可空字段及身份。区分 JD ID、具体画像 ID 和版本，核对未确认画像、旧草稿及删除后历史显示。 |
| 分析与证据 | `JobMatchAnalysis.resume_id/resume_updated_at/job_profile_id/requirements/dimensions` 可定位输入与证据，DTO 给出 `jobDescriptionId/jobProfileVersion/stale`。`ResumeContentAnalysis` 另有 `content_hash/issues`。两种分析各有模型、Prompt 和 evaluator 版本。 | 结构检查不复用匹配分数。核对同简历不同画像、过期报告与当前结果的读取；验证旧数据能否说明过期原因，证据缺失时显示实际状态。 |
| 面试材料及归属 | `InterviewResult.user_id/session_id/resume_id/position/status/pipeline_state/report` 支持场次及结果。服务端持有 `resumeSnapshot/jobProfileSnapshot/rubricSnapshot` 和题数配置，报告或恢复 DTO 可投影当时材料。 | 历史记录优先取快照；旧记录没有快照、简历已删除或 `resume_id` 为空时显示缺失状态，避免使用当前简历或当前画像补成当时材料。恢复键和旧报告字段需实测。 |
| Chat 和待审改动 | `ChatSession.user_id/resume_id/session_type` 和 `ChatMessage.content` 支持会话与消息。已完成优化可复用 `ResumeOptimizationAction.target_id/field_id/original_text/final_text/status` 及 `ResumeVersion` 恢复快照。 | 会话无独立岗位关系字段，现有文本回合也无可验证的运行、待审改动与基础修订契约。保留旧消息可读；实现时确认以会话级上下文或任务级材料引用承载岗位。评估是否需独立持久化，保留并发、幂等、来源版本和审阅状态。 |

当前各核心模块的源码覆盖统计为我的简历 2 项已满足、1 项部分满足；岗位信息 1 项已满足、1 项部分满足、1 项仅原型演示；模拟面试 1 项已满足、1 项部分满足、1 项需修改。岗位信息未闭合部分主要是复用已有 API 的跨入口呈现。模拟面试还需要重组首页并验证场次恢复，所以同等级下先做岗位信息。此顺序反映相对改造范围，详见[路线](../roadmap/v3-roadmap.md)。
