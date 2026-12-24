import { TriangleAlert, Check, LoaderCircle } from 'lucide-react';
import { projectPath, type ProjectClone } from '@/domain/newProject';
import { Badge, Button, CodeTag } from '@/ui';

export interface ProjectCloneRowProps {
  clone: ProjectClone;
  onRetry: () => void;
  onRemove: () => void;
}

function CloneStatus({ clone }: { clone: ProjectClone }) {
  switch (clone.state.status) {
    case 'cloning':
      return (
        <Badge tone="run">
          <LoaderCircle aria-hidden="true" className="size-3 animate-spin motion-reduce:animate-none" />
          Cloning
        </Badge>
      );
    case 'ready':
      return (
        <Badge tone="done">
          <Check aria-hidden="true" className="size-3" />
          Ready
        </Badge>
      );
    case 'failed':
      return (
        <Badge tone="danger">
          <TriangleAlert aria-hidden="true" className="size-3" />
          Clone failed
        </Badge>
      );
  }
}

export function ProjectCloneRow({ clone, onRetry, onRemove }: ProjectCloneRowProps) {
  const { state } = clone;
  return (
    <li
      aria-label={`${clone.folder} clone`}
      aria-busy={state.status === 'cloning'}
      className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-style-subheading truncate">{clone.folder}</span>
          <CodeTag>{clone.key}</CodeTag>
          <CloneStatus clone={clone} />
        </div>
        <div className="text-style-code text-text-muted [overflow-wrap:anywhere]">{clone.remote}</div>
        <p className="text-style-caption" role={state.status === 'failed' ? 'alert' : 'status'}>
          {state.status === 'cloning' && <>Cloning into {projectPath(clone.folder)}…</>}
          {state.status === 'ready' && <>Cloned into {projectPath(clone.folder)}. It is in the list of projects.</>}
          {state.status === 'failed' && <span className="text-danger-text">{state.message}</span>}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {state.status === 'failed' && (
          <Button size="sm" variant="secondary" onClick={onRetry}>
            Try again
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={onRemove}>
          {state.status === 'ready' ? 'Dismiss' : state.status === 'cloning' ? 'Cancel' : 'Remove'}
        </Button>
      </div>
    </li>
  );
}
