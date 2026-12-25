import { useRef, useState, type ReactNode } from 'react';
import { Button, Popover } from '@/ui';

interface RuleRowProps {
  label: string;
  chosen: ReactNode;
  children: ReactNode;
}

export function RuleRow({ label, chosen, children }: RuleRowProps) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <div className="flex items-start gap-3 border-t border-divider py-2">
      <span className="w-14 shrink-0 pt-1 text-style-caption">{label}</span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 pt-0.5">{chosen}</div>
      <Button
        ref={trigger}
        size="sm"
        variant="ghost"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={`Change ${label.toLowerCase()}`}
        onClick={() => setOpen(!open)}>
        Change
      </Button>
      <Popover
        open={open}
        anchor={trigger}
        onClose={() => setOpen(false)}
        align="end"
        role="group"
        aria-label={label}
        className="w-80 space-y-2 p-3">
        {children}
      </Popover>
    </div>
  );
}
