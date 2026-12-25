import type { ReactNode } from 'react';

import { cx, focusRing } from '@/ui';
import { obsidianOpenUrl } from './obsidianUrl';
import { useNotesStore } from '@/store/notes';

export interface ObsidianLinkProps {
  file?: string;
  children: ReactNode;
}

export function ObsidianLink({ file, children }: ObsidianLinkProps) {
  const { vaultName } = useNotesStore();
  return (
    <a
      href={obsidianOpenUrl(vaultName, file)}
      className={cx(
        'inline-flex items-center gap-1.5 whitespace-nowrap border rounded-control border-(--token-button-edge) bg-surface-elevated px-3.5 py-1.5 text-style-label text-(--token-button-text) transition-colors hover:bg-hover',
        focusRing,
      )}>
      {children}
      <span aria-hidden="true">↗</span>
    </a>
  );
}
