import type { ReactNode } from 'react';
import { CrewPortrait, cx } from '@/ui';
import { runAgent, runAgentCaption } from '@/domain/runAgents';
import { useOpenAgentCharacter, type AgentOf } from './AgentCharacter';

function CharacterButton({
  run,
  className,
  portrait = false,
  children,
}: {
  run: AgentOf;
  className?: string;
  portrait?: boolean;
  children: ReactNode;
}) {
  const open = useOpenAgentCharacter();
  const { name } = runAgent(run);
  const label = `${name} · ${runAgentCaption(run)}`;
  if (!open) return <span className={className}>{children}</span>;
  return (
    <button
      type="button"
      data-member={name}
      className={cx('text-action', className)}
      aria-label={portrait ? label : undefined}
      title={label}
      onClick={(event) => {
        event.stopPropagation();
        open(run);
      }}>
      {children}
    </button>
  );
}

export function AgentPortrait({ run }: { run: AgentOf }) {
  return (
    <CharacterButton run={run} className="shrink-0" portrait>
      <CrewPortrait member={runAgent(run).name} />
    </CharacterButton>
  );
}

export function AgentName({ run }: { run: AgentOf }) {
  return (
    <CharacterButton run={run} className="font-semibold text-heading">
      {runAgent(run).name}
    </CharacterButton>
  );
}
