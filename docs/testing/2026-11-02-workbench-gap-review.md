# Agent 工作台：源码差距检查（2026-11-02）

本记录为文档与源码静态核对，不是运行验收；未执行数据库迁移、业务测试、真实模型或线上检查。历史测试结果见[开发审计](./2026-11-02-development-audit.md)，不能自动继承为当前通过。后续执行状态维护在[路线](../roadmap/v3-roadmap.md)和验收证据中，不把本记录扩展成第二套路线。

## 检查后实施进展

以下表格保留实施前静态观察。后续 W2-A 已接入服务端会话、范围化记忆和前端历史恢复，当前契约见 [模块文档](../modules/agent-workbench.md)。两端 lint/typecheck/build、57 项后端与 15 项前端单测通过；新增超时尝试回归后，会话/记忆定向 6 项测试及后端类型检查通过。桌面/手机浏览器 18 项通过（固定响应）。专用测试库缺失且 Docker 未运行，数据库/API 集成未执行；真实模型未调用。不能将原缺口表直接作为当前未实现列表。

## 实施前已有基础与缺口

| 范围 | 核对证据（仓库路径） | 结论与归属 |
| --- | --- | --- |
| 工作台 UI | `frontend/src/pages/WorkbenchPage.tsx` | 已有工具与面试嵌入；预览读取已保存简历，审阅仍占位。W1/W2 |
| 聊天存储 | `frontend/src/components/workbench/WorkbenchChat.tsx` | 按用户/简历/对话隔离 sessionStorage 并取消前端流；尚未接服务端消息历史。W2-A |
| 会话模型 | `backend/prisma/schema.prisma`、`backend/src/services/interview.service.ts` | 已有 ChatSession/ChatMessage，面试使用 ChatSession；应评估复用，不能声称完全没有会话基础。W2-A |
| 聊天权限 | `backend/src/controllers/ai.controllers.ts` | 摘要/清除有会话归属检查，聊天/流式入口未同等校验会话和简历组合。W2-A |
| Prompt 与类型 | `backend/src/ai/agents/chat.agent.ts`、`backend/src/api/ai-chat.ts`、`backend/src/ai/types/chat.types.ts` | 固定简历助手提示词，重复请求类型，尚无修改协议。W2-A/B |
| 长期记忆 | `backend/src/ai/memory/vector-memory.ts` | 写入 resumeId，但向量和关键词查询主要按 userId；sessionId 尚未用于召回范围过滤。W2-A |
| 流终态 | `frontend/src/api/ai.api.ts` | 读到 EOF 即返回累计文本，未要求收到 completed；可能将截断回复标为完成。W2-C |
| 服务端取消 | `backend/src/controllers/ai.controllers.ts`、`backend/src/ai/agents/chat.agent.ts` | 当前链路未传入取消信号，也无持久化运行/取消协议；前端 abort 不能证明后端停止。W2-C |
| 正式保存 | `backend/src/controllers/resume.controllers.ts` 的 updateResume | 有归属和软删除检查，但更新未带客户端基础修订；Agent 新接口单独加保护仍不足。W2-B |
| 应用与恢复 | `backend/src/services/resume-version.service.ts`、`backend/src/services/optimization-action.service.ts`、简历控制器 | 有字段建议、快照、历史及撤销可复用；需要扩展改动集、事务并发保护和工作副本，不能直接视作完整协作。W2-B |
| 面试恢复 | `frontend/src/hooks/useInterviewSession.ts` | 全局单一 localStorage 键；尚无用户/简历/场次范围键。W3 |
| 面试回调 | `frontend/src/pages/InterviewPage.tsx` | 支持 embedded，但改进简历仍直接 navigate 编辑页；需工作台上下文回调与待应用修改语义。W3 |
| 工具上下文 | `frontend/src/pages/JobCenterPage.tsx` | 已有 initialResumeId 同步逻辑，应验证迟到结果、切换及过期一致性，不能简单认定完全未适配。W1/W2-C |

## 实施前缺口汇总（当前进展见上节）

1. 服务端会话生命周期、消息历史、模式权限，以及记忆所有检索路径的范围隔离。
2. 稳定字段身份、版本化修改协议、独立工作副本、改动集状态与真实审阅界面。
3. 覆盖所有正式写入口的修订/条件更新、应用幂等、依赖撤销和事务恢复。
4. 服务端运行标识、查询/恢复、取消和终态；不能仅靠浏览器 AbortController。
5. 当前资源在聊天、JD、分析、手动编辑返回和面试之间的一致性及过期提示。
6. 面试范围化恢复、待应用改动处理和保留原冻结/幂等能力的完整验证。
7. 新数据迁移、删除/保留/旧数据兼容规则及发布关闭/恢复方案。
8. 当前数据库/API、真实模型、OAuth、PDF、移动/主题/键盘及 CI 的执行证据。

## 实施前须固定的工程契约

路线已给出建议方向，以下仍需在对应切片设计中形成可测试契约，不因文档整理直接视作实现决定：

- ChatSession 复用方式与类型区分，运行/改动存储布局、查询索引及生命周期。
- 单调修订号或等价并发方案、旧数据补值，以及所有保存入口的兼容迁移顺序。
- 相依改动的部分应用/撤销语义，断线继续与显式取消的区别，恢复事件保留范围。
- 删除/软删除简历与会话时对草稿、后台运行、异步记忆和历史的处理。

这些属于下一切片的实现设计；本轮不需要预建岗位中心、行动或语音服务。
