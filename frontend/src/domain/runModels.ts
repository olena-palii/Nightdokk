import { claudeEfforts, standardEfforts, type EffortLevel } from './effort';
export type ProviderId = 'claude' | 'codex' | 'antigravity';

const claudeModel = (name: string) => ({
  provider: 'claude' as const,
  name,
  versionName: (version: string) => `${name} ${version}`,
  efforts: claudeEfforts,
  defaultEffort: 'medium' as const,
});

export const runModels = {
  'claude-opus': claudeModel('Opus'),
  'claude-sonnet': claudeModel('Sonnet'),
  'claude-haiku': claudeModel('Haiku'),
  'gpt-sol': {
    provider: 'codex',
    name: 'GPT Sol',
    versionName: (version: string) => `GPT-${version} Sol`,
    efforts: standardEfforts,
    defaultEffort: 'medium',
  },
  'gpt-astra': {
    provider: 'codex',
    name: 'GPT Astra',
    versionName: (version: string) => `GPT-${version} Astra`,
    efforts: standardEfforts,
    defaultEffort: 'medium',
  },
  'gpt-luna': {
    provider: 'codex',
    name: 'GPT Luna',
    versionName: (version: string) => `GPT-${version} Luna`,
    efforts: standardEfforts,
    defaultEffort: 'medium',
  },
  'gemini-neon': {
    provider: 'antigravity',
    name: 'Gemini Neon',
    versionName: (version: string) => `Gemini ${version} Neon`,
    efforts: standardEfforts,
    defaultEffort: 'medium',
  },
  'gemini-hydrogen': {
    provider: 'antigravity',
    name: 'Gemini Hydrogen',
    versionName: (version: string) => `Gemini ${version} Hydrogen`,
    efforts: standardEfforts,
    defaultEffort: 'medium',
  },
} as const satisfies Record<
  string,
  {
    provider: ProviderId;
    name: string;
    versionName: (version: string) => string;
    efforts: readonly EffortLevel[];
    defaultEffort: EffortLevel;
  }
>;

export type RunModelId = keyof typeof runModels;
export const runModelIds = Object.keys(runModels) as RunModelId[];

export interface ModelRecord {
  model: RunModelId;
  modelVersion: string | null;
}

export function modelName(model: RunModelId, version: string | null | undefined): string {
  return version ? runModels[model].versionName(version) : runModels[model].name;
}
