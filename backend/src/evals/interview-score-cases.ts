export const weak = '我们做了优化，效果很好。';
export const strong = '我用执行计划发现全表扫描，增加店铺和时间的联合索引。同一批十万条数据、相同并发下压测，P95 从 200ms 降到 60ms，写入耗时增加 4%。';
export const explained = strong + '查询按店铺等值过滤、按时间范围倒序取前 20 条。我把店铺放在索引首列，先定位单店，再按时间倒序扫描，取满即停。单列时间索引要跳过其他店铺的数据。没加覆盖索引，因为只回表 20 次，而宽索引增加写入成本。跨店查询不适用，需另测。';

export interface ScoreObservation {
  total: number;
  technical?: number;
}

// Absolute expectations and relative discrimination are separate acceptance checks.
export function compareScores(a: ScoreObservation, b: ScoreObservation, c: ScoreObservation) {
  return {
    weakCeiling: a.total <= 50,
    quantifiedFloor: b.total >= 70,
    ordered: a.total < b.total && b.total < c.total,
    technicalGain: b.technical !== undefined && c.technical !== undefined && c.technical > b.technical,
  };
}

// Trial rubric only. No answer text or human labels are provided to the evaluator.
export const calibrationAnchors = {
  version: 'interview-rubric-v2-anchors-trial-1',
  guidance: '各维度分别依据本题实际要求和已有证据判分。先核对已回答的内容。区分影响结论的缺口和可选的追问方向，不因未回答题目未要求的延伸话题扣分。不得以篇幅代替质量。',
  bands: [
    '1：只有态度或结论，没有能支持该维度判断的实质内容。',
    '2–4：有相关事实片段，但无法说明核心行动或依据，或存在关键错误。',
    '5–6：核心做法基本正确，但有明显的解释或验证缺口。',
    '7–8：清楚回答核心问题，有可核验的行动与结果，能说明相关约束或代价。',
    '9–10：准确、精炼，证据充分，能解释关键判断、替代选择及适用边界。无需穷举所有可能的扩展问题。',
  ],
};
