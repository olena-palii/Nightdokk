import { expect, it } from "vitest";
import { isFinishedRun } from "@/domain/groupComparison";
import { workingRuns } from "@/domain/runCounts";
import { scoreCards } from "@/domain/scoreCards";
import { INITIAL_RUNS } from "./mockData";
import { INITIAL_PROFILES } from "./profiles";

const names = INITIAL_PROFILES.map(({ name }) => name);

it("launches every seed run with a profile that Stages lists", () => {
  expect(INITIAL_RUNS.filter((run) => !names.includes(run.profile)).map(({ id }) => id)).toEqual([]);
});

it("gives each seed profile enough finished runs for a score, and no two the same score", () => {
  const cards = scoreCards(workingRuns(INITIAL_RUNS), (run) => run.profile, names);
  const scores = cards.flatMap((card) => (card.kind === "scored" ? [card.score] : []));
  expect(new Set(scores).size).toBe(names.length);
  expect(cards.reduce((sum, card) => sum + card.finished, 0)).toBe(workingRuns(INITIAL_RUNS).filter(isFinishedRun).length);
});

it("has a second Agent review step only in the Double review profile, and cheaper models only in Low cost", () => {
  const reviewers = INITIAL_PROFILES.map(({ stages }) => stages.find(({ id }) => id === "review")?.versions.at(-1)?.steps.length);
  expect(reviewers).toEqual([3, 3, 4]);
  const expensive = INITIAL_PROFILES.map(({ stages }) =>
    stages.some(({ versions }) => versions.some(({ steps }) => steps.some(({ model }) => model === "claude-opus" || model === "default"))));
  expect(expensive).toEqual([true, false, true]);
});

it("gives the run agent one step, with a different model in each profile", () => {
  const steps = INITIAL_PROFILES.map(({ stages }) => stages.find((stage) => stage.id === "work")?.versions.at(-1)?.steps ?? []);
  expect(steps.map((list) => list.map(({ model, skills }) => [model, skills.join()]))).toEqual([
    [["default", "reproduce,implement,refactor"]],
    [["claude-haiku", "reproduce,implement"]],
    [["claude-opus", "reproduce,implement,refactor"]],
  ]);
});
