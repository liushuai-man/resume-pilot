# 模拟面试与陪练技术方案

2026-12-16 · 方案 v2.1 · 双层 LangGraph 分层设计已通过评审。现状核对基于 `45b7999`，新增接口、表和策略仍需分阶段验收。

### 决策与接入条件

[架构评审](./interview-graph-review.md)记录了 `b36355c` 的实验结果。本方案定义后续实现契约。当前正式入口继续创建旧场次，隔离验证通过后再开放新建。

| 已确定 | 开放新场次前必须验证 |
| --- | --- |
| 父图独占场次状态，实战与陪练独立决策 | 普通、流式、恢复、结束和重试路径统一校验持久版本。仅缺少版本的场次走旧流程，未知版本拒写 |
| 回答确认与生成分两次调用 | A 落库即返回确认。后续请求携带提交 ID，从 A 或 B 继续。读取详情不触发模型。旧提交重放仅返回原回执和当前阶段 |
| PostgreSQL 业务检查点先行 | 独立测试库验证并发认领、超时接管、迟到候选、重启与发布。租约持有者失效后不得提交 |
| 实战优先，专家逐步接入 | 实战的暂停、结束、跳过与分组评价通过全链路验收。陪练重答循环和专家能力各自验收、独立开放 |

对应[产品设计](../modules/interview-experience.md)、[已实现架构](./interview-agent.md)和[模块边界决策](../decisions/ADR-003-product-module-boundaries.md)。先交付文字实战。个人库、双视图、场次和报告归模拟面试；此处的 Chat 指通用工作台。全局视觉升级、实时语音和数字人不在本轮。

## 1. 可直接复用的部分

| 代码事实 | 对设计的影响 |
| --- | --- |
| [开场服务](../../backend/src/services/interview.service.ts) 按 Rubric 分配大纲名额，冻结简历与岗位。practiceTopic 只插入主题 | 扩展已有规划器。陪练需要独立模式、反馈和重答状态，不能根据是否传主题推断 |
| [会话仓库](../../backend/src/repositories/interview-session.repository.ts) 从 interview 类型的 ChatSession.summary 读 JSON，按原始字符串条件更新 | 保留现有并发保护。兼容补值后仍用读取前的原文作条件，冲突时重读 |
| [流程图](../../backend/src/ai/graphs/interview.graph.ts) 分开保存回答、生成问题和批量评价。[决策器](../../backend/src/ai/agents/interview/decision.agent.ts) 能返回 followup，但维度取自下一计划项 | 追问需绑定原题、继承维度。仅新增一个角色提示词无法解决错占大纲的问题 |
| [结束判断](../../backend/src/ai/agents/interview/completion-policy.ts) 按回答数判断，自适应在第 8 次回答已有兜底结束条件 | 现有配置上限 10 不代表一定能到第 10 题。旧场保持原策略，新场另行版本化 |
| [报告聚合](../../backend/src/ai/agents/interview/report-builder.ts) 按题聚合维度证据；发布成功清空 summary。报告中的简历摘要仅有标题和时间 | 发布前保存可回看的问答、引用及必要片段。增加追问不能无意提高某个主问题的权重 |
| [前端会话](../../frontend/src/hooks/useInterviewSession.ts) 用本地场次 ID 恢复，区分回答失败和下一题失败。[工作台](../../backend/src/services/workbench-chat.service.ts) 有独立会话类型白名单 | 两个视图共用同一会话。跨端恢复从服务端查列表，工作台只收授权后的引用 |

## 2. 双层 LangGraph 与状态所有权

父图 Session Graph 负责一场面试的生命周期。每次请求从持久状态推进到下一个可恢复边界，等待用户期间不占用进程。子图 Turn Graph 一次只处理当前回合，由父图按冻结的 mode 路由。两层分别编译，父节点通过显式输入输出调用子图，避免子图共享整个会话对象。

```mermaid
flowchart TD
  subgraph Session["父图 · Session Graph"]
    Load[开场或恢复] --> Gate[校验版本、题号与幂等键]
    Gate --> Record[保存回答和待决策检查点]
    Record --> Ack[返回回答确认]
    Ack -.下一次生成请求.-> Dispatch{冻结的模式}
    Gate -->|恢复已存候选| Commit
    Commit[校验并提交回合结果] --> Route{下一状态}
    Route --> Wait[等待用户或暂停]
    Route --> Finish[批量评价或训练总结]
    Finish --> Publish[发布并清理活动状态]
  end
  Dispatch --> Real["实战 Turn Graph · 证据判断 → 追问或转题 → 候选问题"]
  Dispatch --> Coach["陪练 Turn Graph · 反馈 → 提示或重答 → 训练建议"]
  Real --> Commit
  Coach --> Commit
  Wait -.下一次请求.-> Load
```

| 唯一写入者 | 拥有的状态 | 允许跨边界的数据 |
| --- | --- | --- |
| 父图 | 场次版本、模式、材料、角色、计划、问答、预算、进度、暂停计时、最终状态 | 给子图只读的本轮输入与合法动作集合；拒绝越权动作和过期结果 |
| 实战子图 | 本轮证据摘要、候选追问与表达方式 | 返回候选动作、题干、依据引用。父图绑定父题与维度，扣预算并分配题号 |
| 陪练子图 | 本次尝试的反馈、提示与训练建议 | 返回反馈或候选训练动作。父图记录 attemptId 和辅助程度，不写实战成绩 |
| 持久化适配器 | 条件写入、事务和冲突检测 | 仅父图请求提交。子图和专家不直接写库、不发布 SSE 终态 |

两个子图共享模型网关、材料裁剪、角色渲染、输出校验、证据引用与调用审计。各自维护节点、路由和输出类型。新增模式需注册独立图、合法动作、恢复版本及测试。未知模式拒绝执行，旧场按旧入口处理。实战不能路由到提示或重答。

### 2.1 首期持久化与恢复

锁文件为 LangGraph 0.0.21。先以业务节点边界实现持久 Checkpoint，使用现有 PostgreSQL 会话仓库的条件写，不依赖常驻进程或进程内 MemorySaver。首期不保存框架内部执行栈。未来如需在子图长任务中断点续跑，再增加按会话、图版本、回合和子图分区的运行时 saver，业务提交仍只由父图完成。

| 边界 | 原子保存 | 重启、断流或重复请求 |
| --- | --- | --- |
| A 回答确认 | summary 中的回答、submissionId、当前游标、待决策标记 | 从该回答重建只读输入，不再执行记答 |
| B 候选已生成 | 同一 summary 内的版本化 turnCheckpoint，含 mode、submissionId、候选输出 | 校验身份、版本、最近提交和候选结构，通过后直接提交，不重复调用模型 |
| C 结果已提交 | 正式题目或终态、计数、最近已提交回合标识，清除临时候选 | 返回已存结果；旧请求不能把新问题当作自己的答案目标 |
| D 评价与发布 | 沿用 evaluation_checkpoint 和输入哈希，发布事务保留报告再清空 summary | 只重试失败阶段，不从回合检查点重新开始 |

[父图](../../backend/src/ai/graphs/interview-session.graph.ts)的 submit 只写 A 并返回回执。resume 是显式推进命令，普通生成请求须带原提交 ID，仅服务端主动恢复可从当前检查点推断 ID。会话详情查询不得调用 resume。

A 至 B 之间先用 summary 原文做条件写，认领带唯一 ID 的生成租约。隔离实现暂用 120 秒，到期允许接管；接管会改变原文，旧执行者的候选无法发布。模型明确失败时按原租约释放，进程崩溃后可能再次调用模型，只保证业务结果不重复入账。B 至 C 之间失效的结果不得覆盖暂停、结束或较新版本。每次恢复先按账户及会话类型读取，校验版本，未知版本和损坏状态拒写。候选包含必要输出，不包含密钥、隐含推理或重复的简历正文。引入 InterviewRun 后与 summary 在同一事务推进，不能形成第二份可独立编辑的场次状态。

### 2.2 专家接入门槛

1. 基线只用规则和单一候选生成器。先验证模式隔离、预算、回放、故障注入和旧场兼容，离线样例不调用真实模型。
2. 首个专家只读同一份裁剪输入，先旁路比较专业判断与基线，不改变对用户的输出。记录证据有效率、重复追问、延迟及调用成本。
3. 有评测证据后按考察点选择单专家，再评估并行协作。限制调用次数与时限，超时、矛盾或无证据时回退基础流程。专家只提供建议，子图归并，父图保留最终约束。通过开关可独立停用。真实模型接入遵守评测授权。

## 3. 用户从点击开始到拿到报告

1. 首页原地展开配置。准备阶段只维护草稿，切换模式不创建场次。开始时生成一次 startKey，普通请求、流式请求和重试共用。服务端检查账户、材料、角色修订、模型配置与题数后，在同一事务写入会话、初始状态和索引。
2. 服务端返回第一题与冻结材料摘要。前端以 sessionId 和 questionId 绑定输入框。提交同时携带 submissionId，先确认回答落库，再请求下一步。请求超时先查状态，已保存则只补下一步。
3. 决策器在剩余预算中选择追问、下一主问题或收尾。先验证决策再保存题目。只有已保存的问题可以进入可提交状态，流式预览不能用于提交。
4. 结束时锁定本场输入。复用批量评价、检查点和报告发布事务，写入报告、终态和结果引用后才清空 summary。报告失败从原检查点恢复，保留回答。提前结束时无有效回答只标记结束，不产生零分画像。
5. 报告点击单题讨论或重新作答，进入通用 Chat。点击专项训练，回到模拟面试的陪练配置，预填目标，用户确认后才新开场次。

### 场次状态

| 状态 | 可执行动作 | 刷新或重试 |
| --- | --- | --- |
| awaiting_answer | 回答、跳过、暂停、提前结束 | 返回当前题与进度 |
| awaiting_next | 仅生成下一步或提前结束 | 重放已提交结果，禁止重复记答 |
| paused | 恢复、结束 | 恢复原题和累计有效时间 |
| ready_to_finish | 调用 finish | 不再出题 |
| generating / failed | 查看进度或重试报告 | 关联已有结果，避免新建报告 |
| completed / closed | 查看结果或结束说明 | 不再接受作答 |

暂停首版只在等待回答时开放。生成时可以离开页面，恢复时以服务端状态为准。陪练另有 awaiting_feedback 和 reviewing，反馈失败重试同一次作答，reviewing 可选择重答或下一题。

## 4. 主问题与追问如何计算

**建议口径，需在开发前确认。** 无策略版本的旧场保持原有计数。新实战采用 main-v2，自我介绍占第一个主问题，固定 3–10 题或自适应 5–10 题。首版每题最多追问 1 次，全场最多 2 次，最后一题回答后直接收尾。固定 3 题最多需要 5 次提交。开场展示两种上限。预算由服务端冻结，模型不能调整。

| 事件 | 主问题进度 | 证据与大纲 |
| --- | --- | --- |
| 发出主问题 | 显示主序号，尚未完成 | 占用对应计划项一次，含开场 |
| 回答后生成追问 | 主序号不变，标出追问 | 写入 followUpFrom，引用原主问题 ID，继承维度，单独扣追问预算 |
| 切换到下一主问题 | 上一组完成 | 只对实际作答计算有效覆盖，题目已问与能力已验证分开 |
| 跳过 | 关闭当前组，不再追问 | 标记 skipped，保留已答部分。缺失证据不当作内容送评 |

固定题数达到上限立即结束。自适应达到最低主问题数后，先检查有效维度覆盖、高优先级计划完成度和有效回答比例，满足则收尾，否则继续至主问题上限。首版沿用旧策略的 40 字、60% 条件作为对照实验，每组最多贡献一次，跳过不贡献；需用短而准确的回答验证偏差。新策略不沿用第 8 次强制结束。决策器进度、UI、恢复和结束判断都读同一份服务端 progress。

示例：固定三题，提交“自我介绍 → 项目选型 → 选型追问”后，已有三条回答，下一题仍然是第 3 题。刷新、重试和切换视图均不得提前出报告。

新场的 progress 至少包含 mainIndex、mainLimit、completedGroups、followUpsUsed、followUpLimit。自适应另返 mainMin。currentQuestionIndex 继续作为问答数组游标，不用于显示主序号。开场提示改为点击“跳过”，避免把用户输入的普通文本当成控制命令。无简历陪练从训练目标直接出题，不套用实战自我介绍。

### 角色与动态行为

服务端先按模式、预算、缺失证据和重复主题过滤候选动作。角色只调节语气与候选偏好。实战不提供答案，陪练可分步提示。复用一次出题调用，同时返回动作、题干、目标考点及可观察证据 ID。追问父题、维度、计数由服务端写入。无效输出回退到下一合法计划项，记录回退类型。随机选择一旦提交即固定，重试读取同一决定。

冻结角色名称、性格文本、来源修订、角色模板版本和策略版本。自定义文本按不可信输入处理，限制长度，禁止覆盖系统规则。不把角色文本注入评分提示词。记录动作类型与来源题号，不保存模型隐含推理。实战印象由已完成评价中的证据生成，不再影响分数。

## 5. 数据与迁移

沿用 [Prisma 模型](../../backend/prisma/schema.prisma)。用一个窄表解决开场去重、进行中列表和跨端恢复，避免列表逐条解析含简历正文的 summary。

| 阶段 | 增量 | 约束 |
| --- | --- | --- |
| 文字实战 | InterviewRun，session_id 主键、user_id、start_key、request_hash、mode、phase、revision、result_id、updated_at | 唯一 (user_id,start_key)，索引 (user_id,phase,updated_at)，result_id 可空且唯一。题目和回答仍只写 summary |
| 角色库 | InterviewPersona，id、user_id、name、traits、style、prompt、revision、deleted_at、时间戳 | 预设由版本化配置提供。个人角色按用户和修订条件更新，删除只影响以后选择 |
| 报告 | InterviewResult.report 增加 schemaVersion、turnGroups、角色摘要、证据片段与版本清单 | 保持原字段和旧链接。仅保存必要简历引文，不复制完整简历。敏感提示词不进入列表和 Chat |
| Chat 复盘 | InterviewReviewLink，result_id 唯一、chat_session_id、user_id | 指向 workbench_general，不能复用原 interview 会话。来源问题 ID 随引用保存 |
| 陪练 | 独立 PracticeSummary，session_id 唯一、user_id、goal、attempts、summary、completed_at | 同一问题有多次 attemptId，区分提示、重答和独立完成。避免写入要求整数分数的 InterviewResult |
| 画像 | 先扩展[已有画像查询](../../backend/src/services/profile.service.ts)，按需聚合 | 同岗位、同评分口径、已完成且未删除的实战才参与对比。训练证据单列，先不新增永久画像副本 |

**事务边界。** InterviewRun 是状态索引，summary 是活动场次内容。更新时在同一事务检查 run.revision、phase 和 summary 原文，任一不匹配整笔回滚。模型调用放在事务外。先用条件更新取得报告任务所有权，再发起评价；超时任务重领时增加执行代次，迟到结果不能发布。完成状态以结果关联为准，旧场缺索引时走旧路径。

报告阶段冻结 ready_to_finish 内容，InterviewRun 单独推进 generating、failed 和 completed。当前用 revision 标识执行代次，updated_at 加 180 秒确定报告任务可接管时间，保存评价时刷新。发布成功在同一事务清空 summary 并更新结果。历史列表后续合并已完成实战、陪练总结和进行中索引，以 sessionId 去重。旧场尚无索引时仍支持原链接与本机恢复，不承诺跨设备列出全部旧活动场次。

**上线与回退。** 先增表、部署能识别两代状态的读写端，再按开关开放新建场次。旧场不猜测追问归属，不批量改写 summary，原有 ID 仍可恢复。旧记录缺证据时隐藏相关操作。回退关闭新建入口，保留新版读写服务直到活动场次结束，不能让旧进程接管新版场次。删除账户按归属清理新增数据，删除报告撤销来源引用并排除画像。

## 6. 接口约定

### 6.1 当前文字实战接口

[新版路由](../../backend/src/routes/interview.routes.ts)以 `/api/interview/v2` 为前缀，沿用登录身份和面试限流。部署须先应用[场次迁移](../../backend/prisma/migrations/20261216000000_add_interview_runs/migration.sql)与[角色迁移](../../backend/prisma/migrations/20261216010000_add_interview_personas/migration.sql)，新开场次须显式设置 `INTERVIEW_MAIN_V2_ENABLED=true`。关闭后保留已有场次的读取、作答、恢复与报告发布。

登录用户从[模拟面试首页](../../frontend/src/components/interview/SimulationWorkspace.tsx)原地展开设置，开始后通过[文字实战客户端](../../frontend/src/api/interview-run.api.ts)分步提交和出题。未提交的文字仅保存在当前页面内，暂停和切换视图时保留，刷新会丢失。已确认回答可跨设备恢复。游客、嵌入入口与旧场次继续沿用原流程。报告详情与历史记录按关联的 run 路由重试。当前提供专注答题和对话式两种文字视图，语音沉浸尚未开放。

| 入口 | 已实现契约 |
| --- | --- |
| GET /capabilities | enabled 控制新版开场，detailed 标明是否使用详细出题 |
| GET /personas、POST /personas、PATCH 或 DELETE /personas/:id | 列表合并五个预设和个人角色。创建时传 name、traits、style、prompt。修改、删除要求 revision。预设只能复制 |
| POST /start | startKey、resumeId 必填，可传 simulation 模式、jobProfileId、targetPosition、整数 questionCount、personaRef（id 和 revision）、仅本场的提示词 override 与 practiceTopic。相同账户与开场键重放返回当前场次，参数变化报冲突 |
| GET /sessions 和 GET /sessions/:id | 列表为最近 50 场未完成实战；详情从快照读取 currentQuestion、progress、revision 和待推进的 pendingSubmissionId。不会触发生成 |
| POST /answer | sessionId、questionId、submissionId、revision、action。answer 动作带 answer 文本，skip 动作不传正文。此请求只确认回答 |
| POST /next-question | sessionId 和原 submissionId。以提交 ID 绑定待决策回合，服务端校验当前修订与租约。无需猜测内部检查点推进后的修订号 |
| POST /sessions/:id/pause 或 /resume | 传 revision。只在待答阶段暂停，暂停期间不累计有效用时 |
| POST /finish | sessionId、revision。有效回答进入评价，失败可重试；空场或全跳过进入 closed。完成后用 resultId 读取原有 /api/interview/results/:id |
| POST /streams | operation 取 start、next_question 或 finish，复用[同一控制器](../../backend/src/controllers/interview-run.controllers.ts)的请求校验和服务。result.committed 携带 session。断流先查详情，避免用新键重复提交 |

快速出题按角色风格和回答情况选择规则变体。完整提示词仅在 `INTERVIEW_DETAILED_NEXT_QUESTION=true` 的详细出题中生效，按不可信文本处理，不进入评分和报告。报告沿用用户模型配置。集成测试替换评分调用，不能作为真实模型质量验收。分组评分版本为 `interview-report-v4-main-group`，同一维度先按主问题组平均，再按组平均，跳过与未答均不送评。旧报告保持原口径。

### 6.2 目标式文字陪练

[AI 陪练](../../frontend/src/components/interview/PracticeRoom.tsx)在模拟面试首页独立展开，用户可直接填写目标或从新版实战报告点击「专项训练」预填目标，确认后才创建场次。反馈页按尝试顺序对照同一道题的多次回答，首页分别列出进行中的练习与已完成的训练小结。离开后可以继续获取同次反馈，未提交草稿仅在当前页面保留。

部署先应用[训练小结迁移](../../backend/prisma/migrations/20261216020000_add_practice_summaries/migration.sql)。独立开关 `INTERVIEW_COACHING_ENABLED=true` 控制新开场，默认关闭，关闭后仍可继续已有练习和查阅小结。GET /capabilities 返回 coaching。以下接口沿用 6.1 的前缀和认证。

| 操作 | 契约 |
| --- | --- |
| POST /start 或 /streams 的 start | mode 为 coaching，传 startKey 和 1–200 字的 goal，检查默认聊天模型。首版不读取简历、岗位、角色或历史画像，固定三题，从训练目标直接开始 |
| POST /answer、POST /next-question | 只接受 answer。submissionId 同时标识 attemptId。确认后进入 awaiting_feedback，带原提交 ID 继续或重试，反馈提交后进入 reviewing |
| POST /sessions/:id/practice-actions | actionId、revision、questionId 和 action。待答可 hint 或 replace，一场最多换三次。反馈后可 retry 同题或 advance 至下一题。重答保留已看提示，不能替换已答题。一场最多提交 30 次 |
| POST /finish | 待答、暂停或反馈已完成时可结束。空场关闭。其余场次事务内写入 PracticeSummary、更新场次并清除运行快照，返回 summaryId，等于 sessionId。不创建 InterviewResult |
| GET /practice-summaries、GET /practice-summaries/:id | 最近 50 场小结及单场详情。每次作答保留原文、提示、重答标记、反馈、模型与提示词版本 |

[陪练子图](../../backend/src/ai/graphs/interview-turn.graph.ts)调用[反馈生成器](../../backend/src/ai/agents/interview/coaching-turn.ts)，版本 `interview-coaching-v1`。题干和提示来自分步练习模板。模型只接收训练目标、当前题目、本次回答、同题上一次回答及使用的提示。反馈失败保留已确认回答，复用父图的租约与检查点恢复。集成测试替换模型调用。

### 6.3 后续扩展目标

下表包含未开放的分页和复盘能力。已交付接口以 6.1 和 6.2 为准。

| 接口 | 输入与返回 |
| --- | --- |
| POST /start，POST /streams 的 start | 原字段加 startKey、mode、interviewType、difficulty、personaRef、可选本场 override、useHistory。陪练另需 goal，可无 resumeId。返回 sessionId、question、context、progress 和 revision，保留 firstQuestion |
| GET /sessions，GET /sessions/:id | 列表按当前账户分页，返回模式、标题、状态、更新时间。详情增加 phase、revision、currentQuestion、progress、allowedActions，隐藏实战大纲 |
| POST /answer | 新场必传 questionId、submissionId、revision、action。answer 需非空，skip 无正文。返回已确认题号、phase、revision、duplicate |
| POST /next-question 及流式 next_question | 新场传上一提交 ID 和 revision。已处理则返回已保存题或收尾状态，不重复扣预算 |
| POST /sessions/:id/pause 和 /resume | 传 revision，返回当前状态和有效时长；重复相同操作返回当前状态 |
| POST /finish、GET /results/:id、现有重试接口 | 按模式分派完成逻辑。实战沿用 resultId，陪练返回 summaryId 并用独立读取接口 GET /practice-summaries/:id |
| POST /results/:id/review-chat | questionId、intent 为 discuss 或 retry。返回工作台会话和来源引用，返回报告时定位原题 |

同键相同载荷先返回原结果，再检查新写入的修订。键相同但内容、题号或动作不同返回冲突。过期操作冲突后重新拉取详情，不自动把旧答案发给新题。所有引用按登录账户、会话类型、删除状态和资源关系校验，越权与不存在对外一致。流式断开不等同取消，降级请求复用原键。

## 7. 前端与评分边界

- [InterviewPage](../../frontend/src/pages/InterviewPage.tsx) 管理首页与准备态，同页展开。把正式场次状态放在 useInterviewSession，视图和工具面板放在 useInterviewWorkspace。沉浸与对话是同一场次的两种呈现。首期文字始终可用，实时语音接入后沉浸式优先语音，键盘按需展开。
- 草稿按账户、场次和题目隔离，视图切换和同页暂停保留；提交确认后清理。首版不承诺跨设备同步未提交文字。刷新先恢复已确认进度，不因 URL 带入不同材料而覆盖旧场。
- 评价保留逐题证据，建议每个主问题组在同一维度内先聚合为一个分值，再按现有 Rubric 权重汇总。跳过无证据的维度标记缺失。新聚合策略单独版本化，未经校准不与历史成绩计算涨跌。
- 评价输入哈希包含有序问答与分组、跳过标记、评分策略、Rubric、评价 Prompt、模型和材料版本。出题 Prompt、角色、模型及 JobProfile 版本另记审计。原报告只读，Chat 重答不回写成绩。

## 8. 建议实施顺序与验收

| 顺序 | 最小可交付范围 | 必须通过的检查 |
| --- | --- | --- |
| 1 | 独立验证双层图、两个模式的基础动作、主问题计数和持久检查点，暂不切换线上流量 | 三题含追问、跳过、末题、预算用尽、自适应边界、旧场恢复、未知版本拒写、A/B/C 故障与并发重放 |
| 2 | 开场事务、角色库、双通道和恢复协议 | 开场双击、流式降级、双标签迟到提交、删除角色后恢复、跨账户访问、迁移与回退演练 |
| 3 | 首页原地配置、文字双视图、暂停与报告 | 切视图不丢稿，下一题失败不重答，报告重试不重复发布，旧报告仍可打开 |
| 4 | 证据复盘与 Chat 引用 | 选择追问后返回同题，切题引用正确，来源删除后不能再次读取，原始成绩不变 |
| 5 | 目标式陪练与画像 | 无简历可训练，提示重答单列，重复请求不重复统计，关闭个性化后大纲不读取历史 |

执行时优先扩展[并发测试](../../backend/src/services/interview-concurrency.test.ts)、[决策测试](../../backend/src/ai/agents/interview/decision.agent.test.ts)和[报告测试](../../backend/src/ai/agents/interview/report-builder.test.ts)。使用 pnpm 10.33.2，后端执行 `pnpm test:interview-evaluation`、`pnpm test:interview-report`，根目录执行 `pnpm check` 和 `pnpm test:e2e`。游客浏览器检查不能代替登录态隔离与恢复测试。真实模型校准另按[评测指南](../evals/README.md)确认数据去向和授权。
