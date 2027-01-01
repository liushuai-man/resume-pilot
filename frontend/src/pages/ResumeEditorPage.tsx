import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import EditorLayout from '@/layouts/EditorLayout';
import { MarkdownEditor } from '@/components/editor/MarkdownEditor';
import EditorToolbar from '@/components/editor/EditorHeaderToolbar';
import { SectionList } from '@/components/editor/SectionList';
import { SectionEditorModal } from '@/components/editor/SectionEditorModal';
import { DocumentPreview } from '@/components/preview/DocumentPreview';
import { TemplateSettings } from '@/components/editor/TemplateSettings';
import ResumeOptimizationPanel from '@/components/editor/ResumeOptimizationPanel';
import JobMatchOptimizationPanel from '@/components/editor/JobMatchOptimizationPanel';
import AtsOptimizationPanel from '@/components/editor/AtsOptimizationPanel';
import { downloadPdf } from '@/utils/downloadPdf';
import { notification } from '@/components/common/Notification';
import { useResumeStore } from '@/store/useResumeStore';
import { useDocumentStore } from '@/store/useDocumentStore';
import { contentToDocument } from '@/utils/resume-migration';
import { resumeApi } from '@/api/home.api';
import { guestWorkspace } from '@/services/guest-workspace';
import { useAutoSave } from '@/hooks/useAutoSave';
import type { Resume } from '@/types/resume';
import { useUserStore } from '@/store/useUserStore';

export default function ResumeEditorPage() {
  const { id: resumeId } = useParams<{ id: string }>();
  const owner = useUserStore((state) => state.isGuest ? 'guest' : state.user?.id);
  return <EditorSession key={owner + ':' + resumeId} resumeId={resumeId || ''} />;
}

function EditorSession({ resumeId }: { resumeId: string }) {
  const isGuest = useUserStore((state) => state.isGuest);
  const [searchParams] = useSearchParams();
  const { resume, template, loadResume, initStore } =
    useResumeStore();
  const {
    document,
    loadDocument,
    isSaving,
    lastSaved,
    setLastSaved,
    setActiveSection,
    updateTitle,
    reset,
  } = useDocumentStore();
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [showTemplateSettings, setShowTemplateSettings] = useState(false);
  const [editorModalOpen, setEditorModalOpen] = useState(false);
  const optimizationAnalysisId = searchParams.get('analysisId');
  const optimizationIssueIndex = Number(searchParams.get('qualityIssue'));
  const showOptimization = Boolean(optimizationAnalysisId) && Number.isInteger(optimizationIssueIndex) && optimizationIssueIndex >= 0;
  const matchJobId = searchParams.get('matchJobId');
  const matchAnalysisId = searchParams.get('matchAnalysisId');
  const matchRequirementIndex = Number(searchParams.get('matchRequirement'));
  const showMatchOptimization = Boolean(matchJobId && matchAnalysisId) && Number.isInteger(matchRequirementIndex) && matchRequirementIndex >= 0;
  const atsIssueId = searchParams.get('atsIssue');

  const { saveNow, markSaved } = useAutoSave(resumeId);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function open() {
      const local = useDocumentStore.getState().document;
      if (isGuest && !resumeId.startsWith('guest-')) return setStatus('failed');
      if (isGuest && local?.id === resumeId && !local.markdown) {
        setStatus('ready');
        return;
      }
      reset();
      useResumeStore.getState().reset();
      initStore();
      if (isGuest) {
        const draft = (await guestWorkspace.listResumes()).find(item => item.id === resumeId);
        if (signal.aborted) return;
        if (draft) useResumeStore.getState().setResume(draft);
      } else {
        await loadResume(resumeId, signal);
      }
      if (signal.aborted) return;
      const { resume: current, template: currentTemplate } = useResumeStore.getState();
      if (!current || current.id !== resumeId) return setStatus('failed');
      const doc = contentToDocument(current.content, currentTemplate?.style_config || null,
        currentTemplate?.style_config?.layout || current.template_id || 'classic');
      doc.id = current.id;
      doc.title = current.title;
      markSaved(doc, current.updated_at);
      loadDocument(doc);
      setStatus('ready');
    }
    void open().catch(() => { if (!signal.aborted) setStatus('failed'); });
    return () => controller.abort();
  }, [resumeId, loadResume, initStore, reset, isGuest, loadDocument, markSaved]);

  useEffect(() => {
    if (!isGuest || !document || document.markdown) return;
    const updatedAt = document.updatedAt ? new Date(document.updatedAt).getTime() : Date.now();
    const savedAt = lastSaved ? new Date(lastSaved).getTime() : 0;
    if (!isSaving && savedAt >= updatedAt) return;
    const warnAboutLocalDraft = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnAboutLocalDraft);
    return () => window.removeEventListener('beforeunload', warnAboutLocalDraft);
  }, [isGuest, document, isSaving, lastSaved]);

  useEffect(() => {
    const requestedSection = searchParams.get('section');
    if (!document || !requestedSection) return;
    const typeMap: Record<string, string> = {
      basic: 'profile',
      skills: 'skill',
      projects: 'project',
    };
    const sectionType = typeMap[requestedSection] || requestedSection;
    const section = document.sections.find((item) => item.type === sectionType);
    if (!section) return;
    setActiveSection(section.id);
    setEditorModalOpen(true);
  }, [document, searchParams, setActiveSection]);

  const handleSectionClick = (sectionId: string) => {
    setActiveSection(sectionId);
    setEditorModalOpen(true);
  };

  const handleSave = async () => {
    if (isSaving) return;
    if (await saveNow()) {
      if (isGuest) notification.info('草稿已缓存到当前浏览器，登录后才能云端保存');
      else notification.success('简历保存成功');
    }
  };

  const handleExport = async () => {
    if (!resumeId) return;
    if (isGuest) {
      notification.info('将打开浏览器打印，可选择“另存为 PDF”');
      window.print();
      return;
    }
    try {
      notification.info('正在生成 PDF 简历…');
      const pdf = await resumeApi.exportResumePdf(resumeId);
      downloadPdf(pdf, document?.title || resume?.title || '简历');
      notification.success('PDF 简历导出成功');
    } catch {
      notification.error('PDF 导出失败');
    }
  };

  const handleTitleChange = (title: string) => {
    updateTitle(title.trim() || '未命名简历');
  };

  const handleOptimizedResume = (updatedResume: Resume) => {
    if (updatedResume.id !== resumeId || useDocumentStore.getState().document?.id !== resumeId) return;
    useResumeStore.getState().setResume(updatedResume);
    const updatedDocument = contentToDocument(
      updatedResume.content,
      template?.style_config || null,
      template?.style_config?.layout || updatedResume.template_id || 'classic'
    );
    updatedDocument.id = updatedResume.id;
    updatedDocument.title = updatedResume.title;
    markSaved(updatedDocument, updatedResume.updated_at);
    loadDocument(updatedDocument);
    setLastSaved(new Date());
  };

  const formatLastSaved = (date: Date | null | string) => {
    if (!date) return '';
    const lastSavedDate = typeof date === 'string' ? new Date(date) : date;
    const now = new Date();
    const diff = now.getTime() - lastSavedDate.getTime();
    const minutes = Math.floor(diff / 60000);
    if (minutes < 1) return '刚刚';
    if (minutes < 60) return `${minutes}分钟前`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}小时前`;
    return lastSavedDate.toLocaleDateString();
  };

  if (status === 'failed') return <p>简历加载失败，请返回列表重试。</p>;
  if (status !== 'ready' || document?.id !== resumeId) return <p>正在加载简历…</p>;
  if (document.markdown && 'source' in document.markdown && resume?.id === resumeId) {
    return <MarkdownEditor resume={resume} initial={document.markdown} base={document} />;
  }
  if (document.markdown) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex items-center gap-4 border-b p-3 print:hidden">
          <Link to="/resumes">返回我的简历</Link>
          <span className="min-w-0 truncate">{document.title} · 只读预览</span>
        </div>
        <div className="min-h-0 flex-1 overflow-auto"><DocumentPreview document={document} /></div>
      </div>
    );
  }

  const leftPanelContent = (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* 选项卡头部 */}
      <div
        style={{
          display: 'flex',
          borderBottom: '1px solid rgb(var(--color-border))',
          backgroundColor: 'rgb(var(--color-canvas))',
          paddingLeft: '44px',
        }}
      >
        <button
          onClick={() => setShowTemplateSettings(false)}
          style={{
            flex: 1,
            padding: '12px 8px',
            border: 'none',
            backgroundColor: 'transparent',
            fontSize: '13px',
            fontWeight: !showTemplateSettings ? 600 : 400,
            color: !showTemplateSettings ? 'rgb(var(--color-ink))' : 'rgb(var(--color-muted))',
            cursor: 'pointer',
            borderBottom: !showTemplateSettings
              ? '2px solid rgb(var(--color-ink))'
              : '2px solid transparent',
            marginBottom: '-1px',
            transition: 'all 0.15s',
          }}
        >
          内容模块
        </button>
        <button
          onClick={() => setShowTemplateSettings(true)}
          style={{
            flex: 1,
            padding: '12px 8px',
            border: 'none',
            backgroundColor: 'transparent',
            fontSize: '13px',
            fontWeight: showTemplateSettings ? 600 : 400,
            color: showTemplateSettings ? 'rgb(var(--color-ink))' : 'rgb(var(--color-muted))',
            cursor: 'pointer',
            borderBottom: showTemplateSettings
              ? '2px solid rgb(var(--color-ink))'
              : '2px solid transparent',
            marginBottom: '-1px',
            transition: 'all 0.15s',
          }}
        >
          模板设置
        </button>
      </div>

      {/* 选项卡内容 */}
      <div style={{ flex: 1, overflow: 'hidden', display: 'flex' }}>
        {showTemplateSettings ? (
          <TemplateSettings />
        ) : (
          <SectionList onSectionClick={handleSectionClick} />
        )}
      </div>
    </div>
  );

  return (
    <>
      <EditorLayout
        toolbar={
          <EditorToolbar
            title={document?.title || resume?.title || '新建简历'}
            onSave={handleSave}
            onExport={handleExport}
            lastModified={formatLastSaved(lastSaved)}
            isSaving={isSaving}
            onTitleChange={handleTitleChange}
            isGuest={isGuest}
          />
        }
        leftPanel={leftPanelContent}
        rightPanel={
          atsIssueId && resumeId
            ? <AtsOptimizationPanel resumeId={resumeId} issueId={atsIssueId} onResumeChanged={handleOptimizedResume} />
            : showMatchOptimization && resumeId && matchJobId && matchAnalysisId
            ? <JobMatchOptimizationPanel jobId={matchJobId} resumeId={resumeId} analysisId={matchAnalysisId} requirementIndex={matchRequirementIndex} onResumeChanged={handleOptimizedResume} />
            : showOptimization && resumeId && optimizationAnalysisId
            ? <ResumeOptimizationPanel resumeId={resumeId} analysisId={optimizationAnalysisId} issueIndex={optimizationIssueIndex} onResumeChanged={handleOptimizedResume} />
            : undefined
        }
      >
        <DocumentPreview />
      </EditorLayout>

      <SectionEditorModal
        isOpen={editorModalOpen}
        onClose={() => setEditorModalOpen(false)}
      />
    </>
  );
}
