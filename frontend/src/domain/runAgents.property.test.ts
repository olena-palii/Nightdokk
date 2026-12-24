import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { RUN_AGENTS, coordinators, reported, runAgent, runAgentCaption, type ReportEvent } from './runAgents';
import type { Run, RunAgentName } from './types';

const names = Object.keys(RUN_AGENTS) as RunAgentName[];
const run = fc.record({
  agent: fc.constantFrom(...names),
  stage: fc.string(),
  state: fc.string(),
});
const lead = ({ agent, stage, state }: { agent: RunAgentName; stage: string; state: string }) =>
  runAgent({ agent, stage, status: { state } } as unknown as Pick<Run, 'agent' | 'stage' | 'status'>);

describe('runAgent', () => {
  it('always names an agent of the roster, under its own name', () => {
    fc.assert(
      fc.property(run, (input) => {
        const profile = lead(input);
        expect(RUN_AGENTS[profile.name]).toBe(profile);
        expect(profile.bio.trim()).not.toBe('');
      }),
    );
  });

  it('captions a coordinator with the profile of its run, and a reviewer or manager with its role', () => {
    fc.assert(
      fc.property(run, fc.string(), (input, profile) => {
        const launched = { ...input, profile, status: { state: input.state } } as unknown as Run;
        expect(runAgentCaption(launched)).toBe(runAgent(launched).role ?? profile);
      }),
    );
    const roles = names.filter((name) => RUN_AGENTS[name].role !== null);
    expect(roles).toEqual(['Dusk', 'Rune', 'Moss', 'Pip', 'Ember']);
  });

  it('lists the coordinators of some runs once each, busiest first', () => {
    const led = (agent: RunAgentName) => ({ agent }) as Run;
    expect(coordinators([led('Orbit'), led('Nori'), led('Fern'), led('Nori')])).toEqual(['Nori', 'Fern', 'Orbit']);
    expect(coordinators([])).toEqual([]);
  });

  it('shows the stored agent everywhere except an unfinished agent review, which one reviewer leads', () => {
    fc.assert(
      fc.property(run, run, (a, b) => {
        const reviewing = (input: typeof a) => input.stage === 'review' && input.state !== 'completed';
        if (!reviewing(a)) expect(lead(a).name).toBe(a.agent);
        const review = { stage: 'review', state: 'working' };
        expect(lead({ ...a, ...review }).name).toBe(lead({ ...b, ...review }).name);
      }),
    );
  });

  it('changes only the agent line when a run is cancelled, paused, resumed, continued, approved, sent back or answered', () => {
    const events: ReportEvent[] = ['cancel', 'pause', 'resume', 'continue', 'approve', 'changes', 'reply'];
    fc.assert(
      fc.property(fc.constantFrom(...events), fc.string(), (event, report) => {
        const before = { id: 'run-1', report } as unknown as Run;
        const after = reported(before, event);
        expect({ ...after, report: '' }).toEqual({ ...before, report: '' });
        expect(after.report.trim()).not.toBe('');
        expect(after.report).toMatch(/^[A-Z]/);
      }),
    );
  });
});
