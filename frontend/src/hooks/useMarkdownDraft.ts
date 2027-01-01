import { useCallback, useEffect, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { resumeApi } from '@/api/home.api';
import { guestWorkspace, getGuestWorkspaceId } from '@/services/guest-workspace';
import { useResumeStore } from '@/store/useResumeStore';
import { useUserStore } from '@/store/useUserStore';
import type { Resume } from '@/types/resume';
import type { MarkdownDraft } from '@/utils/resume-markdown';

type Draft = { title: string; markdown: MarkdownDraft };
type Status = 'saved' | 'dirty' | 'saving' | 'failed' | 'conflict';

export function useMarkdownDraft(resume: Resume, initial: MarkdownDraft) {
  const guest = useUserStore(state => state.isGuest);
  const [owner] = useState(() => guest ? getGuestWorkspaceId() : resume.user_id);
  const [draft, setDraft] = useState<Draft>({ title: resume.title, markdown: initial });
  const [status, setStatus] = useState<Status>('saved');
  const latest = useRef(draft);
  const saved = useRef(draft);
  const baseline = useRef(resume);
  const pending = useRef<Promise<boolean> | null>(null);
  const conflict = useRef(false);
  const mounted = useRef(false);
  const timer = useRef<number>();

  // Serialize edits so a late response only advances the version it actually saved.
  const save = useCallback(() => {
    window.clearTimeout(timer.current);
    if (conflict.current) return Promise.resolve(false);
    if (pending.current) return pending.current;
    async function flush() {
      try {
        while (latest.current !== saved.current) {
          const user = useUserStore.getState();
          if (guest ? !user.isGuest || getGuestWorkspaceId() !== owner : user.user?.id !== owner) {
            throw new Error('工作区已切换');
          }
          const previous = baseline.current;
          const snapshot = latest.current;
          const title = snapshot.title.trim() || '未命名简历';
          const raw = previous.content._markdown;
          const metadata = raw && typeof raw === 'object' ? raw : {};
          const content = { ...previous.content, _markdown: { ...metadata, ...snapshot.markdown } };
          if (mounted.current) setStatus('saving');
          let next: Resume;
          if (guest) {
            next = { ...previous, title, content, updated_at: new Date().toISOString() };
            await guestWorkspace.saveResume(next);
          } else {
            if (!previous.updated_at) throw new Error('缺少版本');
            const result = await resumeApi.updateResume(previous.id, {
              title, content, expectedUpdatedAt: previous.updated_at,
            });
            if (result.code !== 200 || result.data?.id !== previous.id || !result.data.updated_at) {
              throw new Error('保存失败');
            }
            next = result.data;
          }
          saved.current = snapshot;
          baseline.current = next;
          if (mounted.current && useResumeStore.getState().resume?.id === next.id) {
            useResumeStore.getState().setResume(next);
          }
        }
        if (mounted.current) setStatus('saved');
        return true;
      } catch (error) {
        conflict.current = isAxiosError(error) && error.response?.status === 409;
        if (mounted.current) setStatus(conflict.current ? 'conflict' : 'failed');
        return false;
      }
    }
    pending.current = flush().finally(() => { pending.current = null; });
    return pending.current;
  }, [guest, owner]);

  function update(patch: Partial<Draft>) {
    latest.current = { ...latest.current, ...patch };
    setDraft(latest.current);
    if (status === 'conflict') return;
    setStatus('dirty');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(save, 700);
  }

  useEffect(() => {
    mounted.current = true;
    const warn = (event: BeforeUnloadEvent) => {
      if (latest.current === saved.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      mounted.current = false;
      window.clearTimeout(timer.current);
      if (latest.current !== saved.current) void save();
    };
  }, [save]);

  return { draft, status, guest, update, save };
}
