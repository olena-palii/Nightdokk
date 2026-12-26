import { workingRuns } from '@/domain/runCounts';
import { useRunsStore } from '@/store/runs';
import { useProjectsStore } from '@/store/projects';
import { STEP_STAGE, stageActivity } from '@/domain/stages';
import { RUN_STAGE_LABELS, RUN_STAGES, type RunStageId } from '@/domain/orchestratorRuns';
import { ProfilePanel } from '@/features/orchestrator-profiles/ProfilePanel';

import { InstructionsEditor, VersionDiff } from '@/features/library-meta/DefinitionMeta';
import { Statistics } from '@/features/statistics/Statistics';
import { RunLimits, StageCard } from '@/features/stage-cards/StageCard';
import { CheckScriptList } from '@/features/stage-checks/CheckScripts';
import { LimitsEditor } from '@/features/stage-config/LimitsEditor';
import type { StageConfigId, StageDefinition, StageLimits, StageStepConfig, StageVersionEntry } from '@/features/stage-config/stageData';
import { useStageUsage } from '@/features/stage-config/stageUsage';
import { BackButton, Badge, Button, RunSignal, EmptyState, PageHeader, Panel, Select } from '@/ui';
import { OrchestratorStepEditor, StageStepList } from '@/features/stage-steps/StageStepList';
import { useProfilesStore } from '@/store/profiles';

function resolveShownVersion(version: string | undefined, main: number, total: number): number {
  const parsed = Number(/^v(\d+)$/.exec(version ?? '')?.[1] ?? main);
  return parsed >= 1 && parsed <= total ? parsed : main;
}

function versionOptionsFor(item: StageDefinition) {
  return item.versions
    .map((_, i) => ({
      value: `v${String(i + 1)}`,
      label: i + 1 === item.main ? `v${String(i + 1)} (main)` : `v${String(i + 1)}`,
    }))
    .reverse();
}

function cloneVersion(entry: StageDefinition['versions'][number] | undefined, instructions: string) {
  return {
    instructions,
    limits: entry?.limits ? { ...entry.limits } : undefined,
    steps: (entry?.steps ?? []).map((s) => ({ ...s, skills: [...s.skills], limits: s.limits ? { ...s.limits } : undefined })),
    scripts: entry?.scripts?.map((script) => ({ ...script })),
  };
}

function StageDetailHeader({
  item,
  shown,
  update,
  onPreview,
  onSaveNewVersion,
  onTrackExperiment,
}: {
  item: StageDefinition;
  shown: number;
  update: (next: StageDefinition) => void;
  onPreview: (id: StageConfigId, version: string) => void;
  onSaveNewVersion?: () => void;
  onTrackExperiment: (id: StageConfigId, name: string, version: string) => void;
}) {
  const isMain = shown === item.main;
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-style-title">{item.name}</h1>
          {item.id === 'orchestrator' ? null : <Badge tone="quiet">{RUN_STAGE_LABELS[STEP_STAGE[item.id]].label}</Badge>}
          <Badge tone={isMain ? 'done' : 'attention'}>
            {isMain ? `v${String(item.main)} (main)` : `Viewing v${String(shown)} · main is v${String(item.main)}`}
          </Badge>
        </div>
        <p className="text-style-caption text-text-secondary">{item.summary}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Select
          aria-label="Version"
          value={`v${String(shown)}`}
          options={versionOptionsFor(item)}
          onChange={(value) => onPreview(item.id, value)}
        />
        {!isMain ? (
          <Button size="sm" variant="primary" onClick={() => update({ ...item, main: shown })}>
            Set v{shown} as main
          </Button>
        ) : null}
        {onSaveNewVersion ? (
          <Button size="sm" variant="secondary" onClick={onSaveNewVersion}>
            Save as v{item.versions.length + 1}
          </Button>
        ) : null}
        <Button size="sm" variant="secondary" onClick={() => onTrackExperiment(item.id, item.name, `v${String(shown)}`)}>
          Track v{shown} as experiment
        </Button>
      </div>
    </div>
  );
}

function OrchestratorInstructions({
  item,
  shown,
  onSaveNew,
  onSaveCurrent,
}: {
  item: StageDefinition;
  shown: number;
  onSaveNew: (nextText: string) => void;
  onSaveCurrent: (nextText: string) => void;
}) {
  const versions = item.versions.map((entry, index) => ({ number: index + 1, text: entry.instructions, main: item.main === index + 1 }));
  const current = versions[shown - 1];
  if (!current) return null;
  return (
    <div className="space-y-3 border-t border-divider pt-4">
      <h2 className="text-style-heading">Instructions</h2>
      <InstructionsEditor
        key={`${item.id}-v${String(shown)}`}
        fileName={`${item.id}.md`}
        versions={versions}
        shown={current}
        onSaveNew={onSaveNew}
        onSaveCurrent={onSaveCurrent}
      />
      <VersionDiff key={`diff-${item.id}-v${String(shown)}`} versions={versions} shown={current} />
    </div>
  );
}

function StageParts({
  item,
  entry,
  patchVersion,
}: {
  item: StageDefinition;
  entry: StageVersionEntry;
  patchVersion: (patch: Partial<StageVersionEntry>) => void;
}) {
  const [coordinator] = entry.steps;
  if (item.kind === 'checks') return <CheckScriptList scripts={entry.scripts ?? []} onChange={(scripts) => patchVersion({ scripts })} />;
  if (item.kind === 'orchestrator') {
    return coordinator ? <OrchestratorStepEditor step={coordinator} onChange={(nextStep) => patchVersion({ steps: [nextStep] })} /> : null;
  }
  return (
    <StageStepList
      kind={item.id === 'review' ? 'review' : 'helpers'}
      steps={entry.steps}
      onChange={(steps: StageStepConfig[]) => patchVersion({ steps })}
    />
  );
}

function StageDetail({
  item,
  version,
  update,
  onPreview,
  onTrackExperiment,
}: {
  item: StageDefinition;
  version?: string;
  update: (next: StageDefinition) => void;
  onPreview: (id: StageConfigId, version: string) => void;
  onTrackExperiment: (id: StageConfigId, name: string, version: string) => void;
}) {
  const shown = resolveShownVersion(version, item.main, item.versions.length);
  const entry = item.versions[shown - 1];
  if (!entry) return null;
  const isOrch = item.kind === 'orchestrator';

  const patchVersion = (patch: Partial<StageVersionEntry>) => {
    const versions = item.versions.map((ver, i) => (i === shown - 1 ? { ...ver, ...patch } : ver));
    update({ ...item, versions });
  };

  const saveNewVersion = (nextText = entry.instructions) => {
    const versions = [...item.versions, cloneVersion(entry, nextText)];
    update({ ...item, main: versions.length, versions });
    onPreview(item.id, `v${String(versions.length)}`);
  };

  return (
    <Panel padding="md" className="space-y-5">
      <StageDetailHeader
        item={item}
        shown={shown}
        update={update}
        onPreview={onPreview}
        onSaveNewVersion={isOrch ? undefined : () => saveNewVersion()}
        onTrackExperiment={onTrackExperiment}
      />
      {isOrch ? (
        <OrchestratorInstructions
          item={item}
          shown={shown}
          onSaveNew={(nextText) => saveNewVersion(nextText)}
          onSaveCurrent={(nextText) => patchVersion({ instructions: nextText })}
        />
      ) : null}
      {isOrch ? null : (
        <div className="space-y-2 border-t border-divider pt-4">
          <h2 className="text-style-heading">Limits</h2>
          <LimitsEditor
            labelPrefix={item.name}
            limits={entry.limits}
            fields={item.kind === 'checks' ? ['maxMinutes'] : ['maxRounds', 'maxMinutes', 'maxTokens']}
            onChange={(limits: StageLimits) => patchVersion({ limits })}
          />
        </div>
      )}
      <StageParts item={item} entry={entry} patchVersion={patchVersion} />
    </Panel>
  );
}

function ActivitySummary() {
  const { runs } = useRunsStore();
  const { isProjectVisible } = useProjectsStore();
  const visible = workingRuns(runs).filter((run) => isProjectVisible(run.projectId));
  return (
    <section aria-label="Current stage activity" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {RUN_STAGES.map((id) => {
        const groups = stageActivity(visible, id);
        return (
          <Panel key={id} padding="sm">
            <h2 className="text-style-overline">{RUN_STAGE_LABELS[id].label}</h2>
            <div className="mt-1 flex min-h-7 flex-wrap items-center gap-2">
              {groups.length === 0 ? (
                <span className="text-style-caption text-text-muted">Idle</span>
              ) : (
                groups.map(({ state, label, count }) => <RunSignal key={state} state={state} label={label + ' · ' + String(count)} />)
              )}
            </div>
          </Panel>
        );
      })}
    </section>
  );
}

const STAGE_INTRO: Record<RunStageId, string | null> = {
  work: 'The coordinator chooses which helpers work, and when.',
  checks: 'Scripts run by code, with no agent.',
  agent_review: null,
  review: 'Approve the commit or request changes.',
};

export interface StagesViewProps {
  stageKey: string | null;
  version?: string;
  backLabel: string;
  onBack: () => void;
  onSelectStage: (id: StageConfigId) => void;
  onPreview: (id: StageConfigId, version: string) => void;
  onTrackExperiment: (id: StageConfigId, name: string, version: string) => void;
}

export function StagesView({ stageKey, version, backLabel, onBack, onSelectStage, onPreview, onTrackExperiment }: StagesViewProps) {
  const {
    current: { name, stages },
    update,
  } = useProfilesStore();
  const selected = stages.find((item) => item.id === stageKey) ?? null;
  const stageUsage = useStageUsage(selected?.id ?? null);

  if (stageKey && !selected) {
    return (
      <div className="space-y-4">
        <BackButton destination={backLabel} onBack={onBack} />
        <EmptyState>Unknown stage.</EmptyState>
      </div>
    );
  }

  if (selected) {
    return (
      <div className="space-y-5">
        <BackButton destination={backLabel} onBack={onBack} />
        <StageDetail
          key={selected.id}
          item={selected}
          version={version}
          update={update}
          onPreview={onPreview}
          onTrackExperiment={onTrackExperiment}
        />
        {selected.kind === 'checks' ? null : (
          <section aria-label="Statistics" className="space-y-3">
            <h2 className="text-style-heading">Performance for {selected.name}</h2>
            <Statistics key={selected.id} name={selected.id} overrideUsage={stageUsage} />
          </section>
        )}
      </div>
    );
  }

  const orchestrator = stages.find((item) => item.kind === 'orchestrator');

  return (
    <div className="space-y-4">
      <PageHeader
        title="Stages"
        subtitle="Agents hand over a commit. Both gates must pass before your review. A failed gate returns the task to Work until the round limit."
      />

      <ActivitySummary />
      <ProfilePanel />
      {orchestrator ? (
        <>
          <RunLimits profile={name} coordinator={orchestrator} update={update} />
          <StageCard item={orchestrator} onSelect={onSelectStage} update={update} />
        </>
      ) : null}

      {RUN_STAGES.map((id) => (
        <section key={id} className="grid gap-3 border-t border-divider pt-4 lg:grid-cols-[10rem_1fr]">
          <h2 className="text-style-heading">
            <span className="block text-style-overline text-accent">
              {{ work: 'Crew', checks: 'Gate 1', agent_review: 'Gate 2', review: 'Sign-off' }[id]}
            </span>
            {RUN_STAGE_LABELS[id].label}
          </h2>
          <div className="grid items-start gap-3 xl:grid-cols-2">
            {STAGE_INTRO[id] ? <p className="text-text-secondary xl:col-span-2">{STAGE_INTRO[id]}</p> : null}
            {stages
              .filter((item) => item.id !== 'orchestrator' && STEP_STAGE[item.id] === id)
              .map((stage, index, group) => (
                <StageCard
                  key={stage.id}
                  item={stage}
                  index={group.length > 1 ? index : undefined}
                  counted={id === 'work' ? 'helpers' : undefined}
                  onSelect={onSelectStage}
                  update={update}
                />
              ))}
          </div>
        </section>
      ))}
    </div>
  );
}
