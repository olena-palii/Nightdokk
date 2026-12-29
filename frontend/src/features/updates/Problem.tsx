import type { ReactNode } from 'react';

export function Problem({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="text-style-body whitespace-pre-wrap wrap-anywhere text-danger-text">
      {children}
    </p>
  );
}
