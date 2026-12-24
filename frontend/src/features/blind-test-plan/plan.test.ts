import { describe, expect, it } from 'vitest';
import type { AgentVariant, BlindVariantConfig } from '@/features/blind-test-data/blindTestTypes';
import type { OrchestratorProfile } from '@/features/orchestrator-profiles/profiles';
import { INITIAL_PROFILES } from '@/mocks/profiles';
import { setupWeaknesses, tokenCeilingText } from './plan';

function agent(changes: Partial<AgentVariant> = {}): AgentVariant {
  return {
    kind: 'job',
    id: 'agent',
    label: 'Version',
    model: 'claude-opus-5-5',
    effort: 'medium',
    agent: 'coder',
    skills: ['test-suite'],
    limits: { maxMinutes: 20, maxTokens: 100_000 },
    ...changes,
  };
}

function profile(name: string): OrchestratorProfile {
  const found = INITIAL_PROFILES.find((item) => item.name === name);
  if (!found) throw new Error(`No profile ${name}`);
  return found;
}

function orchestrator(of: OrchestratorProfile): BlindVariantConfig {
  return { kind: 'orchestrator', id: of.name, label: of.name, profile: of };
}

const sol = agent({ model: 'gpt-6.2-sol' });

describe('setup weaknesses of a blind test', () => {
  it('finds none when two agents differ only in model and the rounds are enough', () => {
    expect(setupWeaknesses([agent(), sol], 6)).toEqual([]);
  });

  it('says how many rounds a clear win needs when there are too few', () => {
    expect(setupWeaknesses([agent(), sol], 3)).toEqual([
      '3 rounds cannot give a clear win between 2 versions: even winning all of them happens by luck about 1 time in 4. Use at least 6 rounds.',
    ]);
  });

  it('names what else differs when agents differ in more than one thing', () => {
    expect(setupWeaknesses([agent(), agent({ model: 'gpt-6.2-sol', effort: 'high' })], 6)).toEqual([
      'The agent versions differ in model and effort, so a win will not say which change caused it. Change only one of them.',
    ]);
  });

  it('names the versions that are the same setup, also among different ones', () => {
    expect(setupWeaknesses([agent(), sol, agent({ skills: ['test-suite'] })], 6)).toEqual([
      'Version 1 and Version 3 are the same setup, so picking between them is only luck. Change one of them.',
    ]);
  });

  it('treats two profiles with the same settings as the same setup', () => {
    const copy = { ...profile('default'), name: 'copy' };
    expect(setupWeaknesses([orchestrator(profile('default')), orchestrator(copy)], 6)).toEqual([
      'Version 1 and Version 2 are the same setup, so picking between them is only luck. Change one of them.',
    ]);
  });

  it('counts the stages in which two profiles differ when there is more than one', () => {
    expect(setupWeaknesses([orchestrator(profile('default')), orchestrator(profile('low-cost'))], 6)).toEqual([
      expect.stringMatching(/^Profiles default and low-cost differ in \d stages, so a win will not say which one caused it\.$/),
    ]);
  });

  it('finds none when two profiles differ in one stage', () => {
    const base = profile('default');
    const review = profile('double-review').stages.find((stage) => stage.id === 'review');
    const stricter = { name: 'stricter', stages: base.stages.map((stage) => (review && stage.id === review.id ? review : stage)) };
    expect(setupWeaknesses([orchestrator(base), orchestrator(stricter)], 6)).toEqual([]);
  });

  it('warns when a single agent runs a model that the profile does not use', () => {
    expect(setupWeaknesses([agent({ model: 'claude-haiku-5-5' }), orchestrator(profile('default'))], 6)).toEqual([
      'Version 1 runs Haiku 5.5, which profile default does not use, so a win will not say whether the stages or the model caused it.',
    ]);
  });
});

describe('token ceiling of a blind test', () => {
  it('adds the agent limits over all rounds', () => {
    expect(tokenCeilingText([agent(), sol], 3)).toBe('The whole test can use at most 600k tokens, over 6 runs.');
  });

  it('names a version without a token limit', () => {
    expect(tokenCeilingText([agent(), agent({ limits: { maxMinutes: 5 } })], 3)).toBe(
      'Version 2 has no token limit, so the whole test has no token ceiling.',
    );
  });

  it('leaves orchestrator runs out of the ceiling and says so', () => {
    expect(tokenCeilingText([agent(), orchestrator(profile('default'))], 3)).toBe(
      'Agent runs can use at most 300k tokens. The 3 orchestrator runs come on top, within their profile limits.',
    );
  });

  it('gives no number when every version is an orchestrator', () => {
    expect(tokenCeilingText([orchestrator(profile('default')), orchestrator(profile('low-cost'))], 3)).toBe(
      'No token ceiling for the whole test: orchestrator runs follow their profile limits.',
    );
  });
});
