import type { ReactNode } from 'react';
import { STEP_STAGE } from '@/domain/stages';
import { RUN_STAGE_LABELS } from '@/domain/orchestratorRuns';
import { SetupHead, type SetupTab } from '@/features/agent-setup/SetupHead';
import { InstructionsEditor } from '@/features/library-meta/DefinitionMeta';
import { Statistics } from '@/features/statistics/Statistics';
import { LimitsEditor } from '@/features/stage-config/LimitsEditor';
import {
  hasOneAgent,
  type StageConfigId,
  type StageDefinition,
  type StageLimits,
  type StageStepConfig,
  type StageVersionEntry,
} from '@/features/stage-config/stageData';
import { useStageUsage } from '@/features/stage-config/stageUsage';
import { BackRow, Badge, Button, EmptyState, Panel, Select, Switch } from '@/ui';
import { AgentEditor, StageStepList } from '@/features/stage-steps/StageStepList';
import { useLinkedProfile } from '@/features/orchestrator-profiles/useLinkedProfile';
import { useProfilesStore } from '@/store/profiles';
import { ProfileStages, profileTitle } from './ProfileStages';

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
  const profile = profileTitle(useProfilesStore());
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-style-title">{item.name}</h1>
          <Badge tone="quiet">Profile: {profile}</Badge>
          {item.id === 'orchestrator' ? null : <Badge tone="quiet">{RUN_STAGE_LABELS[STEP_STAGE[item.id]].label}</Badge>}
          <Badge tone={isMain ? 'done' : 'quiet'}>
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
  const [agent] = entry.steps;
  if (hasOneAgent(item.kind)) {
    if (!agent) return null;
    const change = (next: StageStepConfig) => patchVersion({ steps: [next] });
    return (
      <div className="border-t border-divider pt-4">
        <AgentEditor
          name={item.name}
          step={agent}
          onChange={change}
          action={
            item.kind === 'work' ? (
              <Switch
                aria-label={`Enable ${item.name}`}
                checked={agent.enabled}
                onCheckedChange={(enabled) => change({ ...agent, enabled })}
              />
            ) : null
          }
        />
      </div>
    );
  }
  return <StageStepList steps={entry.steps} onChange={(steps: StageStepConfig[]) => patchVersion({ steps })} />;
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
            fields={['maxRounds', 'maxMinutes', 'maxTokens']}
            onChange={(limits: StageLimits) => patchVersion({ limits })}
          />
        </div>
      )}
      <StageParts item={item} entry={entry} patchVersion={patchVersion} />
    </Panel>
  );
}

export interface StagesViewProps {
  back?: ReactNode;
  stageKey: string | null;
  version?: string;
  profile?: string;
  backLabel: string;
  onBack: () => void;
  onSelectStage: (id: StageConfigId) => void;
  onSetupTab: (tab: SetupTab) => void;
  onPreview: (id: StageConfigId, version: string) => void;
  onTrackExperiment: (id: StageConfigId, name: string, version: string) => void;
}

export function StagesView({
  back,
  stageKey,
  version,
  profile,
  backLabel,
  onBack,
  onSelectStage,
  onSetupTab,
  onPreview,
  onTrackExperiment,
}: StagesViewProps) {
  const {
    current: { stages },
    update,
  } = useProfilesStore();
  const { known } = useLinkedProfile(profile, stageKey !== null);
  const selected = stages.find((item) => item.id === stageKey) ?? null;
  const stageUsage = useStageUsage(selected?.id ?? null);

  if (!known || (stageKey && !selected)) {
    return (
      <div className="space-y-4">
        <BackRow destination={backLabel} onBack={onBack} />
        <EmptyState>{known ? 'Unknown stage.' : 'Unknown profile.'}</EmptyState>
      </div>
    );
  }

  if (selected) {
    return (
      <div className="space-y-5">
        <BackRow destination={backLabel} onBack={onBack} />
        <StageDetail
          key={selected.id}
          item={selected}
          version={version}
          update={update}
          onPreview={onPreview}
          onTrackExperiment={onTrackExperiment}
        />
        <section aria-label="Statistics" className="space-y-3">
          <h2 className="text-style-heading">Performance for {selected.name}</h2>
          <Statistics key={selected.id} name={selected.id} overrideUsage={stageUsage} />
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {profile === undefined ? back : <BackRow destination={backLabel} onBack={onBack} />}
      <SetupHead
        tab="orchestrators"
        subtitle="When Work is done, Nightdokk opens the pull request. Both gates must pass before your review."
        onTabChange={onSetupTab}
      />

      <ProfileStages onSelectStage={onSelectStage} />
    </div>
  );
}
