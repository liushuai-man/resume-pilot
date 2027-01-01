import { forwardRef } from 'react';
import { Button, type ButtonProps, type ElementProps } from '@mantine/core';

type Props = Omit<ButtonProps, 'color' | 'variant'> &
  ElementProps<'button', keyof ButtonProps> & { iconOnly?: boolean };

const CrudButton = forwardRef<HTMLButtonElement, Props>(function CrudButton({ iconOnly, children, ...props }, ref) {
  return (
    <Button ref={ref} type="button" size="compact-sm" radius="md" h={34} px={iconOnly ? 0 : 12}
      w={iconOnly ? 34 : undefined} {...props} variant="filled" color="var(--crud-color)"
      styles={{ label: { gap: 6 } }} autoContrast={false}>
      {children}
    </Button>
  );
});

export default CrudButton;
