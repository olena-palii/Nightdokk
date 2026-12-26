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
    stages.some(({ versions }) => versions.some(({ steps }) => steps.some(({ model }) => model === "claude-opus-5-5"))));
  expect(expensive).toEqual([true, false, true]);
});

it("gives each work role one agent, which differs between the profiles", () => {
  const roles = (id: string) => INITIAL_PROFILES.map(({ stages }) => {
    const steps = stages.find((stage) => stage.id === id)?.versions.at(-1)?.steps ?? [];
    return steps.map(({ model, enabled }) => `${model} ${enabled ? "on" : "off"}`);
  });
  expect(roles("implement")).toEqual([["claude-sonnet-5-5 on"], ["claude-haiku-5-5 on"], ["claude-opus-5-5 on"]]);
  expect(roles("refactor")).toEqual([["gpt-6.2-sol on"], ["claude-haiku-5-5 off"], ["gpt-6.2-sol on"]]);
});
