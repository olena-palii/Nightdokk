import { expect, it } from "vitest";
import { INITIAL_RUNS } from "./mockData";
import { PAST_SEEDS } from "./pastRunSeeds";
import { RUN_AGENT_SEEDS } from "./runAgents";

it("names the agent of every run on purpose instead of leaving it to the default", () => {
  const seeded = new Set([...Object.keys(RUN_AGENT_SEEDS), ...PAST_SEEDS.map(({ id }) => id)]);
  expect(INITIAL_RUNS.filter((run) => !seeded.has(run.id)).map(({ id }) => id)).toEqual([]);
});
