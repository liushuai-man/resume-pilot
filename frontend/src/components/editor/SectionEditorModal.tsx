import CrudButton from '@/components/common/CrudButton';
import { Drawer } from '@mantine/core';
import { useDocumentStore } from '@/store/useDocumentStore';
import { SectionTitleInput } from './editors/EditorCommon';
import { ProfileEditor } from './editors/ProfileEditor';
import { EducationEditor } from './editors/EducationEditor';
import { ExperienceEditor } from './editors/ExperienceEditor';
import { ProjectEditor } from './editors/ProjectEditor';
import { SkillEditor } from './editors/SkillEditor';
import { CertificationEditor } from './editors/CertificationEditor';
import { ObjectiveEditor } from './editors/ObjectiveEditor';
import { CustomEditor } from './editors/CustomEditor';

const EDITOR_MAP: Record<string, React.FC<any>> = {
  profile: ProfileEditor,
  education: EducationEditor,
  experience: ExperienceEditor,
  project: ProjectEditor,
  skill: SkillEditor,
  certification: CertificationEditor,
  objective: ObjectiveEditor,
  custom: CustomEditor,
};

interface SectionEditorModalProps { isOpen: boolean; onClose: () => void; }

export function SectionEditorModal({ isOpen, onClose }: SectionEditorModalProps) {
  const { document, activeSectionId, updateSectionData, updateSectionTitle, removeSection } = useDocumentStore();
  const section = document?.sections.find((item) => item.id === activeSectionId);
  const EditorComponent = section ? EDITOR_MAP[section.type] : null;
  return <Drawer opened={isOpen && Boolean(section)} onClose={onClose} position="right" size={520} title={`编辑${section?.title || '模块'}`} overlayProps={{ backgroundOpacity: 0.12 }} classNames={{ body: 'resume-field-editor' }}>
    {section && <>
      <p className="mb-5 text-xs leading-6 text-muted">修改即时显示在简历中。完成后可继续编辑其他模块。</p>
      {section.type !== 'profile' && <SectionTitleInput title={section.title} onChange={(title) => updateSectionTitle(section.id, title)}/>}
      {EditorComponent && <EditorComponent sectionId={section.id} data={section.data} onChange={(data: any) => updateSectionData(section.id, data)}/>}
      <div className="sticky bottom-0 mt-5 flex items-center justify-between gap-3 border-t border-border bg-surface py-4">
        {section.type !== 'profile' ? <CrudButton onClick={() => { if (window.confirm(`确定删除「${section.title}」模块吗？`)) { removeSection(section.id); onClose(); } }}>删除此模块</CrudButton> : <span/>}
        <CrudButton onClick={onClose}>完成编辑</CrudButton>
      </div>
    </>}
  </Drawer>;
}
