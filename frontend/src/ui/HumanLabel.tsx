import { User } from 'lucide-react';

export function HumanIcon() {
  return <User size={14} strokeWidth={2} aria-hidden />;
}

export function HumanLabel() {
  return (
    <span className="inline-flex items-center gap-2 text-style-caption font-medium text-text-muted">
      <span
        aria-hidden="true"
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center border rounded-control border-border-strong">
        <HumanIcon />
      </span>
      You
    </span>
  );
}
