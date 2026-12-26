import { Bot, Puzzle } from 'lucide-react';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { BackButton, Badge, Button, EmptyState, PageHeader, Panel, Select, Switch } from '@/ui';
import { DefinitionLink, PreventionOrigin } from '@/features/definition-link/DefinitionLink';
import { DefinitionConnections, InstructionsEditor, ScopeList, VersionDiff } from '@/features/library-meta/DefinitionMeta';
import { ScopedPerformance } from '@/features/scoped-performance/ScopedPerformance';
import { scopeOptionFor } from '@/features/library-meta/scopeData';

import { Statistics } from '@/features/statistics/Statistics';
import { ExpectationPanel } from '@/features/skill-expectation/ExpectationPanel';
import { SkillAlert } from '@/features/skill-expectation/SkillAlert';
import { VersionRuns } from './VersionRuns';
import { agents, definitionFile, skills } from '@/features/definition-link/definitions';
import { useLibraryStore } from '@/store/library';

interface VersionEntry {
  text: string;
}

function definition(name: string, instructions: string, scopes: readonly string[] | undefined) {
  if (!scopes) throw new Error(`${name} has no scopes`);
  const versions: VersionEntry[] = [
    { text: instructions },
    { text: `${instructions}\n\n## Before you finish\n\nInclude evidence and list unresolved questions.` },
  ];
  return { name, enabled: true, scopes: [...scopes], main: 2, versions };
}

function summaryOf(text = ''): string {
  const lines = text.split('\n').filter((line) => line.trim());
  return lines.find((line) => !line.startsWith('#')) ?? lines[0] ?? '';
}

type Definition = ReturnType<typeof definition>;
const LibraryContext = createContext<{
  definitions: Definition[];
  update: (next: Definition) => void;
} | null>(null);

export function LibraryProvider({ children }: { children: ReactNode }) {
  const { definitionScopes } = useLibraryStore();
  const [definitions, setDefinitions] = useState(() =>
    Object.entries({ ...agents, ...skills }).map(([name, text]) => definition(name, text, definitionScopes[name])),
  );
  function update(next: Definition) {
    setDefinitions((current) => current.map((item) => (item.name === next.name ? next : item)));
  }
  return <LibraryContext.Provider value={{ definitions, update }}>{children}</LibraryContext.Provider>;
}

interface LibraryProps {
  name: string | null;
  version?: string;
  preventionTag?: string;
  onOpenRun: (id: string) => void;
  onOpenStatistics: () => void;
  onTrackExperiment: (name: string, version: string) => void;
  backLabel: string;
  onBack: () => void;
  onPreview: (name: string, version: string) => void;
}

export function Library({
  name,
  version,
  preventionTag,
  backLabel,
  onBack,
  onPreview,
  onOpenRun,
  onOpenStatistics,
  onTrackExperiment,
}: LibraryProps) {
  const state = useContext(LibraryContext);
  if (!state) throw new Error('Missing LibraryProvider');
  const { definitions, update } = state;
  const selected = definitions.find((item) => item.name === name);
  return (
    <PreventionOrigin.Provider value={preventionTag}>
      <div className="space-y-5">
        {name ? (
          <BackButton destination={backLabel} onBack={onBack} />
        ) : (
          <PageHeader
            title="Agents & Skills"
            subtitle="Shared across Claude, Codex and Antigravity. Select any item for context scope, versions, and stats."
            actions={
              <Button size="sm" variant="secondary" onClick={onOpenStatistics}>
                All statistics
              </Button>
            }
          />
        )}
        {selected ? (
          <DefinitionDetail
            key={name}
            item={selected}
            update={update}
            version={version}
            onPreview={onPreview}
            onOpenRun={onOpenRun}
            onTrackExperiment={onTrackExperiment}
          />
        ) : name ? (
          <EmptyState>Unknown agent or skill.</EmptyState>
        ) : (
          <div className="grid items-start gap-4 lg:grid-cols-2">
            {(['Agents', 'Skills'] as const).map((title) => {
              const Icon = title === 'Agents' ? Bot : Puzzle;
              return (
                <Panel key={title} padding="md">
                  <h2 className="mb-3 flex items-center gap-2 text-style-heading">
                    <Icon size={17} />
                    {title}
                  </h2>
                  {definitions
                    .filter((item) => item.name in agents === (title === 'Agents'))
                    .map((item) => (
                      <div
                        key={item.name}
                        className="flex flex-wrap items-center gap-3 border-t border-divider py-3 hover:bg-surface-subtle/50">
                        <div className="min-w-40 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-style-label">
                            <DefinitionLink name={item.name} />
                            <span className="text-style-caption">v{item.main}</span>
                            {item.scopes.map((s) => (
                              <Badge key={s} tone="quiet">
                                {scopeOptionFor(s).label}
                              </Badge>
                            ))}
                            {title === 'Skills' && <SkillAlert name={item.name} />}
                          </div>
                          <p className="mt-1 line-clamp-2 text-style-caption wrap-anywhere">
                            {summaryOf(item.versions[item.main - 1]?.text)}
                          </p>
                        </div>
                        <DefinitionSwitch item={item} update={update} />
                      </div>
                    ))}
                </Panel>
              );
            })}
          </div>
        )}
        {selected && (
          <section aria-label="Statistics" className="space-y-3">
            <h2 className="text-style-heading">Performance for {selected.name}</h2>
            <ScopedPerformance
              scopes={selected.scopes}
              renderStatistics={(scopedUsage) => (
                <Statistics key={`${name ?? ''}-${scopedUsage ? 'scoped' : 'all'}`} name={name} overrideUsage={scopedUsage} />
              )}
            />
          </section>
        )}
      </div>
    </PreventionOrigin.Provider>
  );
}

interface DefinitionProps {
  item: Definition;
  update: (next: Definition) => void;
}

function DefinitionSwitch({ item, update }: DefinitionProps) {
  return <Switch aria-label={`Enable ${item.name}`} checked={item.enabled} onCheckedChange={(enabled) => update({ ...item, enabled })} />;
}

function DefinitionDetail({
  item,
  update,
  version,
  onPreview,
  onOpenRun,
  onTrackExperiment,
}: DefinitionProps & Pick<LibraryProps, 'version' | 'onPreview' | 'onOpenRun' | 'onTrackExperiment'>) {
  const options = item.versions
    .map((entry, index) => {
      const number = index + 1;
      const value = `v${String(number)}`;
      const main = item.main === number;
      return { value, label: main ? `${value} · Main` : value, number, instructions: entry.text, main };
    })
    .reverse();
  const current = options.find((option) => (version ? option.value === version : option.main));
  const title = `${Object.hasOwn(agents, item.name) ? 'Agent' : 'Skill'} · ${item.name}`;
  if (!current)
    return (
      <>
        <PageHeader title={title} />
        <EmptyState>
          Version unavailable. <DefinitionLink name={item.name} label="Open main version" />
        </EmptyState>
      </>
    );
  const versions = item.versions.map((entry, index) => ({ number: index + 1, text: entry.text, main: item.main === index + 1 }));
  const shown = { number: current.number, text: current.instructions, main: current.main };
  return (
    <div className="space-y-4">
      <PageHeader
        title={title}
        actions={
          <>
            <Button size="sm" variant="secondary" onClick={() => onTrackExperiment(item.name, current.value)}>
              Track {current.value} as experiment
            </Button>
            <span className="text-style-caption">{item.enabled ? 'Enabled' : 'Disabled'}</span>
            <DefinitionSwitch item={item} update={update} />
          </>
        }
      />
      <div className="space-y-2">
        <ScopeList scopes={item.scopes} />
        <DefinitionConnections name={item.name} />
      </div>
      <section aria-label="Instructions and versions" className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-style-heading">Instructions</h2>
          <Select aria-label="Preview version" value={current.value} options={options} onChange={(value) => onPreview(item.name, value)} />
          {!current.main && (
            <Button size="sm" onClick={() => update({ ...item, main: current.number })}>
              Make {current.value} main
            </Button>
          )}
        </div>
        <InstructionsEditor
          key={current.value}
          fileName={definitionFile(item.name)}
          versions={versions}
          shown={shown}
          onSaveCurrent={(text) => {
            const versions = item.versions.map((entry, idx) => (idx === current.number - 1 ? { text } : entry));
            update({ ...item, versions });
          }}
          onSaveNew={(text) => {
            const versions = [...item.versions, { text }];
            update({ ...item, versions, main: versions.length });
            onPreview(item.name, `v${String(versions.length)}`);
          }}
        />
        <VersionDiff key={`diff-${current.value}`} versions={versions} shown={shown} />
        <VersionRuns key={`runs-${current.value}`} name={item.name} version={current.number} onOpenRun={onOpenRun} />
      </section>
      {Object.hasOwn(skills, item.name) && <ExpectationPanel name={item.name} onOpenRun={onOpenRun} />}
    </div>
  );
}
