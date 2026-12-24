import { expect, it } from "vitest";
import { INITIAL_RUNS } from "./mockData";

it("shows no step as running while its run waits or has stopped", () => {
  const stopped = INITIAL_RUNS.filter((run) => run.status.state !== "running");
  const spinning = stopped.filter((run) => run.steps.some((step) => step.state === "running")).map(({ id }) => id);
  expect(spinning).toEqual([]);
});

it("names the stage of every orchestrator step, and of no session job's step", () => {
  const missing = INITIAL_RUNS.filter((run) => run.kind === "orchestrator").flatMap((run) =>
    run.steps.filter((step) => !step.stage).map((step) => `${run.id}/${step.id}`));
  const extra = INITIAL_RUNS.filter((run) => run.kind === "job").flatMap((run) =>
    run.steps.filter((step) => step.stage).map((step) => `${run.id}/${step.id}`));
  expect({ missing, extra }).toEqual({ missing: [], extra: [] });
});
