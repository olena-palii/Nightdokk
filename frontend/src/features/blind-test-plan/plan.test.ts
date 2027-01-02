import { describe, expect, it } from 'vitest';
import type { AgentVariant, BlindVariantConfig } from '@/features/blind-test-data/blindTestTypes';
import { frozenProfile, type OrchestratorProfile } from '@/features/orchestrator-profiles/profiles';
import { INITIAL_PROFILES } from '@/mocks/profiles';
import { setupWeaknesses, tokenCeilingText } from './plan';

function agent(changes: Partial<AgentVariant> = {}): AgentVariant {
  return {
    kind: 'job',
    id: 'agent',
    label: 'Version',
    model: 'claude-opus',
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

const sol = agent({ model: 'gpt-sol' });

describe('setup weaknesses of a blind test', () => {
  it('finds none when two agents differ only in model and the rounds are enough', () => {
    expect(setupWeaknesses([agent(), sol], 6, 'claude-opus')).toEqual([]);
  });

  it('says how many rounds a clear win needs when there are too few', () => {
    expect(setupWeaknesses([agent(), sol], 3, 'claude-opus')).toEqual([
      '3 rounds cannot give a clear win between 2 versions: even winning all of them happens by luck about 1 time in 4. Use at least 6 rounds.',
    ]);
  });

  it('names what else differs when agents differ in more than one thing', () => {
    expect(setupWeaknesses([agent(), agent({ model: 'gpt-sol', effort: 'high' })], 6, 'claude-opus')).toEqual([
      'The agent versions differ in model and effort, so a win will not say which change caused it. Change only one of them.',
    ]);
  });

  it('names the versions that are the same setup, also among different ones', () => {
    expect(setupWeaknesses([agent(), sol, agent({ skills: ['test-suite'] })], 6, 'claude-opus')).toEqual([
      'Version 1 and Version 3 are the same setup, so picking between them is only luck. Change one of them.',
    ]);
  });

  it('treats a Default profile and one that names the default model as the same setup', () => {
    const standard = profile('Standard');
    const named = { ...frozenProfile(standard, 'claude-opus'), name: 'named' };
    expect(setupWeaknesses([orchestrator(standard), orchestrator(named)], 6, 'claude-opus')).toEqual([
      'Version 1 and Version 2 are the same setup, so picking between them is only luck. Change one of them.',
    ]);
  });

  it('treats two profiles with the same settings as the same setup', () => {
    const copy = { ...profile('Standard'), name: 'copy' };
    expect(setupWeaknesses([orchestrator(profile('Standard')), orchestrator(copy)], 6, 'claude-opus')).toEqual([
      'Version 1 and Version 2 are the same setup, so picking between them is only luck. Change one of them.',
    ]);
  });

  it('tells two profiles apart by the PR sizes of a review step', () => {
    const base = profile('Double review');
    const everySize = structuredClone(base.stages);
    for (const step of everySize.flatMap((stage) => stage.versions).flatMap((version) => version.steps)) delete step.sizes;
    expect(setupWeaknesses([orchestrator(base), orchestrator({ name: 'every size', stages: everySize })], 6, 'claude-opus')).toEqual([]);
  });

  it('counts the stages in which two profiles differ when there is more than one', () => {
    expect(setupWeaknesses([orchestrator(profile('Standard')), orchestrator(profile('Low cost'))], 6, 'claude-opus')).toEqual([
      'Profiles Standard and Low cost differ in 2 stages, so a win will not say which one caused it.',
    ]);
  });

  it('finds none when two profiles differ in one stage', () => {
    const base = profile('Standard');
    const review = profile('Double review').stages.find((stage) => stage.id === 'review');
    const stricter = { name: 'stricter', stages: base.stages.map((stage) => (review && stage.id === review.id ? review : stage)) };
    expect(setupWeaknesses([orchestrator(base), orchestrator(stricter)], 6, 'claude-opus')).toEqual([]);
  });

  it('warns when a single agent runs a model that the profile does not use', () => {
    expect(setupWeaknesses([agent({ model: 'claude-haiku' }), orchestrator(profile('Standard'))], 6, 'claude-opus')).toEqual([
      'Version 1 runs Haiku, which profile Standard does not use, so a win will not say whether the stages or the model caused it.',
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

  it('leaves runs with a run profile out of the ceiling and says so', () => {
    expect(tokenCeilingText([agent(), orchestrator(profile('Standard'))], 3)).toBe(
      'Single agents can use at most 300k tokens. The 3 runs with a run profile come on top, within the limits of their profile.',
    );
  });

  it('gives no number when every version is a run', () => {
    expect(tokenCeilingText([orchestrator(profile('Standard')), orchestrator(profile('Low cost'))], 3)).toBe(
      'No token ceiling for the whole test: runs with a run profile follow the limits of their profile.',
    );
  });
});
