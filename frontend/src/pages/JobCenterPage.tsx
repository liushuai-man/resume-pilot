import CrudButton from '@/components/common/CrudButton';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, Check, FileText, Loader2, RefreshCw, Save, Sparkles, Trash2 } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { jobApi } from '@/api/job.api';
import { resumeApi } from '@/api/home.api';
import { notification } from '@/components/common/Notification';
import { formatDateTime } from '@/utils/format';
import { getApiErrorMessage } from '@/utils/api-error';
import type {
  EditableJobProfile,
  AtsAnalysisResult,
  JobDescription,
  JobProfile,
  JobMatchAnalysis,
} from '@/types/job';
import type { Resume } from '@/types/resume';
import type { ContentQualityAnalysis } from '@/types/content-quality';
import RequirementEditor from '@/components/job-center/RequirementEditor';
import { Modal } from '@mantine/core';
import { pending, useJobTasks } from '@/components/job-center/useJobTasks';
import { ScreenshotInput, TaskNotice, validateImages } from '@/components/job-center/JobTasks';
import ProfileSummary from '@/components/job-center/ProfileSummary';
import JobOverview from '@/components/job-center/JobOverview';
import { readJobVisit, saveJobVisit } from '@/store/jobVisit';
import JobSidebar from '@/components/job-center/JobSidebar';
import CreateJobPanel, { type CreateProgress } from '@/components/job-center/CreateJobPanel';
import AtsAnalysisPanel from '@/components/job-center/AtsAnalysisPanel';
import ContentQualityPanel from '@/components/job-center/ContentQualityPanel';
import JobMatchPanel from '@/components/job-center/JobMatchPanel';
import { useUserStore } from '@/store/useUserStore';
import { guestWorkspace } from '@/services/guest-workspace';
import { createGuestAtsResult, createGuestMatchResult, createGuestQualityResult, guestSampleJob, guestSampleProfile, guestSampleResume } from '@/utils/guest-samples';
const toEditable = (profile: JobProfile): EditableJobProfile => ({
  jobTitle: profile.jobTitle,
  seniority: profile.seniority || '',
  industry: profile.industry || '',
  responsibilities: profile.responsibilities,
  requiredSkills: profile.requiredSkills,
  preferredSkills: profile.preferredSkills,
  keywords: profile.keywords,
});

interface JobCenterPageProps { embedded?: boolean; initialResumeId?: string; initialJobId?: string; initialView?: 'profile' | 'match'; }

export default function JobCenterPage({ embedded = false, initialResumeId, initialJobId, initialView = 'profile' }: JobCenterPageProps = {}) {
  const { isGuest, user } = useUserStore();
  const [params] = useSearchParams();
  const owner = isGuest ? 'guest' : String(user?.id);
  const [visit] = useState(() => embedded ? undefined : readJobVisit(owner));
  const explicitId = initialJobId || (!embedded ? params.get('jobId') : null);
  const restore = !explicitId || explicitId === visit?.id;
  const preselectedJobId = explicitId || visit?.id || undefined;
  const [filter, setFilter] = useState(visit?.filter ?? { query: '', status: '' });
  const choices = useRef(visit?.resumes ?? {});
  const overviewScroll = useRef(visit?.overviewScroll ?? 0);
  const scroll = useRef(restore ? visit?.scroll ?? 0 : 0);
  const section = useRef<HTMLElement>(null);
  const [editing, setEditing] = useState(false);
  const [jobs, setJobs] = useState<JobDescription[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [profile, setProfile] = useState<JobProfile | null>(null);
  const [profileVersions, setProfileVersions] = useState<JobProfile[]>([]);
  const [draft, setDraft] = useState<EditableJobProfile | null>(null);
  const [uploading, setUploading] = useState(false);
  const [images, setImages] = useState<File[]>([]);
  const [draftTask, setDraftTask] = useState<string>();
  const [showCreate, setShowCreate] = useState(false);
  const [rawText, setRawText] = useState('');
  const [title, setTitle] = useState('');
  const [company, setCompany] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [createProgress, setCreateProgress] = useState<CreateProgress>('idle');
  const [createError, setCreateError] = useState('');
  const [savedJobId, setSavedJobId] = useState<string | null>(null);
  const [workspaceTab, setWorkspaceTab] = useState<'profile' | 'match' | 'source'>(restore && visit ? visit.tab : initialView);
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [selectedResumeId, setSelectedResumeId] = useState(initialResumeId || '');
  const [atsResult, setAtsResult] = useState<AtsAnalysisResult | null>(null);
  const [atsBusy, setAtsBusy] = useState(false);
  const [analysisView, setAnalysisView] = useState<'structure' | 'quality' | 'match'>(restore && visit ? visit.report : 'structure');
  const [contentQuality, setContentQuality] = useState<ContentQualityAnalysis | null>(null);
  const [qualityBusy, setQualityBusy] = useState(false);
  const [matchResult, setMatchResult] = useState<JobMatchAnalysis | null>(null);
  const [matchBusy, setMatchBusy] = useState(false);
  const [matchHistory, setMatchHistory] = useState<JobMatchAnalysis[] | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [historySelection, setHistorySelection] = useState('');

  useLayoutEffect(() => {
    if (embedded || loading) return;
    const persist = () => {
      const identity = useUserStore.getState();
      if (identity.isGuest !== isGuest || identity.user?.id !== user?.id) return;
      saveJobVisit(owner, {
        id: selectedId, tab: workspaceTab, report: analysisView, filter,
        scroll: scroll.current, overviewScroll: overviewScroll.current, resumes: choices.current,
      });
    };
    window.addEventListener('pagehide', persist);
    return () => {
      window.removeEventListener('pagehide', persist);
      persist();
    };
  }, [embedded, loading, selectedId, workspaceTab, analysisView, filter, owner, user?.id, isGuest]);

  useLayoutEffect(() => {
    if (!embedded && !loading && section.current) section.current.scrollTop = scroll.current;
  }, [embedded, loading, selectedId]);

  const selected = useMemo(
    () => jobs.find((job) => job.id === selectedId) || null,
    [jobs, selectedId]
  );

  const confirmedProfileId = profileVersions.find((item) => item.status === 'confirmed')?.id;
  const reportRequests = useRef({ ats: 0, quality: 0, match: 0, history: 0 });
  const profileRequest = useRef(0);
  const beginReportRequest = (kind: keyof typeof reportRequests.current) => {
    const id = ++reportRequests.current[kind];
    return () => reportRequests.current[kind] === id;
  };

  useLayoutEffect(() => {
    const invalidate = () => {
      reportRequests.current.ats++;
      reportRequests.current.quality++;
      reportRequests.current.match++;
      reportRequests.current.history++;
    };
    invalidate();
    setAtsResult(null);
    setContentQuality(null);
    setMatchResult(null);
    setAtsBusy(false);
    setQualityBusy(false);
    setMatchBusy(false);
    setMatchHistory(null);
    setHistorySelection('');
    setHistoryError('');
    setHistoryLoading(false);
    return invalidate;
  }, [isGuest, user?.id, selectedId, selectedResumeId]);

  const loadLatestContentQuality = async (resumeId: string) => {
    if (!resumeId) {
      setContentQuality(null);
      return;
    }
    const current = beginReportRequest('quality');
    try {
      const response = await resumeApi.getLatestContentQuality(resumeId);
      if (!current()) return;
      if (response.code !== 200) throw new Error(response.message);
      setContentQuality(response.data);
    } catch (cause) {
      if (current()) notification.error(getApiErrorMessage(cause, '最近内容质量报告加载失败'));
    }
  };

  const loadLatestMatch = async (jobId: string, resumeId: string) => {
    if (!jobId || !resumeId) { setMatchResult(null); return; }
    const current = beginReportRequest('match');
    try {
      const response = await jobApi.getLatestMatch(jobId, resumeId);
      if (!current()) return;
      if (response.code !== 200) throw new Error(response.message);
      setMatchResult(response.data);
    } catch (cause) {
      if (current()) notification.error(getApiErrorMessage(cause, '最近岗位匹配报告加载失败'));
    }
  };

  const loadMatchHistory = async () => {
    if (!selectedId || !selectedResumeId || isGuest) return;
    const current = beginReportRequest('history');
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const response = await jobApi.listMatches(selectedId, selectedResumeId);
      if (!current()) return;
      if (response.code !== 200) throw new Error(response.message);
      setMatchHistory(response.data);
      setHistorySelection((id) => response.data.some((item) => item.id === id) ? id : '');
    } catch (cause) {
      if (current()) setHistoryError(getApiErrorMessage(cause, '岗位匹配记录加载失败，请重试'));
    } finally {
      if (current()) setHistoryLoading(false);
    }
  };

  const showProfile = (nextProfile: JobProfile | null) => {
    setEditing(false);
    setProfile(nextProfile);
    setDraft(nextProfile ? toEditable(nextProfile) : null);
  };

  const loadProfiles = async (jobId: string, preferredProfileId?: string) => {
    const request = ++profileRequest.current;
    const response = await jobApi.listProfiles(jobId);
    if (request !== profileRequest.current) return;
    if (response.code !== 200) throw new Error(response.message);
    setProfileVersions(response.data);
    const nextProfile =
      response.data.find((item) => item.id === preferredProfileId) ||
      response.data[0] ||
      null;
    showProfile(nextProfile);
  };

  const loadJobs = async (preferredId?: string) => {
    try {
      const response = await jobApi.list(!embedded);
      if (response.code !== 200) throw new Error(response.message);
      setJobs(response.data);
      const nextId =
        (preferredId && response.data.some((job) => job.id === preferredId) ? preferredId : null) ||
        (selectedId && response.data.some((job) => job.id === selectedId) ? selectedId : null) ||
        (embedded && !preferredId ? response.data[0]?.id : null) ||
        null;
      setSelectedId(nextId);
      if (nextId) {
        await loadProfiles(nextId);
      } else {
        setProfileVersions([]);
        showProfile(null);
      }
    } catch (cause) {
      notification.error(getApiErrorMessage(cause, '目标岗位加载失败'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isGuest) {
      Promise.all([guestWorkspace.listJobs(), guestWorkspace.listResumes()]).then(([storedJobs, storedResumes]) => {
        const nextJobs = storedJobs.length ? storedJobs : [guestSampleJob];
        const nextResumes = storedResumes.length ? storedResumes : [guestSampleResume];
        setJobs(nextJobs); setResumes(nextResumes); setSelectedResumeId(initialResumeId && nextResumes.some((item) => item.id === initialResumeId) ? initialResumeId : embedded ? '' : nextResumes[0].id);
        const firstJob = preselectedJobId ? nextJobs.find((job) => job.id === preselectedJobId) : embedded ? nextJobs[0] : undefined;
        setSelectedId(firstJob?.id ?? null); setProfileVersions(firstJob?.latestProfile ? [firstJob.latestProfile] : []);
        showProfile(firstJob?.latestProfile || null);
      }).finally(() => setLoading(false));
      return;
    }
    void loadJobs(preselectedJobId);
  }, [isGuest]);

  useEffect(() => {
    if (isGuest || (!embedded && !selectedId) || resumes.length) return;
    void resumeApi.getUserResumes({ excludeUploaded: true }).then((response) => {
      if (response.code !== 200) throw new Error(response.message);
      setResumes(response.data);
    }).catch((cause) => notification.error(getApiErrorMessage(cause, '简历列表加载失败')));
  }, [isGuest, embedded, selectedId, resumes.length]);

  useLayoutEffect(() => {
    if (embedded || !selectedId || !resumes.length) return;
    const preferred = choices.current[selectedId] || initialResumeId || selected?.matches?.[0]?.resumeId;
    setSelectedResumeId(resumes.find(item => item.id === preferred)?.id ?? resumes[0].id);
  }, [embedded, selectedId, resumes, initialResumeId]);

  useEffect(() => {
    if (!isGuest && workspaceTab === 'match' && selectedId && selectedResumeId && confirmedProfileId && !matchBusy) void loadLatestMatch(selectedId, selectedResumeId);
  }, [isGuest, user?.id, selectedId, selectedResumeId, confirmedProfileId, workspaceTab]);

  useEffect(() => {
    if (!isGuest && workspaceTab === 'match' && analysisView === 'quality' && selectedId && selectedResumeId && !qualityBusy) void loadLatestContentQuality(selectedResumeId);
  }, [isGuest, user?.id, selectedId, selectedResumeId, workspaceTab, analysisView]);

  const activeJob = useRef(selectedId);
  activeJob.current = selectedId;
  const { tasks, submit, dismiss } = useJobTasks(!isGuest && !embedded, async completed => {
    const response = await jobApi.list(true);
    if (response.code !== 200) throw new Error(response.message);
    setJobs(response.data);
    for (const task of completed) {
      if (!task.job_id || task.job_id !== activeJob.current) continue;
      if (task.kind === 'profile' && !editing) await loadProfiles(task.job_id);
      if (task.kind === 'match' && task.resume_id === selectedResumeId && !historySelection) {
        setMatchHistory(null);
        await loadLatestMatch(task.job_id, selectedResumeId);
      }
    }
    notification.success('岗位任务已完成');
  });
  const generating = tasks.some(t => t.job_id === selectedId && t.kind === 'profile' && pending(t));
  const matching = tasks.some(t => t.job_id === selectedId && t.kind === 'match' && t.resume_id === selectedResumeId && pending(t));

  const selectJob = async (job: JobDescription, report = false) => {
    if (busy) return;
    if (!embedded) {
      overviewScroll.current = section.current?.scrollTop ?? 0;
      scroll.current = 0;
      setAnalysisView('match');
    }
    setSelectedId(job.id);
    setProfileVersions([]);
    showProfile(job.latestProfile || null);
    setShowCreate(false);
    if (!embedded) setWorkspaceTab(report ? 'match' : 'profile');
    setAtsResult(null);
    setMatchResult(null);
    if (isGuest) {
      setProfileVersions(job.latestProfile ? [job.latestProfile] : []);
      showProfile(job.latestProfile || null);
      return;
    }
    try {
      await loadProfiles(job.id);
    } catch (cause) {
      notification.error(getApiErrorMessage(cause, '岗位画像版本加载失败'));
    }
  };

  const openCreate = () => {
    if (busy) return;
    if (!embedded) {
      overviewScroll.current = section.current?.scrollTop ?? 0;
      scroll.current = 0;
      setWorkspaceTab('profile');
    }
    setDraftTask(undefined);
    setImages([]);
    setShowCreate(true);
    setCreateProgress('idle');
    setCreateError('');
    setSavedJobId(null);
    setRawText('');
    setTitle('');
    setCompany('');
  };

  const closeCreate = () => {
    if (busy) return;
    setShowCreate(false);
    setImages([]);
    setCreateProgress('idle');
    setCreateError('');
    setSavedJobId(null);
  };

  useEffect(() => {
    if (embedded || busy || (!showCreate && selectedId) || savedJobId || (showCreate && (rawText || company || title || draftTask))) return;
    const paste = (event: ClipboardEvent) => {
      const data = event.clipboardData;
      if (!data || (event.target instanceof HTMLElement && event.target.closest('input, textarea, [contenteditable]'))) return;
      if (data.files.length && !isGuest) {
        event.preventDefault();
        const next = [...(showCreate ? images : []), ...Array.from(data.files)];
        const error = validateImages(next);
        if (error) return notification.error(error);
        if (!showCreate) openCreate();
        setImages(next);
      } else if (!showCreate && data.getData('text/plain')) {
        event.preventDefault();
        openCreate();
        setRawText(data.getData('text/plain'));
      }
    };
    document.addEventListener('paste', paste);
    return () => document.removeEventListener('paste', paste);
  }, [embedded, busy, selectedId, savedJobId, images, showCreate, isGuest, rawText, title, company, draftTask]);

  const recognize = async () => {
    const form = new FormData();
    form.append('kind', 'ocr');
    images.forEach(image => form.append('images', image));
    setBusy(true);
    try {
      setUploading(true);
      await submit(form);
      setImages([]);
      setShowCreate(false);
      notification.success('截图已提交，识别完成后可核对草稿');
    } catch (cause) {
      notification.error(getApiErrorMessage(cause, '截图提交失败'));
    } finally { setBusy(false); setUploading(false); }
  };

  const createAndAnalyze = async () => {
    if (rawText.trim().length < 30) {
      notification.error('请粘贴完整的 JD，至少 30 个字符');
      return;
    }
    setBusy(true);
    setCreateError('');
    let createdJobId = savedJobId || undefined;
    try {
      if (isGuest) {
        setCreateProgress('saving');
        const id = `guest-job-${crypto.randomUUID()}`;
        const timestamp = new Date().toISOString();
        const nextJob: JobDescription = { id, title: title.trim() || '未命名岗位', company: company.trim() || null, rawText: rawText.trim(), createdAt: timestamp, updatedAt: timestamp, latestProfile: null };
        await guestWorkspace.saveJob(nextJob);
        setJobs((items) => [nextJob, ...items]); setSelectedId(id); setProfileVersions([]); showProfile(null);
        setShowCreate(false); setCreateProgress('idle'); setRawText(''); setTitle(''); setCompany('');
        notification.success('JD 已存到本机，登录后可生成岗位画像');
        return;
      }
      if (!createdJobId) {
        setCreateProgress('saving');
        const created = await jobApi.create({ title, company, rawText });
        if (created.code !== 200) throw new Error(created.message);
        createdJobId = created.data.id;
        setSavedJobId(createdJobId);
        if (embedded) setSelectedId(createdJobId);
        else {
          setJobs(items => [created.data, ...items]);
          setFilter({ query: '', status: '' });
          if (draftTask) void dismiss(draftTask);
        }
      }

      setCreateProgress('analyzing');
      if (embedded) {
        const analyzed = await jobApi.analyze(createdJobId);
        if (analyzed.code !== 200) throw new Error(analyzed.message);
        await loadJobs(createdJobId);
      } else {
        await submit({ kind: 'profile', jobId: createdJobId });
      }
      setShowCreate(false);
      setCreateProgress('idle');
      setSavedJobId(null);
      setRawText('');
      setTitle('');
      setCompany('');
      notification.success(embedded ? 'JD 已保存，岗位画像已生成' : 'JD 已保存，正在后台生成画像');
    } catch (cause) {
      const message = getApiErrorMessage(
        cause,
        createdJobId
          ? 'JD 已保存，但岗位画像生成失败，请稍后重试'
          : 'JD 保存失败，请稍后重试'
      );
      setCreateProgress('error');
      setCreateError(message);
      notification.error(message);
      await loadJobs(createdJobId);
    } finally {
      setBusy(false);
    }
  };

  const analyze = async () => {
    if (!selected) return;
    if (isGuest) { notification.info('登录后可为自己的 JD 生成岗位画像。'); return; }
    setBusy(true);
    try {
      if (!embedded) {
        await submit({ kind: 'profile', jobId: selected.id });
        return;
      }
      const response = await jobApi.analyze(selected.id);
      if (response.code !== 200) throw new Error(response.message);
      notification.success(`岗位画像 V${response.data.version} 已生成`);
      await loadJobs(selected.id);
    } catch (cause) {
      notification.error(getApiErrorMessage(cause, '岗位画像生成失败'));
    } finally {
      setBusy(false);
    }
  };

  const saveProfile = async () => {
    if (!selected || !profile || !draft) return;
    setBusy(true);
    try {
      if (isGuest) {
        const nextProfile = { ...profile, ...draft, updatedAt: new Date().toISOString() };
        const nextJob = { ...selected, latestProfile: nextProfile, updatedAt: nextProfile.updatedAt };
        await guestWorkspace.saveJob(nextJob); setJobs((items) => items.map((item) => item.id === nextJob.id ? nextJob : item));
        setProfileVersions([nextProfile]); showProfile(nextProfile); notification.success('岗位画像已存到本机'); return;
      }
      const response = await jobApi.updateProfile(selected.id, profile.id, draft);
      if (response.code !== 200) throw new Error(response.message);
      notification.success('岗位画像已保存');
      await loadJobs(selected.id);
    } catch (cause) {
      notification.error(getApiErrorMessage(cause, '岗位画像保存失败'));
    } finally {
      setBusy(false);
    }
  };

  const confirmProfile = async (match = false) => {
    if (!selected || !profile) return;
    setBusy(true);
    try {
      if (isGuest) {
        const timestamp = new Date().toISOString();
        const nextProfile = { ...profile, ...draft, status: 'confirmed' as const, confirmedAt: timestamp, updatedAt: timestamp };
        const nextJob = { ...selected, latestProfile: nextProfile, updatedAt: timestamp };
        await guestWorkspace.saveJob(nextJob); setJobs((items) => items.map((item) => item.id === nextJob.id ? nextJob : item));
        setProfileVersions([nextProfile]); showProfile(nextProfile); notification.success('岗位画像已确认并存到本机'); return;
      }
      if (draft && (embedded || editing)) {
        const saved = await jobApi.updateProfile(selected.id, profile.id, draft);
        if (saved.code !== 200) throw new Error(saved.message);
      }
      const response = await jobApi.confirmProfile(selected.id, profile.id);
      if (response.code !== 200) throw new Error(response.message);
      const confirmed = response.data;
      setProfileVersions(items => items.map(item => {
        if (item.id === confirmed.id) return confirmed;
        return item.status === 'confirmed' ? { ...item, status: 'superseded' } : item;
      }));
      setJobs(items => items.map(item => item.latestProfile?.id === confirmed.id
        ? { ...item, latestProfile: confirmed } : item));
      showProfile(confirmed);
      if (match) {
        setWorkspaceTab('match');
        setAnalysisView('match');
        setMatchHistory(null);
        setMatchResult(null);
        await runJobMatch(confirmed.id);
      } else {
        notification.success('岗位画像已确认');
      }
    } catch (cause) {
      notification.error(getApiErrorMessage(cause, '岗位画像确认失败'));
    } finally {
      setBusy(false);
    }
  };

  const removeJob = async () => {
    if (!selected || !window.confirm('确定删除这个目标岗位吗？')) return;
    if (isGuest) await guestWorkspace.deleteJob(selected.id);
    else await jobApi.remove(selected.id);
    setSelectedId(null);
    setProfileVersions([]);
    showProfile(null);
    if (isGuest) {
      const remaining = jobs.filter((item) => item.id !== selected.id);
      setJobs(remaining);
      if (embedded && remaining.length) await selectJob(remaining[0]);
    } else await loadJobs();
  };

  const runAtsAnalysis = async () => {
    if (isGuest && (selectedResumeId !== guestSampleResume.id || selected?.id !== guestSampleJob.id)) { notification.info('游客示例结果只适用于示例简历。请登录后分析你自己的简历。'); return; }
    if (!selected || !selectedResumeId) {
      notification.error('请先选择一份简历');
      return;
    }
    const current = beginReportRequest('ats');
    setAtsBusy(true);
    try {
      if (isGuest) {
        const selectedResume = resumes.find((item) => item.id === selectedResumeId) || guestSampleResume;
        const result = createGuestAtsResult(selectedResume, selected.id);
        await Promise.all([guestWorkspace.saveResume(selectedResume), guestWorkspace.saveJob(selected), guestWorkspace.saveAnalysis({ id: `ats:${selected.id}:${selectedResume.id}`, kind: 'ats', resumeId: selectedResume.id, jobId: selected.id, result })]);
        if (!current()) return;
        setAtsResult(result); setAnalysisView('structure');
        notification.success('ATS 本地分析完成'); return;
      }
      const response = await jobApi.analyzeAts(selected.id, selectedResumeId);
      if (!current()) return;
      if (response.code !== 200) throw new Error(response.message);
      setAtsResult(response.data);
      setAnalysisView('structure');
      notification.success('ATS 基础分析完成');
    } catch (cause) {
      if (current()) notification.error(getApiErrorMessage(cause, 'ATS 基础分析失败'));
    } finally {
      if (current()) setAtsBusy(false);
    }
  };

  const runContentQuality = async () => {
    if (isGuest && selectedResumeId !== guestSampleResume.id) { notification.info('游客示例结果只适用于示例简历。请登录后分析你自己的简历。'); return; }
    if (!selectedResumeId) {
      notification.error('请先选择一份简历');
      return;
    }
    const current = beginReportRequest('quality');
    setQualityBusy(true);
    try {
      if (isGuest) {
        const selectedResume = resumes.find((item) => item.id === selectedResumeId) || guestSampleResume;
        const result = createGuestQualityResult(selectedResume);
        await Promise.all([guestWorkspace.saveResume(selectedResume), guestWorkspace.saveAnalysis({ id: `quality:${selectedResume.id}`, kind: 'content-quality', resumeId: selectedResume.id, result })]);
        if (!current()) return;
        setContentQuality(result); setAnalysisView('quality');
        notification.success('内容质量体验分析完成'); return;
      }
      const response = await resumeApi.analyzeContentQuality(selectedResumeId);
      if (!current()) return;
      if (response.code !== 200) throw new Error(response.message);
      setContentQuality(response.data);
      setAnalysisView('quality');
      notification.success('AI 内容质量评价完成');
    } catch (cause) {
      if (current()) notification.error(getApiErrorMessage(cause, '内容质量评价失败'));
    } finally {
      if (current()) setQualityBusy(false);
    }
  };

  const runJobMatch = async (profileId = confirmedProfileId) => {
    if (isGuest && (selectedResumeId !== guestSampleResume.id || selected?.id !== guestSampleJob.id)) { notification.info('游客示例结果只适用于示例简历。请登录后分析你自己的简历。'); return; }
    if (!selected || !selectedResumeId) return notification.error('请先选择一份简历');
    if (!profileId) return notification.error('请先确认当前岗位画像');
    const current = beginReportRequest('match');
    setMatchBusy(true);
    try {
      if (isGuest) {
        const selectedResume = resumes.find((item) => item.id === selectedResumeId) || guestSampleResume;
        const activeProfile = profileVersions.find((item) => item.status === 'confirmed') || guestSampleProfile;
        const result = createGuestMatchResult(selectedResume, selected, activeProfile);
        await Promise.all([guestWorkspace.saveResume(selectedResume), guestWorkspace.saveJob({ ...selected, latestProfile: activeProfile }), guestWorkspace.saveAnalysis({ id: `match:${selected.id}:${selectedResume.id}`, kind: 'job-match', resumeId: selectedResume.id, jobId: selected.id, jobProfileId: activeProfile.id, result })]);
        if (!current()) return;
        setMatchResult(result); setAnalysisView('match');
        notification.success('岗位匹配体验分析完成'); return;
      }
      if (!embedded) {
        await submit({ kind: 'match', jobId: selected.id, resumeId: selectedResumeId, profileId });
        setAnalysisView('match');
        setHistorySelection('');
        return;
      }
      const response = await jobApi.analyzeMatch(selected.id, selectedResumeId, profileId);
      if (!current()) return;
      if (response.code !== 200) throw new Error(response.message);
      setMatchResult(response.data); setAnalysisView('match'); setHistorySelection('');
      if (matchHistory !== null) void loadMatchHistory();
      notification.success('岗位匹配完成');
    } catch (cause) { if (current()) notification.error(getApiErrorMessage(cause, '岗位匹配失败')); }
    finally { if (current()) setMatchBusy(false); }
  };

  useEffect(() => { if (embedded) setWorkspaceTab(initialView); }, [embedded, initialView]);
  useEffect(() => {
    if (!embedded) return;
    setSelectedResumeId(initialResumeId || '');
    setAtsResult(null); setContentQuality(null); setMatchResult(null);
  }, [embedded, initialResumeId]);

  if (loading) {
    return <div className="flex min-h-[480px] items-center justify-center"><Loader2 className="animate-spin" /></div>;
  }

  const chooseResume = (id: string) => {
    if (selectedId) choices.current[selectedId] = id;
    setSelectedResumeId(id);
  };

  const backToOverview = () => {
    profileRequest.current++;
    scroll.current = overviewScroll.current;
    setSelectedId(null);
    setSelectedResumeId('');
    setProfileVersions([]);
    showProfile(null);
  };
  const confirmed = profile?.status === 'confirmed';
  const hasConfirmedProfile = Boolean(confirmedProfileId);
  const editable = profile?.status === 'draft' && (editing || embedded);
  const profileStatusLabel = profile?.status === 'confirmed'
    ? '当前确认'
    : profile?.status === 'superseded'
      ? '历史版本'
      : '待确认';

  return (
    <div className={embedded ? "embedded-jobs h-full p-4" : "mx-auto h-full max-w-[1440px] p-3 md:p-6"}>
      <div className={embedded ? "flex min-h-full min-w-0 flex-col gap-4" : "flex h-full min-h-0 gap-5"}>
      {embedded && <JobSidebar jobs={jobs} selectedId={selectedId} onSelect={selectJob} onCreate={openCreate} disabled={busy} />}
      <section ref={section} onScroll={event => { scroll.current = event.currentTarget.scrollTop; }}
        className="min-w-0 flex-1 overflow-y-auto rounded-xl bg-surface p-3 md:p-6">
        <Modal opened={showCreate} onClose={closeCreate} title="新增岗位" centered size="lg" withCloseButton={!busy}>
          {!isGuest && !embedded && !busy && !savedJobId && !draftTask && !rawText && !title && !company &&
            <ScreenshotInput files={images} setFiles={setImages} recognize={recognize} />}
          {uploading && <p role="status" className="flex items-center gap-2 py-6 text-sm"><Loader2 size={18} className="animate-spin" />正在上传截图…</p>}
          {draftTask && <p className="mb-3 rounded-lg bg-brand-soft p-3 text-sm text-brand">请核对识别结果，删除无关信息后再保存。</p>}
          {!images.length && <CreateJobPanel
            guest={isGuest}
            title={title}
            company={company}
            rawText={rawText}
            busy={busy}
            savedJobId={savedJobId}
            progress={createProgress}
            error={createError}
            onTitleChange={setTitle}
            onCompanyChange={setCompany}
            onRawTextChange={setRawText}
            onCancel={closeCreate}
            onSubmit={createAndAnalyze}
          />}
        </Modal>
        {tasks.filter(task => task.kind === 'ocr' || task.job_id === selectedId).map(task => (
          <TaskNotice task={task} key={task.id} dismiss={dismiss} submit={submit} open={item => {
            openCreate();
            if (!item.draft) return;
            setDraftTask(item.id);
            setRawText(item.draft);
            const lines = item.draft.split('\n');
            setTitle(lines.find(line => line.length < 50 && /工程师|经理|设计师|专员|主管|开发/.test(line)) || '');
            setCompany(lines.find(line => line.length < 60 && /公司$|集团$/.test(line)) || '');
          }} />
        ))}
        {!embedded && !selected ? (
          <JobOverview tasks={tasks} choices={choices.current} jobs={jobs} filter={filter} onFilter={setFilter} onSelect={selectJob} onCreate={openCreate} />
        ) : selected ? (
          <div className="h-full">
            {!embedded && <header className="mb-4 space-y-3">
              <button disabled={busy} className="text-sm text-brand" onClick={backToOverview}>← 岗位总览</button>
              <h1 className="break-words text-2xl font-semibold">{selected.title || profile?.jobTitle || '未命名岗位'}</h1>
              {selected.company && <p className="text-sm text-muted">{selected.company}</p>}
            </header>}
            {isGuest && <p className="mb-4 rounded-lg border border-border bg-canvas px-3 py-2 text-xs leading-6 text-muted">游客模式 · 岗位画像和评估仅展示示例结果。登录后可分析自己的材料。</p>}
            {!embedded && <nav className="mb-5 flex gap-6 border-b border-border">
              {([['profile', '岗位画像'], ['match', '简历匹配'], ['source', 'JD 原文']] as const).map(([tab, label]) => (
                <button key={tab} aria-pressed={workspaceTab === tab} onClick={() => setWorkspaceTab(tab)}
                  className={`border-b-2 pb-3 text-sm font-medium ${workspaceTab === tab ? 'border-brand text-brand' : 'border-transparent text-muted'}`}>
                  {label}
                </button>
              ))}
            </nav>}
            {!embedded && workspaceTab !== 'source' && (confirmedProfileId
              ? <div className="mb-4 flex flex-wrap gap-2"><Link className="tool-button" to={{ pathname: '/workbench', search: new URLSearchParams({ jobId: selected.id, jobProfileId: confirmedProfileId, ...(selectedResumeId ? { resume: selectedResumeId } : {}) }).toString() }}>在 Chat 中处理</Link><Link className="tool-button" to={{ pathname: '/interviews', search: new URLSearchParams({ jobId: selected.id, jobProfileId: confirmedProfileId, ...(selectedResumeId ? { resumeId: selectedResumeId } : {}) }).toString() }}>准备岗位面试</Link></div>
              : <p className="mb-4 text-sm text-muted">确认岗位画像后，可以发起定向面试。</p>)}
            {workspaceTab === 'match' ? (
              <div className="space-y-5">
                <div className="flex flex-wrap items-end justify-between gap-4 rounded-xl border border-gray-200 bg-canvas p-5">
                  <div className="min-w-0 flex-1 basis-60">
                    <div className="flex items-center gap-2"><BarChart3 size={20} className="text-brand" /><h2 className="text-lg font-semibold text-gray-900">选择简历</h2></div>
                      <p className="mt-1 text-sm text-gray-500">岗位匹配会对照已确认的画像。结构初检和内容评价仅检查简历本身。</p>
                    <select
                      aria-label="选择评估简历"
                      disabled={embedded || busy}
                      value={selectedResumeId}
                      onChange={event => chooseResume(event.target.value)}
                      className="mt-4 w-full max-w-lg rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm"
                    >
                      <option value="">选择要分析的简历</option>
                      {resumes.map((resume) => <option key={resume.id} value={resume.id}>{resume.title}</option>)}
                    </select>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button disabled={atsBusy || qualityBusy || matchBusy || !selectedResumeId} onClick={runAtsAnalysis} className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2.5 font-medium text-gray-700 disabled:opacity-50">
                      {atsBusy ? <Loader2 size={17} className="animate-spin" /> : <FileText size={17} />}结构初检
                    </button>
                    <button disabled={atsBusy || qualityBusy || matchBusy || !selectedResumeId} onClick={runContentQuality} className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2.5 font-medium text-white disabled:opacity-50">
                      {qualityBusy ? <Loader2 size={17} className="animate-spin" /> : <Sparkles size={17} />}AI 内容评价
                    </button>
                    <button disabled={atsBusy || qualityBusy || matching || matchBusy || !selectedResumeId || !hasConfirmedProfile} onClick={() => runJobMatch()} className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2.5 font-medium text-white disabled:opacity-50">{matchBusy ? <Loader2 size={17} className="animate-spin" /> : <BarChart3 size={17} />}岗位匹配</button>
                  </div>
                </div>

                {!hasConfirmedProfile && <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-700">ATS 基础体检可以直接使用；JD 岗位匹配需要先确认岗位画像。</p>}

                {(atsResult || contentQuality || matchResult || (!isGuest && selectedResumeId)) && (
                  <nav className="flex gap-5 border-b border-gray-200">
                    <button onClick={() => setAnalysisView('structure')} className={`pb-2 text-sm font-medium ${analysisView === 'structure' ? 'border-b-2 border-brand text-brand' : 'text-gray-500'}`}>ATS 结构分</button>
                    <button onClick={() => setAnalysisView('quality')} className={`pb-2 text-sm font-medium ${analysisView === 'quality' ? 'border-b-2 border-brand text-brand' : 'text-gray-500'}`}>内容质量分</button>
                    <button onClick={() => setAnalysisView('match')} className={`pb-2 text-sm font-medium ${analysisView === 'match' ? 'border-b-2 border-brand text-brand' : 'text-gray-500'}`}>岗位匹配分</button>
                  </nav>
                )}

                {analysisView === 'match'
                  ? <div className="space-y-4">
                      {!isGuest && selectedResumeId && (
                        <div className="flex flex-wrap items-center gap-2">
                          <CrudButton type="button" disabled={historyLoading} onClick={() => void loadMatchHistory()}>
                            {historyLoading ? '正在加载记录…' : historyError ? '重试加载记录' : '查看匹配历史'}
                          </CrudButton>
                          {matchHistory !== null && (
                            <select aria-label="选择匹配记录" className="max-w-full rounded-md border border-border bg-surface px-2 py-1.5 text-sm text-ink" value={historySelection} onChange={(event) => setHistorySelection(event.target.value)}>
                              <option value="">最近一次匹配</option>
                              {matchHistory.map((item) => <option key={item.id} value={item.id}>V{item.jobProfileVersion} · {formatDateTime(item.createdAt)} · {item.score} 分</option>)}
                            </select>
                          )}
                          {matchHistory?.length === 0 && <p className="text-sm text-muted">这组岗位和简历暂无匹配记录。</p>}
                          {historyError && <p role="alert" className="text-sm text-danger">{historyError}</p>}
                        </div>
                      )}
                      <JobMatchPanel
                        result={matchHistory?.find((item) => item.id === historySelection) ?? matchResult}
                        resumeTitle={resumes.find((item) => item.id === selectedResumeId)?.title}
                        currentProfileId={confirmedProfileId}
                      />
                    </div>
                  : analysisView === 'quality'
                    ? <ContentQualityPanel result={contentQuality} />
                    : <AtsAnalysisPanel result={atsResult} />}
              </div>
            ) : (
          <div className={editing && workspaceTab === 'profile' ? 'grid gap-6 xl:grid-cols-2' : 'space-y-6'}>
            {(embedded || workspaceTab === 'source' || editing) && <div className="min-w-0">
              <div className="flex items-start justify-between gap-3">
                <div><h2 className="text-xl font-bold">JD 原文</h2><p className="mt-1 text-sm text-gray-500">{selected.company || '未填写公司'}</p></div>
                <CrudButton iconOnly aria-label="删除岗位" disabled={busy || generating || matching} onClick={removeJob}><Trash2 size={18} /></CrudButton>
              </div>
              <pre className="mt-5 max-h-[570px] overflow-auto whitespace-pre-wrap break-words rounded-lg bg-gray-50 p-4 font-sans text-sm leading-7 text-gray-700">{selected.rawText}</pre>
            </div>}

            {workspaceTab !== 'source' && <div className="min-w-0 pr-1">
              <div className="sticky top-0 z-10 mb-5 flex flex-wrap items-center justify-between gap-3 bg-white pb-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl font-bold">岗位画像</h2>
                    {profile && <span className={`rounded-full px-2 py-1 text-xs ${confirmed ? 'bg-green-100 text-green-700' : profile.status === 'superseded' ? 'bg-gray-100 text-gray-600' : 'bg-amber-100 text-amber-700'}`}>V{profile.version} · {profileStatusLabel}</span>}
                    {profileVersions.length > 1 && (
                      <select
                        aria-label="切换岗位画像版本"
                        disabled={busy}
                        value={profile?.id || ''}
                        onChange={(event) => showProfile(profileVersions.find((item) => item.id === event.target.value) || null)}
                        className="rounded-md border border-gray-200 bg-white px-2 py-1 text-xs text-gray-600"
                      >
                        {profileVersions.map((item) => (
                          <option key={item.id} value={item.id}>V{item.version} · {item.status === 'confirmed' ? '当前确认' : item.status === 'superseded' ? '历史版本' : '待确认'}</option>
                        ))}
                      </select>
                    )}
                  </div>
                  {profile && <p className="mt-1 break-all text-xs text-muted">
                    {[profile.modelName, profile.promptVersion, profile.confidence != null && `整体置信度 ${Math.round(profile.confidence * 100)}%`].filter(Boolean).join(' · ')}
                  </p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {profile && <button disabled={busy || generating || editing} onClick={analyze} className="flex items-center gap-1 rounded-lg border px-3 py-2 text-sm">{busy ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}重新分析</button>}
                  {profile?.status === 'draft' && !embedded && (editing
                    ? <button disabled={busy} onClick={() => showProfile(profile)}>取消编辑</button>
                    : <CrudButton disabled={busy} onClick={() => setEditing(true)}>编辑画像</CrudButton>)}
                  {profile && editable && <CrudButton disabled={busy} onClick={saveProfile}><Save size={15} />保存</CrudButton>}
                  {profile?.status === 'draft' && (embedded || isGuest || !resumes.length) && <CrudButton disabled={busy} onClick={() => confirmProfile()}><Check size={15} />确认画像</CrudButton>}
                </div>
              </div>

              {!embedded && !isGuest && profile?.status === 'draft' && resumes.length > 0 && (
                <div className="mb-5 flex flex-wrap items-center gap-3">
                  <select aria-label="选择首次匹配简历" disabled={busy} value={selectedResumeId}
                    onChange={event => chooseResume(event.target.value)}
                    className="min-w-0 max-w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm">
                    {resumes.map(resume => <option key={resume.id} value={resume.id}>{resume.title}</option>)}
                  </select>
                  <CrudButton disabled={busy || matchBusy || !selectedResumeId} onClick={() => confirmProfile(true)}>
                    <Check size={15} />确认画像并开始匹配
                  </CrudButton>
                </div>
              )}
              {!profile || !draft ? (
                <div className="rounded-lg border border-dashed py-24 text-center"><p className="text-gray-500">{generating ? '正在后台生成画像' : '这个 JD 尚未完成岗位画像分析'}</p><p className="mt-2 text-sm text-gray-400">{generating ? '可返回总览继续添加岗位。' : '可重新提交分析。'}</p><button disabled={busy || generating} onClick={analyze} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-white disabled:opacity-50">{busy && <Loader2 size={16} className="animate-spin" />}重试分析</button></div>
              ) : (
                !editable && !embedded ? <ProfileSummary profile={profile} /> :
                <div className="space-y-6">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className="text-sm text-gray-500">岗位<input disabled={!editable} value={draft.jobTitle} onChange={(e) => setDraft({ ...draft, jobTitle: e.target.value })} className="mt-1 w-full rounded border px-3 py-2 text-gray-800 disabled:bg-gray-50" /></label>
                    <label className="text-sm text-gray-500">职级/年限<input disabled={!editable} value={draft.seniority || ''} onChange={(e) => setDraft({ ...draft, seniority: e.target.value })} className="mt-1 w-full rounded border px-3 py-2 text-gray-800 disabled:bg-gray-50" /></label>
                    <label className="text-sm text-gray-500">行业<input disabled={!editable} value={draft.industry || ''} onChange={(e) => setDraft({ ...draft, industry: e.target.value })} className="mt-1 w-full rounded border px-3 py-2 text-gray-800 disabled:bg-gray-50" /></label>
                  </div>
                  <RequirementEditor title="岗位职责" value={draft.responsibilities} disabled={!editable} onChange={(value) => setDraft({ ...draft, responsibilities: value })} />
                  <RequirementEditor title="必备能力" value={draft.requiredSkills} disabled={!editable} onChange={(value) => setDraft({ ...draft, requiredSkills: value })} />
                  <RequirementEditor title="加分项" value={draft.preferredSkills} disabled={!editable} onChange={(value) => setDraft({ ...draft, preferredSkills: value })} />
                  <section><h3 className="font-semibold text-gray-800">关键词</h3><textarea disabled={!editable} value={draft.keywords.join('、')} onChange={(e) => setDraft({ ...draft, keywords: e.target.value.split(/[、,，\n]/).map((v) => v.trim()).filter(Boolean).slice(0, 20) })} className="mt-2 min-h-20 w-full rounded border p-3 text-sm disabled:bg-gray-50" /></section>
                </div>
              )}
            </div>}
          </div>
            )}
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center text-center"><h2 className="text-xl font-bold">建立你的目标岗位</h2><p className="mt-2 text-gray-500">从粘贴一份真实 JD 开始。</p><CrudButton className="mt-5" onClick={openCreate}>添加 JD</CrudButton></div>
        )}
      </section>
      </div>
    </div>
  );
}
