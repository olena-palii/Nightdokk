import { useEffect } from 'react';

import type { InboxConversion, InboxTarget } from '@/domain/types';
import { Button, Panel } from '@/ui';
import { useInboxStore } from '@/store/inbox';

const TARGETS: Record<InboxTarget, { became: string; open: string }> = {
  task: { became: 'is now a task on the board', open: 'Open board' },
  note: { became: 'is now a note in the folder', open: 'Open note' },
  issue: { became: 'is now an issue in the project', open: 'Open issues' },
  idea: { became: 'is now a design idea in Designs, for', open: 'Open idea' },
};

export function InboxConversionNotice({ onOpen }: { onOpen: (conversion: InboxConversion) => void }) {
  const { lastInboxConversion: conversion, clearInboxConversion, undoInboxIdea } = useInboxStore();

  useEffect(() => clearInboxConversion, [clearInboxConversion]);

  return (
    <Panel
      padding={conversion ? 'sm' : 'none'}
      className={conversion ? 'flex flex-wrap items-center justify-between gap-3 bg-surface-subtle' : 'sr-only'}>
      <p role="status" className="min-w-0 flex-1 basis-64 text-style-body wrap-anywhere">
        {conversion ? (
          <>
            “{conversion.text}” {TARGETS[conversion.target].became} <strong className="font-medium text-heading">{conversion.place}</strong>
            {conversion.images > 0 ? `, with ${String(conversion.images)} ${conversion.images === 1 ? 'picture' : 'pictures'}` : ''}.
          </>
        ) : null}
      </p>
      {conversion ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" onClick={() => onOpen(conversion)}>
            {TARGETS[conversion.target].open}
          </Button>
          {conversion.target === 'idea' ? (
            <Button size="sm" onClick={undoInboxIdea}>
              Undo
            </Button>
          ) : null}
          <Button variant="ghost" size="sm" aria-label="Dismiss message" onClick={clearInboxConversion}>
            Dismiss
          </Button>
        </div>
      ) : null}
    </Panel>
  );
}
