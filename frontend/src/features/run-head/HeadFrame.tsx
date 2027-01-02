import type { ReactNode } from 'react';
import type { RunTrouble } from '@/domain/runTrouble';
import { StageBar, TroubleNote, type StageBarProps } from '@/ui';

export interface RunProgressProps {
  text: string;
  title?: string;
  stages: StageBarProps | null;
}

function RunProgress({ text, title, stages }: RunProgressProps) {
  return (
    <div role="group" aria-label="Run status" className="flex min-w-0 flex-[1_1_18rem] flex-wrap items-center gap-x-3 gap-y-1">
      <p className="max-w-full flex-none text-style-overline" title={title}>
        {text}
      </p>
      {stages && (
        <div className="min-w-64 flex-[1_1_16rem]">
          <StageBar {...stages} />
        </div>
      )}
    </div>
  );
}

export interface HeadFrameProps {
  title: string;
  level: 1 | 2;
  actions: ReactNode;
  agent?: ReactNode;
  meta: ReactNode;
  progress: RunProgressProps;
  trouble: RunTrouble | null;
  now: string | null;
  note?: ReactNode;
  aside?: ReactNode;
}

export function HeadFrame({ title, level, actions, agent, meta, progress, trouble, now, note, aside }: HeadFrameProps) {
  const Title = level === 1 ? 'h1' : 'h2';
  return (
    <div className="run-head-bar shrink-0 space-y-1.5 border-b border-divider px-3 py-2">
      <div className="run-head-title flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <Title className="run-head-name min-w-0 flex-[1_1_12rem] truncate text-style-label" title={title}>
          {title}
        </Title>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">{actions}</div>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
        {agent && (
          <div role="group" aria-label="Run agent" className="flex min-w-0 items-center gap-1.5 text-style-caption">
            <span className="text-text-secondary">{agent}</span>
          </div>
        )}
        <div className="run-meta mt-0!">{meta}</div>
        <RunProgress {...progress} />
      </div>
      {trouble ? (
        <TroubleNote tone={trouble.tone} label={trouble.tone === 'danger' ? 'Run failure' : 'What the run waits for'}>
          {trouble.text}
        </TroubleNote>
      ) : (
        note ||
        (now !== null && (
          <p title={now} className="run-head-now line-clamp-2 text-style-caption text-text-secondary">
            {now}
          </p>
        ))
      )}
      {aside}
    </div>
  );
}
