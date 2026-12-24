import { createContext, useContext, useState, type ReactNode } from 'react';
import { CrewPortrait, Dialog } from '@/ui';
import { runAgent, runAgentCaption } from '@/domain/runAgents';
import type { Run } from '@/domain/types';
import { useRunsStore } from '@/store/runs';

export type AgentOf = Pick<Run, 'agent' | 'profile' | 'stage' | 'status'>;

const AgentCharacterContext = createContext<((run: AgentOf) => void) | null>(null);

export function useOpenAgentCharacter() {
  return useContext(AgentCharacterContext);
}

function AgentCharacterDialog({ run: opened, onClose }: { run: AgentOf; onClose: () => void }) {
  const { runs } = useRunsStore();
  const { name, bio } = runAgent(opened);
  const assigned = runs.filter((run) => runAgent(run).name === name || run.agent === name);
  return (
    <Dialog open title={`${name} · ${runAgentCaption(opened)}`} onClose={onClose}>
      <div data-member={name} className="space-y-4">
        <div className="flex items-center gap-4">
          <span className="agent-portrait-large">
            <CrewPortrait member={name} />
          </span>
          <blockquote className="min-w-0 flex-1 border-l-(length:--token-line-width-metric) border-(--member) bg-surface-subtle rounded-r-panel px-4 py-2.5 text-style-body">
            {bio}
          </blockquote>
        </div>
        <p className="text-style-overline">Assigned runs</p>
        {assigned.length === 0 ? (
          <p className="text-style-caption">No runs right now.</p>
        ) : (
          <ul className="divide-y divide-divider">
            {assigned.map((run) => (
              <li key={run.id} className="py-2">
                <a href={`#/run/${run.id}`} className="text-action text-style-body" onClick={onClose}>
                  {run.id} · {run.title}
                </a>
                <span className="text-style-caption"> · {run.profile}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

export function AgentCharacterProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<AgentOf | null>(null);
  return (
    <AgentCharacterContext value={setOpen}>
      {children}
      {open ? <AgentCharacterDialog run={open} onClose={() => setOpen(null)} /> : null}
    </AgentCharacterContext>
  );
}
