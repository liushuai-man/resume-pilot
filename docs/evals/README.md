# 评测与校准

当前可执行评测位于 `backend/src/evals/`，包括内容质量、岗位匹配和局部优化固定样本。

评测文档记录：样本目的、期望范围、模型与 Prompt 版本、耗时、失败原因及调整决定。真实模型调用必须明确数据发送目标并获得授权；未实际执行的样本不得标记为通过。

## 2026-12-14 结构化输出复测

经授权，仅向 DeepSeek 官方 API 发送项目合成样本和提示词。使用内存中的模型配置和真实 `deepseek-flash`、`deepseek-chat`，未发送用户简历。重新生成最多一次，评分区间和维度权重不变。

`deepseek-flash` 的内容质量评价器 `1.1.0` 在 `content-quality-v1` 下，空泛自评得 46 分，超出上限 45 分。更新为 `content-quality-v2`，明确证据字段的类型和空泛描述的评价标准。五个样本均未重试，均满足预期维度及实体中立性检查。

| 样本 | 预期分数 | 实际分数 | 耗时（秒） |
| --- | --- | --- | --- |
| strong-complete | 75–100 | 88 | 9.84 |
| semantic-filler | 0–45 | 40 | 17.02 |
| garbled-repeated | 0–25 | 13 | 13.44 |
| fictional-entity-neutrality | 55–100 | 75 | 9.00 |
| cross-field-contradiction | 20–70 | 43 | 20.75 |

`deepseek-chat` 用同一版 v2 提示词复测，上表顺序对应 94、38、13、81、50 分，分别耗时 4.93、3.08、3.24、3.12、3.06 秒。五个样本均通过，未重试。

`deepseek-flash` 面试使用 `interview-batch-evaluation-v1`、`interview-rubric-v2-calibration` 和 `interview-report-v3-four-dimensions-evidence`，无岗位画像。3 题均有对应评价，报告 40 分，耗时 15.96 秒。单次结果仅验证本轮输出，截断重试另用模拟模型验证。

## 2026-12-17 文字实战和陪练验收

[合成样例](../../backend/src/evals/interview-text.calibration.ts)仅在明确授权后向 DeepSeek 官方 API（api.deepseek.com）发送虚构商城项目、问答和项目提示词。使用 deepseek-chat，不查询账号模型配置，不发送真实用户资料。授权上限 12 次，本轮 1 次调试请求因占位凭据返回 401，11 次有效请求。授权已用完。

出题使用 interview-simulation-turn-v3-evidence-v1，陪练使用 interview-coaching-v2-persona。评价使用 interview-batch-evaluation-v1、interview-rubric-v2-four-dimensions、main-group-v1 和 interview-report-v4-main-group，无岗位画像。以下分数门槛仅为这组校准样例的预设检查，未作为产品评分规则。

| 场景 | 验收条件 | 结果 | 耗时（秒） |
| --- | --- | --- | --- |
| 回答笼统 | 追问可核验的证据 | 通过，要求对比耗时与测量条件 | 0.83 |
| 数值矛盾 | 澄清变化方向 | 通过，指出 20ms 到 50ms 反而变慢 | 0.75 |
| 已充分解释 | 转向团队沟通 | 通过，询问如何向写入链路同事说明代价 | 0.73 |
| 追问预算用尽 | 即使回答笼统也转题 | 通过，转向沟通分歧 | 0.76 |
| 陪练重答 | 指出原答与新答的变化，引用证据并给建议，不打分 | 通过，引用 P95 与写入代价，建议补充索引顺序与压测条件 | 1.62 |
| 笼统回答评分 | 不高于 50 | 22、22、22，通过 | 3.63、3.56、1.85 |
| 有量化证据的回答评分 | 高于笼统回答且至少 70 | 67、67、67，未达标 | 4.70、4.21、4.86 |

复测的技术深度、项目阐述、表达沟通、问题解决分别为 60、70、70、70。样例包含执行计划、索引、相同条件压测和写入成本，仍缺少索引列序与查询条件的匹配理由。当前仅验证一对单题样例，不能据此判断整体评分偏低。保留原门槛、评分提示词和权重。下一轮应保留此样例，补一个解释列序、备选方案及边界的对照样例，并让人工独立标注分档。

复跑前重新确认模型、数据范围和预算。在 backend 目录配置 DEEPSEEK_API_KEY 后，使用 pnpm exec tsx src/evals/interview-text.calibration.ts --send-synthetic-to-deepseek。默认最多 10 次请求，追加 --repeat-scores 仅复测两轮评分，最多 4 次。两个进程的额度独立，须合计控制。脚本依赖当前锁定的 LangChain SDK 客户端构造接口，升级依赖后需先离线验证请求拦截。
