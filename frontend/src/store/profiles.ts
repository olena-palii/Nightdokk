import type { ProfileMarks } from '@/domain/profileMarks';
import type { RunModelId } from '@/domain/types';
import type { OrchestratorProfile } from '@/features/orchestrator-profiles/profiles';
import type { StageDefinition } from '@/features/stage-config/stageData';
import { createSlice } from './createSlice';

export interface ProfilesStore {
  modelVersions: Readonly<Record<RunModelId, string>>;
  preselected: OrchestratorProfile;
  marks: ProfileMarks;
  offered: OrchestratorProfile[];
  choices: OrchestratorProfile[];
  savedNames: readonly string[];
  editable: OrchestratorProfile[];
  current: OrchestratorProfile;
  draft: { base: OrchestratorProfile; profile: OrchestratorProfile } | null;
  setDefault: (name: string) => void;
  deprecate: (name: string) => void;
  restore: (name: string) => void;
  setEditing: (name: string) => void;
  update: (stage: StageDefinition) => void;
  save: (name: string) => void;
  canSave: (name: string) => boolean;
}

export const [useProfilesStore, provideProfiles] = createSlice<ProfilesStore>('profiles');
