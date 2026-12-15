import { Tooltip, type TooltipProps } from '@mantine/core';

export default function AppTooltip({ label, children, disabled }: Pick<TooltipProps, 'label' | 'children' | 'disabled'>) {
  return (
    <Tooltip
      label={<span className="inline-block blur-[0.25px]">{label}</span>}
      disabled={disabled}
      position="right"
      offset={8}
      radius="md"
      events={{ hover: true, focus: true, touch: false }}
      styles={{ tooltip: {
        background: 'var(--tooltip-background)',
        color: 'var(--tooltip-text)',
        backdropFilter: 'blur(6px)',
      } }}
    >
      {children}
    </Tooltip>
  );
}
