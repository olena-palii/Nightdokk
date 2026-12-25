import { useRef } from 'react';
import { EVERYWHERE, needsLook, type SkillCheck, type SkillExpectation, type SkillOutcome } from '@/domain/skillExpectation';
import { agents } from '@/features/definition-link/definitions';
import { useLibraryStore } from '@/store/library';
import { useRunsStore } from '@/store/runs';
import { Badge, Button, Panel, Switch } from '@/ui';
import { ChoiceRow } from './ChoiceRow';
import { FilesRow } from './FilesRow';
import { OUTCOMES } from './outcomes';
import { useSkillChecks } from './useSkillChecks';

type OpenRun = (id: string) => void;

function RuleRows({ rule, onChange }: { rule: SkillExpectation; onChange: (rule: SkillExpectation) => void }) {
  const { runs } = useRunsStore();
  const { expected, notExpected } = rule.tags;
  const tags = [...new Set([...expected, ...notExpected, ...runs.flatMap((run) => run.tags)])].sort();
  return (
    <div>
      <ChoiceRow
        label="Agents"
        options={Object.keys(agents)}
        choice={rule.agents}
        onChange={(next) => onChange({ ...rule, agents: next })}
      />
      <ChoiceRow label="Tags" options={tags} choice={rule.tags} onChange={(next) => onChange({ ...rule, tags: next })} />
      <FilesRow paths={rule.paths} onChange={(paths) => onChange({ ...rule, paths })} />
      <label className="flex items-center gap-3 border-t border-divider py-3 text-style-caption">
        <Switch
          aria-label="Use anywhere else is suspicious"
          checked={rule.elsewhere === 'suspicious'}
          onCheckedChange={(on) => onChange({ ...rule, elsewhere: on ? 'suspicious' : 'fine' })}
        />
        Use anywhere else is suspicious
      </label>
    </div>
  );
}

function CheckList({ label, checks, onOpenRun }: { label: string; checks: SkillCheck[]; onOpenRun: OpenRun }) {
  return (
    <ul aria-label={label} className="max-h-72 divide-y divide-divider overflow-y-auto text-style-caption">
      {checks.map(({ run, step, outcome }) => (
        <li key={`${run.id}-${step.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
          <Badge tone={OUTCOMES[outcome].tone}>{OUTCOMES[outcome].label}</Badge>
          <Button size="sm" variant="ghost" onClick={() => onOpenRun(run.id)}>
            {run.id}
          </Button>
          <span className="min-w-40 flex-1 text-text">{step.label}</span>
          <span>{[step.agent, ...run.tags].filter(Boolean).join(' · ')}</span>
        </li>
      ))}
    </ul>
  );
}

function summaryOf(checks: SkillCheck[]): string {
  const count = (outcome: SkillOutcome) => checks.filter((check) => check.outcome === outcome).length;
  const used = count('as_expected');
  const due = used + count('missed');
  const notComparable = count('unavailable') + count('unknown');
  if (due === 0 && notComparable > 0)
    return `Finished steps where it was expected: ${String(notComparable)}. None of them can be compared.`;
  if (due === 0) return 'No finished step where it was expected yet.';
  return `Used in ${String(used)} of ${String(due)} steps where it was expected.`;
}

function Results({ checks, onOpenRun }: { checks: SkillCheck[]; onOpenRun: OpenRun }) {
  const toCheck = checks.filter(needsLook);
  const others = checks.filter((check) => !needsLook(check));
  return (
    <div className="space-y-3">
      <p className="text-style-body">{summaryOf(checks)}</p>
      {toCheck.length > 0 && <CheckList label="To check" checks={toCheck} onOpenRun={onOpenRun} />}
      {others.length > 0 && (
        <details className="text-style-caption">
          <summary className="cursor-pointer">Other steps · {others.length}</summary>
          {others.some(({ outcome }) => outcome === 'unknown') && (
            <p className="my-2">
              &quot;Cannot tell&quot; is a step on Codex or Antigravity, or a run with no skill record: a skill that was not used looks the
              same as one that was not recorded.
            </p>
          )}
          <CheckList label="Other steps" checks={others} onOpenRun={onOpenRun} />
        </details>
      )}
    </div>
  );
}

export function ExpectationPanel({ name, onOpenRun }: { name: string; onOpenRun: OpenRun }) {
  const { skillExpectations, setSkillExpectation } = useLibraryStore();
  const checks = useSkillChecks(name);
  const rule = skillExpectations[name];
  const panel = useRef<HTMLElement>(null);
  const replaceRule = (next: SkillExpectation | null) => {
    setSkillExpectation(name, next);
    panel.current?.focus();
  };
  return (
    <Panel as="section" ref={panel} tabIndex={-1} padding="md" aria-label="Expected and actual use" className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="flex-1 text-style-heading">Expected and actual use</h2>
        {rule && (
          <Button size="sm" variant="ghost" onClick={() => replaceRule(null)}>
            Remove expectation
          </Button>
        )}
      </div>
      {rule ? (
        <>
          <RuleRows key={name} rule={rule} onChange={(next) => setSkillExpectation(name, next)} />
          <Results checks={checks} onOpenRun={onOpenRun} />
        </>
      ) : (
        <>
          <p className="text-style-caption">Say when agents should use this skill, and see the steps where they did not.</p>
          <Button size="sm" onClick={() => replaceRule(EVERYWHERE)}>
            Set expectation
          </Button>
        </>
      )}
    </Panel>
  );
}
