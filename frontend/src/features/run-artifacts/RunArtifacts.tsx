import { Download, FileText } from 'lucide-react';
import { planMarkdown } from '@/domain/planning';
import type { Run, RunArtifact } from '@/domain/types';
import { Button, Panel } from '@/ui';

function downloadContent(run: Run, artifact: RunArtifact): string {
  if (artifact.kind === 'plan') return planMarkdown(artifact);
  if (artifact.name === 'stream.jsonl') return run.stream.map((event) => JSON.stringify(event)).join('\n') + '\n';
  if (artifact.kind === 'report') return `# ${run.title}\n\n${run.review.summary}\n`;
  return `Prototype attachment: ${artifact.name}\n`;
}

interface RunArtifactsProps {
  run: Run;
  onTabChange: (tab: 'report' | 'stream') => void;
  onOpenPlan: () => void;
}

export function RunArtifacts({ run, onTabChange, onOpenPlan }: RunArtifactsProps) {
  const report = run.status.state === 'completed';
  const plan = run.artifacts.find((file) => file.kind === 'plan');

  return (
    <>
      <section aria-label="Artifacts">
        <h3 className="mb-2 text-style-overline">Artifacts</h3>
        {run.artifacts.length === 0 ? (
          <p className="text-style-caption">No artifacts saved yet.</p>
        ) : (
          <Panel as="ul" className="divide-y divide-divider bg-transparent">
            {[...run.artifacts]
              .sort((a, b) => {
                const priority = (name: string) => (name === 'PLAN.md' ? 0 : name === 'REPORT.md' ? 1 : name === 'stream.jsonl' ? 2 : 3);
                return priority(a.name) - priority(b.name);
              })
              .map((artifact) => (
                <li key={artifact.name} className="flex items-center gap-3 px-3 py-2">
                  {artifact === plan || (artifact.name === 'REPORT.md' && report) || artifact.name === 'stream.jsonl' ? (
                    <button
                      type="button"
                      className="flex flex-1 cursor-pointer items-center gap-2 text-style-code text-accent-text hover:underline"
                      onClick={() => {
                        if (artifact === plan) onOpenPlan();
                        else onTabChange(artifact.name === 'REPORT.md' ? 'report' : 'stream');
                      }}>
                      <FileText size={16} aria-hidden />
                      {artifact.name}
                    </button>
                  ) : (
                    <span className="flex min-w-0 flex-1 items-center gap-2 truncate text-style-code text-text">
                      <FileText size={16} aria-hidden />
                      {artifact.name}
                    </span>
                  )}
                  <span className="text-style-caption">{artifact.kind}</span>
                  <span className="w-16 text-right text-style-caption tabular-nums">{artifact.size}</span>
                  <a
                    aria-label={`Download ${artifact.name}`}
                    download={artifact.name}
                    href={`data:text/plain;charset=utf-8,${encodeURIComponent(downloadContent(run, artifact))}`}
                    className="touch-target grid size-6 place-items-center text-text-muted hover:text-heading">
                    <Download size={16} aria-hidden />
                  </a>
                </li>
              ))}
          </Panel>
        )}
      </section>
      {plan && (
        <Panel
          as="section"
          id="run-plan"
          tabIndex={-1}
          aria-label="Plan"
          className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 focus:outline-none bg-transparent">
          <h3 className="text-style-overline">Plan</h3>
          <Button size="sm" onClick={onOpenPlan}>
            Open plan
          </Button>
        </Panel>
      )}
    </>
  );
}
