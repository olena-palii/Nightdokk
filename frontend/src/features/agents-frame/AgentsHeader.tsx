import { Plus } from 'lucide-react';
import { SetupButton } from '@/features/agent-setup/SetupButton';
import { Button, Input, PageHeader } from '@/ui';

export interface AgentsHeaderProps {
  onOpenSetup?: () => void;
  onCreate?: () => void;
  runOpen: boolean;
  query: string;
  onQuery: (query: string) => void;
}

export function AgentsHeader({ onOpenSetup, onCreate, runOpen, query, onQuery }: AgentsHeaderProps) {
  return (
    <PageHeader
      title="Agents"
      actionsClassName={runOpen ? 'max-sm:hidden flex-nowrap' : 'min-[400px]:flex-nowrap'}
      actions={
        <>
          {onOpenSetup && <SetupButton onClick={onOpenSetup} />}
          {onCreate && (
            <Button variant="primary" size="sm" aria-haspopup="dialog" onClick={onCreate}>
              <Plus size={14} aria-hidden="true" /> Create new
            </Button>
          )}
          <Input
            type="search"
            className="w-60 max-w-full min-w-0 shrink"
            aria-label="Filter runs"
            placeholder="Search runs or branches…"
            value={query}
            onChange={(event) => onQuery(event.target.value)}
          />
        </>
      }
    />
  );
}
