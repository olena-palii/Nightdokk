import { describe, expect, it } from 'vitest';
import { INITIAL_PROFILES } from '@/mocks/profiles';
import { runFromInput } from './runFromInput';

const [profile] = INITIAL_PROFILES;
if (!profile) throw new Error('No seed profile');
const common = {
  projectId: 'nightdokk',
  prompt: 'Fix it\nmore',
  files: [],
  base: 'develop',
  limits: { maxRounds: 3, maxTokens: 1000, maxHours: 2, fallbackWaitMin: 30 },
};

describe('runFromInput', () => {
  it('queues a run with the task as its first message and the limits of the form', () => {
    const run = runFromInput({ ...common, kind: 'job', profile, model: 'claude-opus', effort: 'high' }, 'run-1', 'claude-opus');
    expect(run).toMatchObject({
      title: 'Fix it',
      base: 'develop',
      effort: 'high',
      maxRounds: 3,
      budget: { tokens: 1000, minutes: 120 },
      status: { state: 'queued' },
    });
    expect(run.stream[0]).toMatchObject({ kind: 'message', text: 'Fix it\nmore' });
  });

  it('keeps the name of the profile it was launched with', () => {
    const launched = { ...profile, name: 'night-crew' };
    expect(runFromInput({ ...common, kind: 'orchestrator', profile: launched }, 'run-2', 'claude-opus').profile).toBe('night-crew');
    expect(
      runFromInput({ ...common, kind: 'job', profile: launched, model: 'claude-haiku', effort: 'low' }, 'run-3', 'claude-opus').profile,
    ).toBe('night-crew');
  });
});
