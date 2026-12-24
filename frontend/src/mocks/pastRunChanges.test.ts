import { expect, it } from "vitest";
import { INITIAL_RUNS } from "./mockData";

it("never lets an agent log an issue on its own run", () => {
  const own = INITIAL_RUNS.flatMap((run) => run.findings.filter((issue) => issue.foundBy === run.agent).map(({ id }) => id));
  expect(own).toEqual([]);
});

it("gives every finished run that Agent review sent back an issue that was fixed", () => {
  const unexplained = INITIAL_RUNS.filter(
    (run) =>
      (run.status.state === "completed" || run.status.state === "failed") &&
      run.loops.some((loop) => loop.from === "review" && !loop.byOwner) &&
      !run.findings.some((issue) => issue.status === "fixed"),
  ).map(({ id }) => id);
  expect(unexplained).toEqual([]);
});
