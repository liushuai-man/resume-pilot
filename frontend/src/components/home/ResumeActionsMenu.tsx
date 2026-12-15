import type { ReactNode } from 'react';
import { Menu } from '@mantine/core';
import { Eye, MoreHorizontal, Trash2 } from 'lucide-react';

interface Props {
  title: string;
  onPreview: () => void;
  onDelete: () => void;
  children?: ReactNode;
}

export default function ResumeActionsMenu({ title, onPreview, onDelete, children }: Props) {
  return <Menu position="bottom-end" shadow="md" width={176}>
    <Menu.Target>
      <button type="button" aria-label={`${title}更多操作`} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-surface-muted focus-visible:outline-brand">
        <MoreHorizontal size={19}/>
      </button>
    </Menu.Target>
    <Menu.Dropdown>
      <Menu.Item leftSection={<Eye size={15}/>} onClick={onPreview}>预览简历</Menu.Item>
      {children}
      <Menu.Divider/>
      <Menu.Item color="red" leftSection={<Trash2 size={15}/>} onClick={onDelete}>删除简历</Menu.Item>
    </Menu.Dropdown>
  </Menu>;
}
