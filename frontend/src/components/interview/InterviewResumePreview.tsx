import UploadedFilePreview from '@/components/preview/UploadedFilePreview';
import ResizableResumePreview from '@/components/editor/ResizableResumePreview';

interface Props {
  resume: any;
  highlightSection?: string;
  pdfPage: number;
  onPageChange: (page: number) => void;
}

export default function InterviewResumePreview({ resume, highlightSection, pdfPage, onPageChange }: Props) {
  if (!resume?.content?.isUploadedFile || !resume.content.fileUrl) {
    return <div className="h-full overflow-hidden p-4"><ResizableResumePreview content={resume?.content || null} highlightSection={highlightSection} className="h-full w-full" /></div>;
  }
  return <UploadedFilePreview resume={resume} page={pdfPage} onPageChange={onPageChange}/>;
}
