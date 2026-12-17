import type { Answer, Evaluation, Question } from '../../types/interview.types';

function guidance(q: Question) {
  if (q.isIntroduction || q.type === 'introduction') return {
    intent: '能否把个人经历与目标岗位联系起来',
    outline: '先说目标岗位，再选一段最相关的经历，说明你的职责和能证明能力的结果。',
  };
  if (/职责|分工|负责|亲自|参与/.test(q.content)) return {
    intent: '个人贡献和团队成果的边界是否清楚',
    outline: '交代团队目标，拆开自己负责的决策、实际交付物和他人的工作，再说明如何协作。',
  };
  if (/指标|证据|验证|衡量|结果|数据|数值|标准/.test(q.content)) return {
    intent: '结论能否通过事实验证',
    outline: '说明基线、统计范围和对比结果。没有可靠数字时，补充验收记录或可复现的现象。',
  };
  if (/选择|取舍|方案|约束|优先级/.test(q.content)) return {
    intent: '能否结合约束解释决策',
    outline: '列出限制条件和两个可选方案，说明取舍依据、承担的代价和验证方式。',
  };
  if (q.followUpFrom) return {
    intent: '能否进一步解释上一题中的判断',
    outline: '先回应追问中的具体疑点，再用一个细节补充原回答，区分已确认的事实和推测。',
  };
  return q.type === 'project'
    ? { intent: '能否讲清项目中的实际贡献', outline: '简述目标与困难，重点讲你采取的行动，再用交付结果说明影响。' }
    : { intent: '能否将原理用于实际问题', outline: '先给出判断，解释依据，再用一个实际场景说明适用条件和局限。' };
}

function metrics(text: string) {
  const pattern = /(响应时间|加载时间|耗时|延迟|转化率|准确率|成功率|错误率|吞吐量|效率|成本|性能)\s*(提升|提高|增长|增加|降低|下降|减少|缩短|达到|降至|提升至)\s*了?\s*(\d+(?:\.\d+)?)\s*(个百分点|[%％]|毫秒|ms|秒|倍)/gi;
  return Array.from(text.matchAll(pattern), ([quote, name, verb, value, unit]) => ({
    quote, value: Number(value),
    key: [name, verb, unit.toLowerCase().replace('％', '%').replace('毫秒', 'ms')].join('/'),
  }));
}

// Only compare unambiguous claims. Different projects or time windows may explain a mismatch.
export function composeReview(questions: Question[], answers: Answer[], evaluations: Evaluation[], resumeText: string) {
  const resume = metrics(resumeText);
  const rows = questions.flatMap(q => {
    const answer = answers.find(a => a.questionId === q.id)?.content.trim();
    const evaluation = evaluations.find(e => e.questionId === q.id);
    if (!answer || !evaluation) return [];
    const claims = metrics(answer);
    const checks = claims.flatMap(claim => {
      const matches = resume.filter(m => m.key === claim.key);
      if (matches.length !== 1 || matches[0].value === claim.value
        || claims.filter(m => m.key === claim.key).length !== 1) return [];
      return [{ resumeQuote: matches[0].quote, answerQuote: claim.quote }];
    });
    return [{ q, answer, evaluation, checks, ...guidance(q) }];
  });
  const ranked = [...rows].sort((a, b) => a.evaluation.score - b.evaluation.score);
  const impressions = [];
  const highlight = [...ranked].reverse().find(r => r.evaluation.strengths?.[0]);
  const gap = ranked.find(r => r.evaluation.weaknesses?.[0]);
  for (const row of new Set([highlight, gap])) {
    if (!row) continue;
    const { q, answer, evaluation } = row;
    const remarks = [
      row === highlight && '我认可的地方是，' + evaluation.strengths![0],
      row === gap && '我希望你进一步说明的地方是，' + evaluation.weaknesses![0],
    ].filter(Boolean);
    impressions.push({ questionId: q.id, quote: answer.slice(0, 100), text: remarks.join(' · ') });
  }
  if (!impressions.length && ranked[0]?.evaluation.feedback) {
    const row = ranked[0];
    impressions.push({ questionId: row.q.id, quote: row.answer.slice(0, 100), text: '我对这次回答的反馈是，' + row.evaluation.feedback });
  }
  const groups = new Set<string>();
  const plan = ranked.flatMap(({ q, evaluation, outline }) => {
    const group = q.followUpFrom ?? q.id;
    const gap = evaluation.weaknesses?.[0] || evaluation.knowledgeGap?.[0];
    if (!gap || groups.has(group)) return [];
    groups.add(group);
    return [{ questionId: q.id, goal: (q.topic || q.content).slice(0, 60) + ' · ' + gap.slice(0, 120),
      exercise: '用自己的经历重答一次。' + outline }];
  }).slice(0, 3);
  return { version: 'simulation-review-v1', impressions, plan,
    items: rows.map(({ q, intent, outline, checks }) => ({ questionId: q.id, intent, outline, checks })) };
}
