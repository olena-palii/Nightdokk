import { expect, it } from "vitest";
import { startingBudget, DEFAULT_RUN_LIMITS } from "@/domain/limits";
import { runProvider } from "@/domain/types";
import { INITIAL_RUNS } from "./mockData";

it("counts each run's budget in the unit its provider reports: dollars where it has prices, else tokens", () => {
  const wrong = INITIAL_RUNS.filter(
    (run) => run.budget && run.budget.unit !== startingBudget(DEFAULT_RUN_LIMITS, runProvider(run)).unit,
  ).map(({ id }) => id);
  expect(wrong).toEqual([]);
});
