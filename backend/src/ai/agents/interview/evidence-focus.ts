import type { TurnInput } from '../../graphs/interview-turn.graph';

export const strategyVersion = 'evidence-v1';

export function evidenceFocus(input: Readonly<TurnInput>) {
  if (!input.canFollowUp || input.shouldFinish) return 'next';
  const text = input.answer.trim();
  const role = /(?:我|本人)(?:是|曾|独立|主要)?(?:主导|负责|牵头)/;
  const observer = /(?:我|本人)(?:其实|当时)?(?:没有参与|未参与|没参与|只是旁听|只负责记录)/;
  const combined = [input.previousTopicAnswer, text].filter(Boolean).join('\n');
  if ((role.test(text) || observer.test(text)) && role.test(combined) && observer.test(combined)) {
    return 'role';
  }
  const change = text.match(/从\s*(\d+(?:\.\d+)?)\s*(ms|秒|%|毫秒)?\s*(下降|降低|减少|缩短|提升|提高|增加|增长|降|升)(?:了)?[至到]\s*(\d+(?:\.\d+)?)\s*(ms|秒|%|毫秒)?/);
  if (change && change[2] === change[5]) {
    const delta = Number(change[4]) - Number(change[1]);
    if (/下降|降低|减少|缩短|降/.test(change[3]) ? delta >= 0 : delta <= 0) return 'metric';
  }
  const measured = /\d+(?:\.\d+)?\s*(?:%|倍|秒|毫秒|ms|分钟|小时|次|天|元|人|条)|从\d+到\d+/.test(text);
  const method = /通过|采用|改用|拆分|引入|定位|排查|增加|使用|改为|缓存|索引|对照|压测/.test(text);
  const verified = measured || /复测通过|验收通过|不再复现|日志确认|回归通过/.test(text);
  if (verified && method) return 'next';
  if (verified) return 'method';
  if (text.length < 40 || (!method && /提升|降低|显著|优化|很好|不错|成功|改善|顺利|高效|努力|效果|成果|积极|配合|完成任务/.test(text))
    || (input.style === 'direct' && /提升|降低|显著|优化/.test(text))) return 'evidence';
  return 'open';
}
