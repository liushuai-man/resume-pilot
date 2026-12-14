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
