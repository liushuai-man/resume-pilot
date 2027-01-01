import CrudButton from '@/components/common/CrudButton';
import { useState } from 'react';
import { Modal } from '@mantine/core';
import { Eye, FileImage, FileText } from 'lucide-react';
import ResumeActionsMenu from './ResumeActionsMenu';
import UploadedFilePreview, { filePreviewUrl } from '@/components/preview/UploadedFilePreview';
import type { Resume } from '@/types/resume';
import { resumeApi } from '@/api/home.api';
import { notification } from '@/components/common/Notification';
import ConfirmModal from '@/components/common/ConfirmModal';
import { formatDateTime } from '@/utils/format';

interface ImportedResumeProps {
  resume: Resume;
  onDelete?: (id: string) => void;
}

export default function ImportedResume({ resume, onDelete }: ImportedResumeProps) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [page, setPage] = useState(1);
  const isPdf = resume.content.fileType === 'pdf';

  const openPreview = () => {
    setPage(1);
    setPreviewOpen(true);
  };

  const confirmDelete = async () => {
    try {
      const result = await resumeApi.deleteResume(resume.id);
      if (result.code !== 200) throw new Error(result.message);
      notification.success('导入简历已删除');
      onDelete?.(resume.id);
    } catch {
      notification.error('删除失败，请稍后重试');
    } finally {
      setDeleteOpen(false);
    }
  };

  return <>
    <article className="group relative overflow-hidden rounded-[10px] border border-[#C9D2E3] bg-[#F7F8FC] transition duration-200 hover:-translate-y-0.5 hover:border-[#8799BE] hover:shadow-[0_14px_34px_rgba(55,72,112,0.12)]">
      <span aria-hidden="true" className="absolute inset-y-0 left-0 z-20 w-1 bg-[#526A9E]" />
      <button type="button" onClick={openPreview} className="relative block h-[238px] w-full overflow-hidden border-b border-[#D7DDEA] bg-[#E4E9F3] text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#526A9E]">
        <div aria-hidden="true" className="absolute inset-0 opacity-50 [background-image:linear-gradient(rgba(82,106,158,0.07)_1px,transparent_1px),linear-gradient(90deg,rgba(82,106,158,0.07)_1px,transparent_1px)] [background-size:20px_20px]" />
        <div className="absolute inset-x-8 top-7 flex h-[285px] items-start justify-center overflow-hidden rounded-[4px] border border-[#BCC7DC] bg-white shadow-[7px_9px_0_rgba(82,106,158,0.12),0_12px_26px_rgba(48,62,92,0.10)] transition duration-300 group-hover:-translate-y-1 group-hover:rotate-[-0.4deg] motion-reduce:transform-none">
          <img src={filePreviewUrl(resume, 1)} alt={`${resume.title}缩略图`} className="h-full w-full object-contain object-top" />
        </div>
        <span className="absolute left-4 top-3 flex items-center gap-1.5 rounded-full border border-[#AEBBD3] bg-[#F8FAFF]/95 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-[#435B8E] shadow-sm">{isPdf ? <FileText size={12} /> : <FileImage size={12} />}外部文件 · 只读</span>
        <span className="absolute right-3 top-3 rounded-full bg-[#526A9E] px-2.5 py-1 text-[11px] font-medium text-white shadow-sm">查看</span>
      </button>

      <div className="p-4 pl-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-[16px] font-semibold text-[#20283A]">{resume.title}</h2>
            <p className="mt-1 truncate text-xs text-[#73809A]">{resume.content.fileName || `${isPdf ? 'PDF' : '图片'}文件`} · 归档于 {formatDateTime(resume.created_at)}</p>
          </div>
          <ResumeActionsMenu title={resume.title} onPreview={openPreview} onDelete={() => setDeleteOpen(true)}/>
        </div>
        <CrudButton fullWidth mt="sm" type="button" onClick={openPreview}>
          <Eye size={15} />查看原简历
        </CrudButton>
      </div>
    </article>

    <Modal opened={previewOpen} onClose={() => setPreviewOpen(false)} title={resume.title} size="xl" centered>
      <div className="h-[70vh]">
        <UploadedFilePreview resume={resume} page={page} onPageChange={setPage}/>
      </div>
      <p className="mt-3 text-xs text-muted">导入文件仅供查看，不支持编辑</p>
    </Modal>
    <ConfirmModal opened={deleteOpen} onClose={() => setDeleteOpen(false)} title="删除这份导入简历？" message="删除后无法恢复，使用这份简历创建的关联记录可能会受到影响。" onConfirm={() => void confirmDelete()} confirmText="删除简历" type="warning" />
  </>;
}
