import { Download, FileText, Maximize2 } from 'lucide-react';
import { useState } from 'react';
import { NO_REASON } from '@/domain/proofs';
import type { Run, RunArtifact } from '@/domain/types';
import { planMarkdown } from '@/domain/planning';
import { PlanDocument } from '@/features/run-artifacts/PlanDocument';
import { Dialog, Panel } from '@/ui';

function Screenshot({ run }: { run: Run }) {
  const title = run.branch;
  const rows = run.review.criteria.length
    ? run.review.criteria.map(({ text, proof }) => ({ text, met: !!proof }))
    : run.steps.map((step) => ({ text: step.label, met: step.state === 'done' }));
  return (
    <svg role="img" aria-label={title} viewBox="0 0 480 164" className="w-full bg-surface-subtle rounded-panel">
      <rect width="480" height="24" className="fill-border" />
      {[12, 24, 36].map((x) => (
        <circle key={x} cx={x} cy="12" r="3" className="fill-text-muted" />
      ))}
      <text x="240" y="16" fontSize="11" textAnchor="middle" className="fill-text-secondary">
        Nightdokk / Review
      </text>
      <text x="18" y="51" fontWeight="600" fontSize="15" className="fill-heading">
        {title}
      </text>
      {rows.slice(0, 3).map((row, i) => (
        <g key={row.text} transform={`translate(18 ${String(76 + i * 31)})`}>
          <circle r="4" className={row.met ? 'fill-success' : 'fill-attention'} />
          <text x="13" y="4" fontSize="12" className="fill-text">
            {row.text.slice(0, 68)}
          </text>
        </g>
      ))}
    </svg>
  );
}

function criteriaLines(run: Run): string[] {
  return run.review.criteria.map(({ text, proof, why }) => `[${proof ? 'x' : ' '}] ${text} — ${proof?.claim ?? why ?? NO_REASON}`);
}

function documentMarkdown(run: Run, document: RunArtifact | undefined): string {
  if (document?.kind === 'plan') return planMarkdown(document);
  const path = run.files[0]?.path;
  return [
    `# ${run.title}`,
    '',
    run.review.summary,
    '',
    ...criteriaLines(run).map((line) => '- ' + line),
    path ? `\n[${path}](${path})` : '',
  ].join('\n');
}

function ArtifactPreview({
  run,
  preview,
  onClose,
  onChanges,
}: {
  run: Run;
  preview: RunArtifact;
  onClose: () => void;
  onChanges: () => void;
}) {
  const path = run.files[0]?.path;
  return (
    <Dialog open title={preview.name} onClose={onClose}>
      {preview.kind === 'plan' ? (
        <div className="max-h-[65vh] overflow-auto">
          <PlanDocument plan={preview} />
        </div>
      ) : preview.kind === 'screenshot' ? (
        <Screenshot run={run} />
      ) : (
        <div className="max-h-[65vh] space-y-3 overflow-auto text-style-body">
          <h3 className="text-style-heading">{run.title}</h3>
          <p>{run.review.summary}</p>
          <ul className="list-disc space-y-1 pl-5">
            {criteriaLines(run).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {path && (
            <button
              type="button"
              className="cursor-pointer break-all text-style-code underline"
              onClick={() => {
                onClose();
                onChanges();
              }}>
              {path}
            </button>
          )}
        </div>
      )}
    </Dialog>
  );
}

export function ChatArtifacts({ run, onChanges }: { run: Run; onChanges: () => void }) {
  const [preview, setPreview] = useState<RunArtifact | null>(null);
  const document = run.artifacts.find((file) => file.kind === 'report') ?? run.artifacts.find((file) => file.kind === 'plan');
  const image = run.artifacts.find((file) => file.kind === 'screenshot');
  const markdown = documentMarkdown(run, document);

  return (
    <div className="mt-2 flex flex-wrap items-start gap-2">
      {document && (
        <div className="flex items-center border rounded-control border-border bg-surface-elevated">
          <button
            type="button"
            className="flex cursor-pointer items-center gap-2 p-2 text-style-label hover:underline"
            onClick={() => setPreview(document)}>
            <FileText size={16} aria-hidden />
            {document.name}
          </button>
          <a
            download={document.name}
            href={`data:text/markdown;charset=utf-8,${encodeURIComponent(markdown)}`}
            aria-label={`Download ${document.name}`}
            className="touch-target grid place-items-center self-stretch border-l border-border px-2 text-text-muted hover:text-heading">
            <Download size={15} />
          </a>
        </div>
      )}
      {image && (
        <Panel
          as="button"
          type="button"
          onClick={() => setPreview(image)}
          className="w-52 cursor-zoom-in p-1 hover:border-accent bg-transparent">
          <Screenshot run={run} />
          <span className="flex items-center justify-between px-1 pt-1 text-style-caption">
            {image.name}
            <Maximize2 size={12} aria-hidden />
          </span>
        </Panel>
      )}
      {preview && <ArtifactPreview run={run} preview={preview} onClose={() => setPreview(null)} onChanges={onChanges} />}
    </div>
  );
}
