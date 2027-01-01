import { Button } from '@/ui';

export interface DetailActionsProps {
  name: 'run' | 'session';
  onOpenFullPage: () => void;
  onClose: () => void;
}

export function DetailActions({ name, onOpenFullPage, onClose }: DetailActionsProps) {
  return (
    <>
      <Button variant="secondary" size="sm" className="no-split:hidden" onClick={onOpenFullPage}>
        Full view
      </Button>
      <Button variant="ghost" size="sm" onClick={onClose} aria-label={`Close ${name} details`}>
        Close
      </Button>
    </>
  );
}
