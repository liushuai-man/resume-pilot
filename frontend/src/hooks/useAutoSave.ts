import { isAxiosError } from 'axios';
import { useEffect, useRef, useCallback } from 'react';
import { useDocumentStore } from '@/store/useDocumentStore';
import { documentToContent } from '@/utils/resume-migration';
import { resumeApi } from '@/api/home.api';
import { useUserStore } from '@/store/useUserStore';
import { guestWorkspace } from '@/services/guest-workspace';
import { useResumeStore } from '@/store/useResumeStore';
import { notification } from '@/components/common/Notification';

type Document = NonNullable<ReturnType<typeof useDocumentStore.getState>['document']>;

export function useAutoSave(resumeId: string) {
  const isGuest = useUserStore((state) => state.isGuest);
  const { document, isSaving, lastSaved, setSaving, setLastSaved } =
    useDocumentStore();
  const baseline = useRef<{ snapshot: string; version?: string } | null>(null);
  const failed = useRef<Document | null>(null);
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  const markSaved = useCallback((doc: Document, version?: string) => {
    failed.current = null;
    baseline.current = { snapshot: JSON.stringify(doc), version };
  }, []);

  const save = useCallback(async () => {
    const state = useDocumentStore.getState();
    if (!active.current || !document || document.markdown || document.id !== resumeId ||
        state.document !== document || state.isSaving) return false;
    const previous = baseline.current;
    if (!isGuest && !previous?.version) {
      notification.error('缺少简历版本，请刷新后再保存');
      return false;
    }
    if (JSON.stringify(document) === previous?.snapshot) return true;
    setSaving(true);
    try {
      if (isGuest) {
        const existing = useResumeStore.getState().resume;
        const timestamp = new Date().toISOString();
        await guestWorkspace.saveResume({
          id: document.id || resumeId,
          user_id: 'guest',
          template_id: existing?.template_id || document.layout.template || 'classic-blue',
          title: document.title,
          content: documentToContent(document),
          created_at: existing?.created_at || timestamp,
          updated_at: timestamp,
          is_deleted: false,
        });
        if (!active.current) return false;
        markSaved(document);
        setLastSaved(new Date());
        return true;
      }
      const content = documentToContent(document);
      const response = await resumeApi.updateResume(resumeId, {
        expectedUpdatedAt: previous?.version,
        title: document.title,
        content: content as any,
      });
      if (!active.current || previous !== baseline.current) return false;
      if (response.code !== 200 || !response.data) throw new Error('SAVE_FAILED');
      markSaved(document, response.data.updated_at);
      useResumeStore.getState().setResume(response.data);
      setLastSaved(new Date());
      return true;
    } catch (err) {
      failed.current = document;
      if (active.current) notification.error(isAxiosError(err) && err.response?.status === 409
        ? '简历已在别处更新。请先复制本页修改，再刷新核对。'
        : '保存失败，请稍后重试');
      return false;
    } finally {
      if (active.current) setSaving(false);
    }
  }, [document, resumeId, isGuest, setSaving, setLastSaved, markSaved]);

  useEffect(() => {
    if (!document || document.markdown || isSaving || failed.current === document || document.id !== resumeId) return;
    if (baseline.current?.snapshot === JSON.stringify(document)) return;
    const timeout = setTimeout(() => { void save(); }, 2000);
    return () => clearTimeout(timeout);
  }, [document, resumeId, isSaving, save]);

  return { isSaving, lastSaved, saveNow: save, markSaved };
}
