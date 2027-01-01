import { useState } from 'react';
import { Loader, Menu } from '@mantine/core';
import { Sparkles, WandSparkles } from 'lucide-react';
import { useUserStore } from '@/store/useUserStore';
import { useDocumentStore } from '@/store/useDocumentStore';
import { notification } from '@/components/common/Notification';
import { getApiErrorMessage } from '@/utils/api-error';

interface AIFieldActionsProps {
  sectionId: string;
  fieldPath: string;
  content: string;
  onPolish: (result: string) => void;
  onComplete: (result: string) => void;
}

export function AIFieldActions({
  sectionId,
  fieldPath,
  content,
  onPolish,
  onComplete,
}: AIFieldActionsProps) {
  const { isLoggedIn } = useUserStore();
  const { polishField, completeField, aiLoading } = useDocumentStore();
  const [showMenu, setShowMenu] = useState(false);

  const polishKey = `polish-${sectionId}-${fieldPath}`;
  const completeKey = `complete-${sectionId}-${fieldPath}`;
  const isPolishing = aiLoading[polishKey];
  const isCompleting = aiLoading[completeKey];

  const handlePolish = async () => {
    if (!content || isPolishing) return;
    setShowMenu(false);
    if (!isLoggedIn) { notification.info('登录并连接 AI 模型后即可使用润色和补全。'); return; }
    try {
      const result = await polishField(sectionId, fieldPath, content);
      onPolish(result);
    } catch (err) {
      console.error('AI润色失败:', err);
      notification.error(getApiErrorMessage(err, 'AI 润色失败，请稍后重试'));
    }
  };

  const handleComplete = async () => {
    if (isCompleting) return;
    setShowMenu(false);
    if (!isLoggedIn) { notification.info('登录并连接 AI 模型后即可使用润色和补全。'); return; }
    try {
      const result = await completeField(sectionId, fieldPath, content);
      onComplete(result);
    } catch (err) {
      console.error('AI补全失败:', err);
      notification.error(getApiErrorMessage(err, 'AI 补全失败，请稍后重试'));
    }
  };

  return <Menu opened={showMenu} onChange={setShowMenu} position="bottom-end" shadow="md" withinPortal>
    <Menu.Target><button type="button" aria-label="AI 辅助编辑" disabled={isPolishing || isCompleting} className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-2 py-1 text-xs text-muted hover:bg-surface-muted hover:text-ink disabled:opacity-50">{isPolishing || isCompleting ? <Loader size={12}/> : <Sparkles size={12}/>}AI</button></Menu.Target>
    <Menu.Dropdown><Menu.Item leftSection={<Sparkles size={14}/>} disabled={!content || isPolishing} onClick={handlePolish}>AI 润色</Menu.Item><Menu.Item leftSection={<WandSparkles size={14}/>} disabled={isCompleting} onClick={handleComplete}>AI 补全</Menu.Item></Menu.Dropdown>
  </Menu>;
}
