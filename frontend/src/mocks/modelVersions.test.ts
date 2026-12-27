import { expect, it } from 'vitest';
import { INITIAL_RUNS } from './mockData';

const agentsOf = (run: (typeof INITIAL_RUNS)[number]) => [run, ...run.steps];

it('gives every agent of a started run its version, one for each family', () => {
  const started = INITIAL_RUNS.filter((run) => run.status.state !== 'queued');
  expect(started.some((run) => run.steps.some((step) => step.state === 'pending'))).toBe(true);
  for (const run of started) {
    const versions = new Map(agentsOf(run).map((agent) => [agent.model, agent.modelVersion]));
    for (const agent of agentsOf(run)) expect([run.id, agent.modelVersion]).toEqual([run.id, versions.get(agent.model)]);
    expect([run.id, [...versions.values()].includes(null)]).toEqual([run.id, false]);
  }
});

it('leaves a queued run without versions until it starts', () => {
  const queued = INITIAL_RUNS.filter((run) => run.status.state === 'queued');
  expect(queued.length).toBeGreaterThan(0);
  expect(queued.flatMap(agentsOf).every((agent) => agent.modelVersion === null)).toBe(true);
});
