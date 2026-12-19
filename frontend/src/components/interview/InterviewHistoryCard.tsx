import CrudButton from '@/components/common/CrudButton';
import { Badge, Button, Card, Group, RingProgress, Text } from '@mantine/core';
import { Calendar, ChevronRight, CircleAlert, Clock3, FileText, RefreshCw, Trash2 } from 'lucide-react';
import type { InterviewResult } from '@/api/interview.api';
import { formatDateTime } from '@/utils/format';
import { interviewNodeLabel } from './InterviewPipelineStatus';

const scoreColor = (score: number) => score >= 80 ? 'green' : score >= 60 ? 'yellow' : 'red';
const scoreLabel = (score: number) => score >= 90 ? '优秀' : score >= 70 ? '良好' : score >= 60 ? '及格' : '需改进';

interface Props { result: InterviewResult; retrying: boolean; onOpen: () => void; onRetry: () => void; onDelete?: () => void; }

export default function InterviewHistoryCard({ result, retrying, onOpen, onRetry, onDelete }: Props) {
  const completed = result.status === 'completed';
  const materials = result.report?.interviewContext;
  const answered = result.report?.questionEvaluations?.length;
  return <Card shadow="sm" padding="lg" radius="md" withBorder className="cursor-pointer transition-shadow hover:shadow-md" onClick={onOpen}>
    <div className="flex flex-wrap items-center justify-between gap-4"><div className="flex min-w-0 items-center gap-4">
      {completed ? <RingProgress size={64} thickness={6} sections={[{ value: result.score, color: scoreColor(result.score) }]} label={<Text ta="center" fw={700} size="sm">{result.score}</Text>}/>
        : <div className={`flex h-16 w-16 shrink-0 items-center justify-center rounded-full ${result.status === 'failed' ? 'bg-red-50 text-red-600' : 'bg-amber-50 text-amber-600'}`}>{result.status === 'failed' ? <CircleAlert size={24}/> : <Clock3 size={24}/>}</div>}
      <div className="min-w-0"><Group gap="sm" mb={4}><Text fw={600} truncate>{result.position || '面试评估'}</Text><Badge color={result.status === 'generating' ? 'yellow' : result.status === 'failed' ? 'red' : scoreColor(result.score)} variant="light" size="sm">{result.status === 'failed' ? '生成失败' : result.status === 'generating' ? '生成中' : scoreLabel(result.score)}</Badge></Group>
        <div className="flex flex-wrap gap-x-4 gap-y-1">{!completed && <Text size="xs" c={result.status === 'failed' ? 'red' : 'dimmed'}>{result.status === 'failed' ? '失败步骤' : '当前步骤'}：{interviewNodeLabel(result.failed_node || result.current_node)}</Text>}<span className="flex items-center gap-1"><FileText size={12} className="text-gray-400"/><Text size="xs" c="dimmed">{materials?.resume?.title || '未记录当时的简历'}</Text></span>{materials?.jobProfile && <Text size="xs" c="dimmed">{materials.jobProfile.jobTitle} · 画像 V{materials.jobProfile.version}</Text>}{!completed && result.report?.answeredCount != null && <Text size="xs" c="dimmed">答题结束 · 已答 {result.report.answeredCount} 题</Text>}{answered != null && <Text size="xs" c="dimmed">已评估 {answered} 题</Text>}<span className="flex items-center gap-1"><Calendar size={12} className="text-gray-400"/><Text size="xs" c="dimmed">{formatDateTime(result.created_at)}</Text></span></div>
      </div></div>
      <div className="flex shrink-0 items-center gap-2">{(result.status === 'failed' || (result.status === 'generating' && result.run && Date.now() - Date.parse(result.updated_at) >= 180_000)) && <Button size="xs" variant="light" leftSection={<RefreshCw size={14}/>} loading={retrying} onClick={(event) => { event.stopPropagation(); onRetry(); }}>重新执行：{interviewNodeLabel(result.failed_node || result.current_node)}</Button>}{onDelete && <CrudButton iconOnly type="button" disabled={result.status === 'generating' || retrying} title={result.status === 'generating' ? '生成期间无法删除' : '删除面试记录'} onClick={(event) => { event.stopPropagation(); onDelete(); }} aria-label="删除面试记录"><Trash2 size={16}/></CrudButton>}<CrudButton iconOnly type="button" aria-label="查看面试记录" onClick={(event) => { event.stopPropagation(); onOpen(); }}><ChevronRight size={20}/></CrudButton></div>
    </div>
  </Card>;
}
