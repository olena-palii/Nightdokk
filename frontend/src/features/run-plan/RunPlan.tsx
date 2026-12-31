import { useState } from 'react';
import { versionLine } from './versionLine';
import { PLAN_SECTIONS, planText, planVersions, type PlanVersion, type RunPlan as Plan } from '@/domain/runPlan';
import type { Run } from '@/domain/types';
import { Part } from '@/features/page-part/Part';
import { PlanAnswers } from '@/features/run-artifacts/PlanDocument';
import { TextComparison } from '@/features/version-compare/TextComparison';
import { VersionList } from '@/features/version-compare/VersionHistory';
import { useRunPlansStore } from '@/store/runPlans';
import { Badge, Button, EmptyState, InfoHint } from '@/ui';

function PlanSections({ version }: { version: PlanVersion }) {
  return (
    <div className="space-y-8">
      {PLAN_SECTIONS.map(({ key, title }) => (
        <Part key={key} title={title}>
          {version[key].length === 0 ? (
            <p className="text-style-caption">Nothing listed.</p>
          ) : (
            <ul aria-label={title} className="list-disc space-y-1 pl-5 text-style-body wrap-anywhere marker:text-text-muted">
              {version[key].map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
        </Part>
      ))}
    </div>
  );
}

function PlanBody({ shown, others, latest }: { shown: PlanVersion; others: readonly PlanVersion[]; latest: number }) {
  const [comparing, setComparing] = useState(false);
  const comparable = others.length > 0;
  return (
    <section aria-label="Plan" className="min-w-0 space-y-8">
      <div className="space-y-2">
        <header className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h2 className="text-style-title">Version {shown.number}</h2>
          {shown.number === latest ? <Badge tone="done">Current</Badge> : null}
          <InfoHint label="Who changes the plan">
            <p>Only the coordinator changes the plan, each time as a new version with a reason.</p>
            <p>Agents read the current version.</p>
          </InfoHint>
          {comparable ? (
            <Button size="sm" className="ml-auto" onClick={() => setComparing(!comparing)}>
              {comparing ? 'Close comparison' : 'Compare versions'}
            </Button>
          ) : null}
        </header>
        <p className="text-style-caption">{versionLine(shown)}</p>
      </div>
      {comparing && comparable ? (
        <TextComparison
          key={shown.number}
          versions={others.map((version) => ({ number: version.number, text: planText(version), main: false }))}
          initial={shown.number === 1 ? latest : shown.number - 1}
          text={planText(shown)}
          shown={shown.number}
        />
      ) : (
        <PlanSections version={shown} />
      )}
    </section>
  );
}

function PlanVersions({ plan }: { plan: Plan }) {
  const versions = planVersions(plan);
  const [chosen, setChosen] = useState(versions.length);
  const shown = versions.find((version) => version.number === chosen) ?? versions[0];
  if (!shown) return null;
  const others = versions.filter((version) => version !== shown);
  return (
    <div className="space-y-8">
      <PlanBody shown={shown} others={others} latest={versions.length} />
      {plan.answers.length > 0 ? (
        <Part title="Planning answers">
          <PlanAnswers answers={plan.answers} />
        </Part>
      ) : null}
      {others.length > 0 ? (
        <Part title="History">
          <VersionList
            items={versions.map((version) => ({ number: version.number, line: versionLine(version), reason: version.change?.reason }))}
            shown={shown.number}
            onShow={setChosen}
          />
        </Part>
      ) : null}
    </div>
  );
}

export function RunPlan({ run }: { run: Run }) {
  const plan = useRunPlansStore().planOf(run);
  return plan ? <PlanVersions key={run.id} plan={plan} /> : <EmptyState>No plan for this run.</EmptyState>;
}
