import { useState } from 'react';
import { lineDiff } from '@/domain/lineDiff';
import { linkedDoc, type DocState, type ProjectDoc } from '@/domain/projectDocs';
import { RecordLink } from '@/features/linked-text/LinkedText';
import { ChangeCounts, ChangedLines } from '@/features/version-compare/ChangedLines';
import { Badge, Button, DocumentSheet, DocumentText, type RenderLink, type StatusTone } from '@/ui';

const STATES: Record<Exclude<DocState, 'same'>, { label: string; tone: StatusTone }> = {
  changed: { label: 'Changed', tone: 'run' },
  new: { label: 'New', tone: 'done' },
  deleted: { label: 'Deleted', tone: 'quiet' },
};

export function DocStateBadge({ state }: { state: DocState }) {
  return state === 'same' ? null : <Badge tone={STATES[state].tone}>{STATES[state].label}</Badge>;
}

interface DocTextProps {
  doc: ProjectDoc;
  docs: readonly ProjectDoc[];
  projectId: string;
  branch: string | null;
}

export function DocText({ doc, docs, projectId, branch }: DocTextProps) {
  const [comparing, setComparing] = useState(false);
  const compares = doc.state === 'deleted' || (doc.state === 'changed' && comparing);
  const lines = lineDiff(doc.before, doc.text);
  const renderLink: RenderLink = (href, children) => {
    const target = linkedDoc(docs, doc.path, href);
    return target ? <RecordLink to={{ page: 'docs', projectId, branch, path: target.path }}>{children}</RecordLink> : undefined;
  };
  return (
    <DocumentSheet
      fileName={doc.path}
      actions={
        <>
          <DocStateBadge state={doc.state} />
          {doc.state === 'changed' ? (
            <Button size="sm" onClick={() => setComparing(!comparing)}>
              {comparing ? 'Show the text' : 'Compare with main'}
            </Button>
          ) : null}
        </>
      }>
      {compares ? (
        <div className="space-y-2 p-4">
          <p className="text-style-caption tabular-nums">
            main to {branch}: <ChangeCounts lines={lines} />
          </p>
          <ChangedLines lines={lines} />
        </div>
      ) : (
        <DocumentText renderLink={renderLink}>{doc.text}</DocumentText>
      )}
    </DocumentSheet>
  );
}
