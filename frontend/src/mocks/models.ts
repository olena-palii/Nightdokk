import type { ModelSettings } from '@/domain/models';

export const INITIAL_MODELS: ModelSettings = {
  blocks: {
    runs: { all: ['claude-opus', 'gpt-astra'], projects: { 'orbit-audio': ['claude-sonnet', 'gpt-sol'] } },
    managers: { all: ['claude-opus'], projects: {} },
    lead: { all: ['claude-opus'], projects: {} },
  },
  replacements: [
    { id: 'row-1', models: ['claude-opus', 'gpt-astra'] },
    { id: 'row-2', models: ['claude-sonnet', 'gpt-sol'] },
    { id: 'row-3', models: ['claude-haiku', 'gpt-luna', 'gemini-hydrogen'] },
  ],
};
