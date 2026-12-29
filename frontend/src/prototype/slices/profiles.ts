import { useState } from 'react';
import type { ProfilesStore } from '@/store/profiles';
import { isChangeSize } from '@/domain/changeSizes';
import { deprecate, offeredProfiles, restore, setDefault, validMarks, type ProfileMarks } from '@/domain/profileMarks';
import { isProjectArea } from '@/domain/projectAreas';
import { runModels } from '@/domain/types';
import type { OrchestratorProfile } from '@/features/orchestrator-profiles/profiles';
import { hasOneAgent, type StageDefinition } from '@/features/stage-config/stageData';
import { CURRENT_VERSIONS } from '@/mocks/modelVersions';
import { INITIAL_MARKS, INITIAL_PROFILES } from '@/mocks/profiles';
import { INITIAL_STAGE_DEFINITIONS } from '@/mocks/stageDefinitions';
import { migrateLibrary } from '@/prototype/profileMigration';

interface Library extends ProfileMarks {
  saved: OrchestratorProfile[];
  draft: { base: string; stages: StageDefinition[] } | null;
}

const STORAGE_KEY = 'nightdokk.prototype.orchestrator-profiles';
const DRAFT = 'Current edits';

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function limits(value: unknown) {
  return (
    value === undefined ||
    (record(value) &&
      Object.entries(value).every(
        ([key, n]) =>
          ['maxMinutes', 'maxRounds', 'maxStarts', 'maxTokens'].includes(key) && typeof n === 'number' && Number.isFinite(n) && n > 0,
      ))
  );
}

function validSkills(value: unknown) {
  return Array.isArray(value) && value.every((skill: unknown) => typeof skill === 'string');
}

function validChoice(value: unknown, isOption: (item: unknown) => boolean) {
  return value === undefined || (Array.isArray(value) && value.length > 0 && value.every(isOption));
}

function validConditions(step: Record<string, unknown>) {
  return validChoice(step.areas, isProjectArea) && validChoice(step.sizes, isChangeSize);
}

function validModel(step: Record<string, unknown>) {
  if (typeof step.model !== 'string' || !Object.hasOwn(runModels, step.model)) return false;
  const { efforts } = runModels[step.model as keyof typeof runModels];
  return typeof step.effort === 'string' && (efforts as readonly string[]).includes(step.effort);
}

function validStep(step: unknown) {
  return (
    record(step) &&
    typeof step.id === 'string' &&
    typeof step.name === 'string' &&
    typeof step.description === 'string' &&
    typeof step.enabled === 'boolean' &&
    validModel(step) &&
    typeof step.agent === 'string' &&
    validSkills(step.skills) &&
    limits(step.limits) &&
    validConditions(step)
  );
}

function validVersion(value: unknown, oneAgent: boolean) {
  return (
    record(value) &&
    typeof value.instructions === 'string' &&
    limits(value.limits) &&
    Array.isArray(value.steps) &&
    (!oneAgent || value.steps.length === 1) &&
    value.steps.every(validStep)
  );
}

function validVersions(value: Record<string, unknown>, oneAgent: boolean) {
  return (
    Array.isArray(value.versions) &&
    typeof value.main === 'number' &&
    Number.isInteger(value.main) &&
    value.main > 0 &&
    value.main <= value.versions.length &&
    value.versions.every((v: unknown) => validVersion(v, oneAgent))
  );
}

function validStage(value: unknown, index: number) {
  const expected = INITIAL_STAGE_DEFINITIONS[index];
  return (
    record(value) &&
    expected !== undefined &&
    value.id === expected.id &&
    value.kind === expected.kind &&
    typeof value.name === 'string' &&
    typeof value.summary === 'string' &&
    typeof value.enabled === 'boolean' &&
    validVersions(value, hasOneAgent(expected.kind))
  );
}

function validStages(value: unknown): value is StageDefinition[] {
  return Array.isArray(value) && value.length === INITIAL_STAGE_DEFINITIONS.length && value.every(validStage);
}

function validProfile(value: unknown): value is OrchestratorProfile {
  return record(value) && typeof value.name === 'string' && value.name.trim() !== '' && value.name !== DRAFT && validStages(value.stages);
}

function validDraft(draft: unknown, saved: readonly OrchestratorProfile[]) {
  return record(draft) && saved.some((profile) => profile.name === draft.base) && validStages(draft.stages);
}

function validLibrary(data: unknown): data is Library {
  return (
    record(data) &&
    Array.isArray(data.saved) &&
    data.saved.every(validProfile) &&
    typeof data.default === 'string' &&
    Array.isArray(data.deprecated) &&
    data.deprecated.every((name: unknown) => typeof name === 'string') &&
    (data.draft === null || validDraft(data.draft, data.saved))
  );
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function withInitialProfiles(saved: readonly OrchestratorProfile[]): OrchestratorProfile[] {
  return [...saved, ...INITIAL_PROFILES.filter(({ name }) => !saved.some((item) => sameName(item.name, name)))];
}

const names = (profiles: readonly OrchestratorProfile[]) => profiles.map((item) => item.name);

function changedDraft({ draft, saved }: Library): Library['draft'] {
  const base = saved.find((item) => item.name === draft?.base);
  return JSON.stringify(base?.stages) === JSON.stringify(draft?.stages) ? null : draft;
}

function loadLibrary(): Library {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw === null) return { saved: INITIAL_PROFILES, ...INITIAL_MARKS, draft: null };
  const data = migrateLibrary(JSON.parse(raw));
  if (!validLibrary(data) || !validMarks(names(data.saved), data)) throw new Error('Invalid saved orchestrator profiles');
  return { saved: withInitialProfiles(data.saved), draft: changedDraft(data), default: data.default, deprecated: data.deprecated };
}

function openDraft({ draft, saved }: Library): ProfilesStore['draft'] {
  if (!draft) return null;
  const base = saved.find((item) => item.name === draft.base);
  if (!base) throw new Error('Missing the profile the unsaved edits started from');
  return { base, profile: { name: DRAFT, stages: draft.stages } };
}

export function useMockProfiles(): ProfilesStore {
  const [library, setLibrary] = useState(loadLibrary);
  const choices = library.saved;
  const savedNames = names(choices);
  const marks: ProfileMarks = { default: library.default, deprecated: library.deprecated };
  const offered = offeredProfiles(savedNames, marks).flatMap((name) => choices.filter((item) => item.name === name));
  const [preselected] = offered;
  if (!preselected) throw new Error('No orchestrator profile is offered for new runs');
  const [editing, setEditing] = useState(library.draft ? DRAFT : preselected.name);
  const draft = openDraft(library);
  const editable = draft ? [...choices, draft.profile] : choices;
  const current = editable.find((item) => item.name === editing);
  if (!current) throw new Error('Missing profile to edit');

  const commit = (next: Library, view: string) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setLibrary(next);
    setEditing(view);
  };
  const mark = (next: ProfileMarks) => commit({ ...library, ...next }, editing);
  const update = (next: StageDefinition) => {
    const base = draft && current === draft.profile ? draft.base : current;
    const stages = current.stages.map((stage) => (stage.id === next.id ? next : stage));
    if (JSON.stringify(stages) === JSON.stringify(base.stages)) commit({ ...library, draft: null }, base.name);
    else commit({ ...library, draft: { base: base.name, stages } }, DRAFT);
  };
  const canSave = (name: string) => Boolean(name.trim()) && ![DRAFT, ...savedNames].some((existing) => sameName(existing, name.trim()));
  const save = (name: string) => {
    if (!canSave(name)) throw new Error('Enter a unique profile name');
    const saved = [...library.saved, { name: name.trim(), stages: current.stages }];
    commit({ ...library, saved, draft: editing === DRAFT ? null : library.draft }, name.trim());
  };
  return {
    modelVersions: CURRENT_VERSIONS,
    preselected,
    marks,
    offered,
    choices,
    savedNames,
    editable,
    current,
    draft,
    setEditing,
    update,
    save,
    canSave,
    setDefault: (name) => mark(setDefault(savedNames, marks, name)),
    deprecate: (name) => mark(deprecate(savedNames, marks, name)),
    restore: (name) => mark(restore(marks, name)),
  };
}
