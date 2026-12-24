import { CheckCircle2, Circle } from 'lucide-react';
import { useState } from 'react';
import type { ChangeGroup, FileChange, Run } from '@/domain/types';
import { Badge, Button, Panel } from '@/ui';
import { analyzeChangeRisks, buildAutoChangeDiagram } from './analyzeRisks';
import { ChangeDiagramCard } from './ChangeDiagramCard';

export function ChangeRiskBanner({ files }: { files: readonly FileChange[] }) {
  if (files.length === 0) return null;
  const { areas, flags } = analyzeChangeRisks(files);
  return (
    <Panel padding="sm" className="space-y-2 bg-surface-subtle">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-style-overline">Blast radius & risk</span>
        <span className="text-style-caption tabular-nums">
          {areas.length} {areas.length === 1 ? 'layer' : 'layers'} · {files.length} {files.length === 1 ? 'file' : 'files'}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {flags.length === 0 ? (
          <Badge tone="done">Isolated change · no critical layers touched</Badge>
        ) : (
          flags.map((flag) => (
            <Badge key={flag.id} tone={flag.tone}>
              {flag.label} ({flag.files.length})
            </Badge>
          ))
        )}
      </div>
    </Panel>
  );
}

export function ChangeDiagram({ run, files }: { run: Run; files: readonly FileChange[] }) {
  const autoCode = run.changeDiagram ? null : buildAutoChangeDiagram(files);
  const spec =
    run.changeDiagram ??
    (autoCode
      ? {
          title: 'Changed areas overview',
          caption: 'Auto-generated from modified files.',
          code: autoCode,
        }
      : null);
  if (!spec) return null;
  return <ChangeDiagramCard spec={spec} />;
}

const KIND_TONE = {
  implementation: 'done',
  refactor: 'attention',
  tests: 'quiet',
  cleanup: 'quiet',
} as const;

function ChangeSectionItem({ group, index }: { group: ChangeGroup; index: number }) {
  const [reviewed, setReviewed] = useState(false);
  return (
    <details open className="border rounded-panel border-border bg-surface-elevated">
      <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-style-code text-text-muted">#{index + 1}</span>
          {group.kind ? <Badge tone={KIND_TONE[group.kind]}>{group.kind}</Badge> : null}
          <span className="text-style-label text-heading">{group.summary}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-style-caption tabular-nums">
            {reviewed ? group.files.length : 0}/{group.files.length} files
          </span>
          <Button
            size="sm"
            variant={reviewed ? 'primary' : 'secondary'}
            onClick={(event) => {
              event.preventDefault();
              setReviewed((prev) => !prev);
            }}>
            {reviewed ? <CheckCircle2 size={14} aria-hidden /> : <Circle size={14} aria-hidden />}
            {reviewed ? 'Reviewed' : 'Mark reviewed'}
          </Button>
        </div>
      </summary>
      <div className="space-y-3 border-t border-divider px-3 py-3">
        {group.description ? <p className="text-style-body text-text-secondary">{group.description}</p> : null}
        {group.diagram ? <ChangeDiagramCard spec={group.diagram} /> : null}
        <ul className="space-y-1 pl-4 text-style-code text-text-muted">
          {group.files.map((path) => (
            <li key={path}>{path}</li>
          ))}
        </ul>
      </div>
    </details>
  );
}

export function ChangeGroups({ groups }: { groups: readonly ChangeGroup[] | undefined }) {
  if (!groups || groups.length === 0) return null;
  return (
    <section aria-label="Change sections" className="space-y-3">
      <h3 className="text-style-overline">Change sections ({groups.length})</h3>
      <div className="space-y-3">
        {groups.map((group, index) => (
          <ChangeSectionItem key={group.summary} group={group} index={index} />
        ))}
      </div>
    </section>
  );
}
