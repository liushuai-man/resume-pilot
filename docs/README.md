# ResumePilot 文档中心

本目录按文档职责组织。开发前先从本索引进入，不把历史归档或方案草稿当作当前事实来源。

## 权威范围

| 目录 | 职责 | 当前入口 |
| --- | --- | --- |
| `product/` | 产品定位、版本范围与验收基线 | [3.0 产品设计与范围基线](./product/v3-product-spec.md) · [V2.0 产品基线](./product/product-baseline.md) |
| `modules/` | 单个业务模块的行为、边界与实现方案 | [模块索引](./modules/README.md) |
| `architecture/` | 跨模块技术架构、Agent 和数据流 | [架构索引](./architecture/README.md) |
| `design/` | 信息架构、导航、页面和交互规范 | [信息架构](./design/information-architecture.md) · [游客体验与权限边界](./design/guest-experience.md) · [UI 设计系统（待审核）](./design/ui-design-system.md) · [主题颜色系统](./theme-system.md) |
| `roadmap/` | 阶段顺序、当前状态、实施记录和候选池 | [3.0 实施路线图](./roadmap/v3-roadmap.md) · [V2.0 路线图](./roadmap/v2-roadmap.md) |
| `evals/` | 固定样本、指标、校准和验收记录 | [评测索引](./evals/README.md) |
| `decisions/` | 已确认的重要产品或技术取舍（ADR） | [决策索引](./decisions/README.md) |
| `operations/` | 部署、CI/CD 和运行维护 | [运维索引](./operations/README.md) |
| `archive/` | 历史会话与失效文档，仅供追溯 | [归档索引](./archive/README.md) |

当前 3.0 集中发布门禁见 [3.0 验收清单](./testing/v3-acceptance-checklist.md)。3.0 尚未完成验收前，V2.0 文档仍是已实现行为的事实来源；3.0 文档描述目标状态和实施约束。

2026-12-10 起，本轮方向以 [3.0 产品范围](./product/v3-product-spec.md) 和 [模块边界决策](./decisions/ADR-003-product-module-boundaries.md) 为准。当前应用侧栏依次为我的简历、Chat、模拟面试、岗位信息，与早期文档顺序有差异。Chat 集成业务能力，模拟面试独立管理场次。现状与字段见 [模块核对](./testing/v3-module-alignment-review.md)。

[统一离线原型](../resume-pilot-prototype-v2-refined.html) 包含[岗位信息](../resume-pilot-prototype-v2-refined.html#/jobs)、[模拟面试](../resume-pilot-prototype-v2-refined.html#/interviews)、简历与 Chat。下载根目录 HTML 即可离线体验。识别、匹配、后台任务与登录均为模拟，不能作为真实服务验收依据。[历史评审快照](https://github.com/liushuai-man/resume-pilot/blob/a22f4e83cf927c3c6e9be0ed6552b6f5938e6259/docs/design/prototypes/resume-pilot-prototype-v2-refined.html) 保留在 Git 历史中。

## 维护规则

- 产品文档回答“做什么、为什么、如何验收”，路线图只回答“何时做、当前做到哪里”。
- 一个业务模块只有一个主要事实来源；跨模块约束写入架构或 ADR，并由模块文档链接引用。
- 评分规则、Prompt、模型、JobProfile 和 Rubric 必须保留版本号。
- 历史方案与当前实现冲突时，以产品基线、ADR、模块文档和当前路线图为准。
- 不为单个按钮、接口或数据库表单独创建文档；按可独立理解和验收的业务能力拆分。
