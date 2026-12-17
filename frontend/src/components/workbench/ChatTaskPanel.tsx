import CrudButton from '@/components/common/CrudButton';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { aiApi, type ChatReviewDraft } from '@/api/ai.api';
import { notification } from '@/components/common/Notification';
import { jobApi } from '@/api/job.api';
import { resumeApi } from '@/api/home.api';
import JobMatchOptimizationPanel from '@/components/editor/JobMatchOptimizationPanel';
import AtsAnalysisPanel from '@/components/job-center/AtsAnalysisPanel';
import JobMatchPanel from '@/components/job-center/JobMatchPanel';
import type { AtsAnalysisResult, JobDescription, JobMatchAnalysis, JobProfile } from '@/types/job';
import type { Resume } from '@/types/resume';
import { getApiErrorMessage } from '@/utils/api-error';

export type ChatTask = 'jd' | 'ats' | 'match';

export function chatTaskFor(text: string): ChatTask | undefined {
  const command = text.trim().replace(/[。！!？?]+$/, '');
  if (['添加 JD', '添加JD', '添加岗位'].includes(command)) return 'jd';
  if (['检查简历结构', '检查 ATS', '检查ATS', '运行 ATS'].includes(command)) return 'ats';
  if (['运行岗位匹配', '查看岗位匹配', '岗位匹配', '修改简历'].includes(command)) return 'match';
}

interface Props {
  task: ChatTask;
  resume: Resume | null;
  job: JobDescription | undefined;
  profile: JobProfile | undefined;
  isLoggedIn: boolean;
  draftKey: string;
  conversationId: string;
  onJobCreated: (job: JobDescription) => void;
  onResumeChanged: (resume: Resume) => void;
  onReviewChange: (review: ChatReviewDraft | null | undefined, busy: boolean) => void;
}

export default function ChatTaskPanel({ task, resume, job, profile, isLoggedIn, draftKey, conversationId, onJobCreated, onResumeChanged, onReviewChange }: Props) {
  const [initialDraft] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(draftKey) || '{}') as { title?: string; rawText?: string }; }
    catch { return {}; }
  });
  const [title, setTitle] = useState(initialDraft.title || '');
  const [rawText, setRawText] = useState(initialDraft.rawText || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ats, setAts] = useState<AtsAnalysisResult | null>(null);
  const [match, setMatch] = useState<JobMatchAnalysis | null>(null);
  const [requirementIndex, setRequirementIndex] = useState<number | null>(null);
  const [savedReview, setSavedReview] = useState<ChatReviewDraft | null>(null);
  const [restoredText, setRestoredText] = useState<string>();
  const pendingChanged = useCallback((text: string | null, loading: boolean) => {
    if (job && match && requirementIndex !== null) {
      onReviewChange(text === null ? null : text ? {
        jobId: job.id, jobProfileId: match.jobProfileId, analysisId: match.id, requirementIndex, text,
      } : undefined, loading);
    }
  }, [job, match, requirementIndex, onReviewChange]);
  useEffect(() => {
    if (requirementIndex === null) onReviewChange(undefined, busy);
  }, [requirementIndex, busy, onReviewChange]);
  useEffect(() => () => onReviewChange(undefined, false), [onReviewChange]);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (task !== 'jd') return;
    try { sessionStorage.setItem(draftKey, JSON.stringify({ title, rawText })); }
    catch { /* Storage is optional. */ }
  }, [draftKey, rawText, task, title]);
  useEffect(() => {
    if (task !== 'match' || !isLoggedIn || conversationId === 'default') return;
    let active = true;
    void aiApi.getReviewDraft(conversationId).then((response) => {
      if (response.code !== 200) throw new Error(response.message);
      if (active) setSavedReview(response.data);
    }).catch((cause) => { if (active) setError(getApiErrorMessage(cause, '读取审阅草稿失败')); });
    return () => { active = false; };
  }, [conversationId, isLoggedIn, task]);

  const restoreReview = async () => {
    if (!savedReview || !job || !resume || busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await jobApi.getLatestMatch(job.id, resume.id);
      const latest = response.data;
      if (response.code !== 200 || latest?.id !== savedReview.analysisId || latest.stale || latest.jobProfileId !== profile?.id) {
        throw new Error('草稿对应的报告已过期。可先复制草稿，再运行新的匹配。');
      }
      setMatch(latest);
      setRestoredText(savedReview.text);
      setRequirementIndex(savedReview.requirementIndex);
    } catch (cause) { setError(getApiErrorMessage(cause, '恢复草稿失败')); }
    finally { setBusy(false); }
  };

  const discardReview = async () => {
    setBusy(true);
    setError('');
    try {
      const response = await aiApi.saveReviewDraft(conversationId, null);
      if (response.code !== 200) throw new Error(response.message);
      setSavedReview(null);
    } catch (cause) { setError(getApiErrorMessage(cause, '删除草稿失败')); }
    finally { setBusy(false); }
  };

  const heading = { jd: '添加 JD', ats: '检查简历结构', match: '岗位匹配与改动审阅' }[task];

  const run = async (event: FormEvent) => {
    event.preventDefault();
    if (!isLoggedIn || busy) return;
    setBusy(true);
    setError('');
    try {
      if (task === 'jd') {
        const response = await jobApi.create({ title: title.trim(), rawText: rawText.trim() });
        if (response.code !== 200 || !response.data) throw new Error(response.message);
        try { sessionStorage.removeItem(draftKey); } catch { /* Storage is optional. */ }
        if (mounted.current) onJobCreated(response.data);
      } else if (task === 'ats' && resume) {
        const response = await resumeApi.analyzeAts(resume.id);
        if (response.code !== 200 || !response.data) throw new Error(response.message);
        setAts(response.data);
      } else if (task === 'match' && resume && job && profile) {
        const response = await jobApi.analyzeMatch(job.id, resume.id, profile.id);
        if (response.code !== 200 || !response.data) throw new Error(response.message);
        setMatch(response.data);
        setRequirementIndex(null);
        setRestoredText(undefined);
      }
    } catch (cause) {
      setError(getApiErrorMessage(cause, '操作未完成，请重试'));
    } finally {
      setBusy(false);
    }
  };

  const ready = isLoggedIn && (task === 'jd' || Boolean(resume && (task === 'ats' || (job && profile))));
  const currentMatch = match && resume && !match.stale && Date.parse(match.resumeUpdatedAt) === Date.parse(resume.updated_at) ? match : null;
  return <section className="mx-auto mb-4 w-full max-w-2xl space-y-3 rounded-xl border border-border bg-canvas p-4" aria-label={heading}>
    <h2 className="font-semibold">{heading}</h2>
    {!isLoggedIn && <p className="text-sm text-muted">登录后可以使用真实材料执行此操作。</p>}
    {isLoggedIn && task !== 'jd' && !resume && <p className="text-sm text-muted">请先选择一份简历。</p>}
    {isLoggedIn && task === 'match' && resume && !profile && <p className="text-sm text-muted">请选择已确认画像的岗位。</p>}
    {ready && <form onSubmit={run} className="space-y-3">
      {task === 'jd' && <>
        <label className="grid gap-1 text-sm">岗位名称<input className="rounded-md border border-border bg-surface p-2" value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={120} /></label>
        <label className="grid gap-1 text-sm">JD 原文<textarea className="rounded-md border border-border bg-surface p-2" value={rawText} onChange={(event) => setRawText(event.target.value)} required minLength={30} maxLength={50000} rows={4} /></label>
      </>}
      <CrudButton type="submit" disabled={busy}>{busy ? '正在处理…' : task === 'jd' ? '确认并保存 JD' : task === 'ats' ? '运行结构检查' : '运行岗位匹配'}</CrudButton>
    </form>}
    {savedReview && <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <p>此会话有已保存的审阅草稿。</p>
      <details><summary>查看草稿文本</summary><p className="whitespace-pre-wrap break-words">{savedReview.text}</p></details>
      <div className="flex flex-wrap gap-2">
        {savedReview.jobId === job?.id && savedReview.jobProfileId === profile?.id && <CrudButton type="button" disabled={busy} onClick={() => void restoreReview()}>恢复审阅草稿</CrudButton>}
        <CrudButton type="button" disabled={busy} onClick={() => void discardReview()}>删除已保存草稿</CrudButton>
      </div>
    </div>}
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    {ats && <AtsAnalysisPanel result={ats} />}
    {match && <JobMatchPanel result={currentMatch ? match : { ...match, stale: true }} resumeTitle={resume?.title} currentProfileId={profile?.id} onReview={(index) => { setRestoredText(undefined); setRequirementIndex(index); }} />}
    {match && job && resume && requirementIndex !== null && (
      <JobMatchOptimizationPanel key={match.id + ':' + requirementIndex} jobId={job.id} resumeId={resume.id} analysisId={match.id} requirementIndex={requirementIndex} restoredDraft={restoredText}
        onSaveDraft={conversationId === 'default' ? undefined : async (text) => {
          const draft = { jobId: job.id, analysisId: match.id, requirementIndex, text };
          const response = await aiApi.saveReviewDraft(conversationId, draft);
          if (response.code !== 200) throw new Error(response.message);
          setSavedReview({ ...draft, jobProfileId: match.jobProfileId });
          notification.success('审阅草稿已存到账号');
        }}
        onPendingChange={pendingChanged} onResumeChanged={onResumeChanged} />
    )}
  </section>;
}
