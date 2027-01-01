import { describe, expect, it } from "vitest";
import { isOwnRun } from "@/domain/format";
import { TODAY } from "@/domain/today";
import { INITIAL_PROJECTS, INITIAL_RUNS } from "./mockData";
import { runModels, type Run } from "@/domain/types";
import { groupByDay, summarize, type HistoryKind } from "@/domain/history";
import { PROJECT_HISTORY } from "./historyData";

function latestKind(run: Run): HistoryKind {
  if (run.status.state === "failed") return "failed";
  if (run.status.state === "waiting_input") return "waiting";
  if (run.pr?.state === "merged") return "merged";
  return run.pr?.review === "awaiting_you" ? "ready" : "started";
}

describe("project history data", () => {
  it("gives every entry a unique id", () => {
    const ids = PROJECT_HISTORY.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("lists each agent and provider of an entry once", () => {
    const twice = PROJECT_HISTORY.filter(
      (entry) => new Set(entry.contributions.map(({ agent, provider }) => `${agent} ${provider}`)).size < entry.contributions.length,
    );
    expect(twice.map((entry) => entry.runId)).toEqual([]);
  });

  it.each(INITIAL_PROJECTS)("covers several days up to today for $name", ({ id }) => {
    const entries = PROJECT_HISTORY.filter((entry) => entry.projectId === id);
    const days = groupByDay(entries);
    expect(days.length).toBeGreaterThan(1);
    expect(days[0]?.date).toBe(TODAY);
    expect(days.reduce((sum, day) => sum + day.tokens, 0)).toBe(summarize(entries).tokens);
  });

  it.each(INITIAL_RUNS.filter((run) => run.status.state !== "queued" && isOwnRun(run)))(
    "matches the status, agents, and tokens of $id",
    (run) => {
      const entries = PROJECT_HISTORY.filter((entry) => entry.runId === run.id);
      const latest = groupByDay(entries)[0]?.entries[0];
      expect(latest).toMatchObject({ projectId: run.projectId, title: run.title, kind: latestKind(run) });

      const expected = new Map<string, number>();
      for (const step of run.steps) {
        if (step.state === "pending") continue;
        const { provider } = runModels[step.model];
        const name = step.agent ? `${step.agent} · ${provider}` : provider;
        expected.set(name, (expected.get(name) ?? 0) + step.tokens);
      }
      const actual = summarize(entries).agents.map(({ name, tokens }) => [name, tokens] as const);
      expect(new Map(actual)).toEqual(expected);
    },
  );
});
