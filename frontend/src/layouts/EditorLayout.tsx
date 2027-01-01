import AppTooltip from '@/components/common/AppTooltip';
import { useEffect, useRef, useState } from 'react';
import { ActionIcon } from '@mantine/core';
import { PanelLeftClose, PanelRightClose, PanelLeftOpen, PanelRightOpen } from 'lucide-react';

const LEFT_MIN_WIDTH = 240;
const LEFT_MAX_WIDTH = 480;
const RIGHT_MIN_WIDTH = 320;
const RIGHT_MAX_WIDTH = 680;
const PREVIEW_MIN_WIDTH = 420;

type ResizeSide = 'left' | 'right' | null;

interface EditorLayoutProps { children: React.ReactNode; leftPanel: React.ReactNode; rightPanel?: React.ReactNode; toolbar: React.ReactNode; }

const clamp = (value: number, minimum: number, maximum: number) => Math.min(maximum, Math.max(minimum, value));

export default function EditorLayout({ children, leftPanel, rightPanel, toolbar }: EditorLayoutProps) {
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width: 1023px)').matches);
  const [leftCollapsed, setLeftCollapsed] = useState(compact);
  const [rightCollapsed, setRightCollapsed] = useState(compact);
  const [leftWidth, setLeftWidth] = useState(320);
  const [rightWidth, setRightWidth] = useState(440);
  const [resizing, setResizing] = useState<ResizeSide>(null);
  const layoutRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 1023px)');
    const update = () => {
      setCompact(media.matches);
      setLeftCollapsed(media.matches);
      setRightCollapsed(media.matches);
    };
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (!resizing) return;
    const resize = (event: MouseEvent) => {
      const bounds = layoutRef.current?.getBoundingClientRect();
      if (!bounds) return;
      if (resizing === 'left') {
        const available = bounds.width - (rightCollapsed ? 0 : rightWidth) - PREVIEW_MIN_WIDTH;
        const maximum = Math.max(LEFT_MIN_WIDTH, Math.min(LEFT_MAX_WIDTH, available));
        setLeftWidth(clamp(event.clientX - bounds.left, LEFT_MIN_WIDTH, maximum));
      } else {
        const available = bounds.width - (leftCollapsed ? 0 : leftWidth) - PREVIEW_MIN_WIDTH;
        const maximum = Math.max(RIGHT_MIN_WIDTH, Math.min(RIGHT_MAX_WIDTH, available));
        setRightWidth(clamp(bounds.right - event.clientX, RIGHT_MIN_WIDTH, maximum));
      }
    };
    const stop = () => setResizing(null);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', resize);
    window.addEventListener('mouseup', stop);
    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', resize);
      window.removeEventListener('mouseup', stop);
    };
  }, [leftCollapsed, leftWidth, resizing, rightCollapsed, rightWidth]);

  const panelButtonClass = 'absolute top-2 z-40 border border-border bg-surface text-muted shadow-sm hover:bg-surface-muted hover:text-brand';
  const transitionClass = resizing ? '' : 'transition-[width,opacity] duration-300 ease-out motion-reduce:transition-none';

  return <div className="manual-editor flex h-full flex-col overflow-hidden bg-canvas">
    <header className="flex min-h-12 shrink-0 items-center border-b border-border bg-surface px-3 py-2 sm:px-4">{toolbar}</header>
    <div ref={layoutRef} className="relative flex min-w-0 flex-1 overflow-hidden">
      {leftCollapsed && <AppTooltip label="展开编辑区"><ActionIcon variant="outline" color="teal" radius="md" aria-label="展开编辑区" onClick={() => setLeftCollapsed(false)} className={`${panelButtonClass} left-2 !top-14`}><PanelLeftOpen size={16} /></ActionIcon></AppTooltip>}
      {rightPanel && rightCollapsed && <AppTooltip label="展开 优化建议"><ActionIcon variant="outline" color="teal" radius="md" aria-label="展开 优化建议" onClick={() => setRightCollapsed(false)} className={`${panelButtonClass} right-2 !top-14`}><PanelRightOpen size={16} /></ActionIcon></AppTooltip>}

      <aside aria-hidden={leftCollapsed} style={{ visibility: leftCollapsed ? 'hidden' : 'visible', width: leftCollapsed ? 0 : compact ? Math.min(leftWidth, 320) : leftWidth }} className={`${compact ? 'absolute inset-y-0 left-0 z-50' : 'relative'} shrink-0 overflow-hidden border-r border-border bg-surface ${transitionClass} ${leftCollapsed ? 'border-r-0 opacity-0' : 'opacity-100'}`}>
        {!leftCollapsed && <AppTooltip label="收起编辑区"><ActionIcon variant="outline" color="teal" radius="md" aria-label="收起编辑区" onClick={() => setLeftCollapsed(true)} className={`${panelButtonClass} left-2`}><PanelLeftClose size={16} /></ActionIcon></AppTooltip>}
        <div style={{ width: compact ? Math.min(leftWidth, 320) : leftWidth }} className="h-full overflow-y-auto">{leftPanel}</div>
      </aside>
      {!leftCollapsed && <div role="separator" aria-label="调整编辑区宽度" onMouseDown={() => setResizing('left')} className={`group relative z-30 w-1 shrink-0 cursor-col-resize bg-border hover:bg-[#176B52] ${resizing === 'left' ? 'bg-[#176B52]' : ''}`}><span className="absolute left-1/2 top-1/2 h-12 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full group-hover:bg-[#176B52]/15" /></div>}

      <main className="flex min-w-0 flex-1 flex-col bg-canvas">
        <div className="min-h-0 flex-1 overflow-y-auto p-4"><div className="mx-auto w-full max-w-[900px]">{children}</div></div>
      </main>

      {rightPanel && !rightCollapsed && <div role="separator" aria-label="调整 优化建议宽度" onMouseDown={() => setResizing('right')} className={`group relative z-30 w-1 shrink-0 cursor-col-resize bg-border hover:bg-[#176B52] ${resizing === 'right' ? 'bg-[#176B52]' : ''}`}><span className="absolute left-1/2 top-1/2 h-12 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full group-hover:bg-[#176B52]/15" /></div>}
      {rightPanel && <aside aria-hidden={rightCollapsed} style={{ visibility: rightCollapsed ? 'hidden' : 'visible', width: rightCollapsed ? 0 : compact ? Math.min(rightWidth, 320) : rightWidth }} className={`${compact ? 'absolute inset-y-0 right-0 z-50' : 'relative'} shrink-0 overflow-hidden border-l border-border bg-surface ${transitionClass} ${rightCollapsed ? 'border-l-0 opacity-0' : 'opacity-100'}`}>
        {!rightCollapsed && <AppTooltip label="收起 优化建议"><ActionIcon variant="outline" color="teal" radius="md" aria-label="收起 优化建议" onClick={() => setRightCollapsed(true)} className={`${panelButtonClass} right-2`}><PanelRightClose size={16} /></ActionIcon></AppTooltip>}
        <div style={{ width: compact ? Math.min(rightWidth, 320) : rightWidth }} className="h-full overflow-y-auto">{rightPanel}</div>
      </aside>}
    </div>
  </div>;
}
