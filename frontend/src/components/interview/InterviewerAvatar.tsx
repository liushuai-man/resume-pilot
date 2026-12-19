import chen from '@/assets/interview/chen.svg';
import lin from '@/assets/interview/lin.svg';
import zhou from '@/assets/interview/zhou.svg';
import shen from '@/assets/interview/shen.svg';
import gu from '@/assets/interview/gu.svg';
import coach from '@/assets/interview/coach.svg';
import curly from '@/assets/interview/curly.svg';
import senior from '@/assets/interview/senior.svg';

// DiceBear Open Peeps by Pablo Stanley (CC0). https://www.dicebear.com/styles/open-peeps/
const presets = new Map([
  ['陈序', chen], ['林知夏', lin], ['周锐', zhou], ['沈言', shen], ['顾亦辰', gu],
  ['默认教练', coach], ['面试官', coach],
]);
const portraits = [curly, senior, coach, chen, lin, zhou, shen, gu];

function portrait(name: string) {
  const preset = presets.get(name);
  if (preset) return preset;
  // Session snapshots keep the name but may lack a persona ID.
  let hash = 0;
  for (const char of name) hash = (Math.imul(hash, 31) + char.codePointAt(0)!) >>> 0;
  return portraits[hash % portraits.length];
}

export default function InterviewerAvatar({ name, compact = false }: { name: string; compact?: boolean }) {
  return <img src={portrait(name)} alt="" className={`shrink-0 rounded-full border border-border ${compact ? 'mr-2 inline-block h-8 w-8 align-middle' : 'mx-auto h-14 w-14'}`}/>;
}
