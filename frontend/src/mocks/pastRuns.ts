import type { HistoryEntry } from "@/domain/history";
import { TODAY } from "@/domain/today";
import { runModels, type AgentTelemetry, type ReviewFinding, type Run, type RunModelId, type RunStep, type StageId, type StageLoop } from "@/domain/types";
import { createRun } from "./createRun";
import { CURRENT_VERSIONS } from "./modelVersions";
import { PAST_SEEDS, type Gate, type PastSeed } from "./pastRunSeeds";

const STEP_STAGE_OF: Record<string, StageId> = {
  tester: "reproduce",
  architect: "implement",
  coder: "implement",
  verifier: "verify",
  reviewer: "review",
  "security-audit": "review",
};

const LOOP_FROM: Record<Gate, Pick<StageLoop, "from"> & Partial<StageLoop>> = {
  checks: { from: "verify" },
  conflict: { from: "ci", unmet: "conflict" },
  comments: { from: "ci", unmet: "comments" },
  agent_review: { from: "review" },
  you: { from: "review", byOwner: true },
};

const priced = (model: RunModelId) => runModels[model].provider === "claude";
const SEEDS = PAST_SEEDS;
const VERSIONS: Readonly<Record<RunModelId, string>> = { ...CURRENT_VERSIONS, "claude-opus": "5.5", "claude-sonnet": "5.5" };

function findings(seed: PastSeed): ReviewFinding[] {
  return (seed.issues ?? []).map(([priority, title, tags, status], index) => ({
    id: `${seed.id}-f${String(index + 1)}`,
    priority,
    title,
    location: seed.file[0],
    status,
    foundBy: "reviewer",
    tags,
  }));
}

const minutesOf = (seed: PastSeed) => seed.steps.reduce((sum, [, , , , minutes]) => sum + minutes, 0);
const daysAgo = (date: string) => Math.round((Date.parse(TODAY) - Date.parse(date)) / 86_400_000);
const LAST_MINUTE_OF_DAY = 1439;
const finishedMinAgo = ({ date, time }: PastSeed) =>
  daysAgo(date) * 1440 + LAST_MINUTE_OF_DAY - (Number(time.slice(0, 2)) * 60 + Number(time.slice(3)));

const REFACTOR_SHARE = 0.2;
const cents = (value: number) => Math.round(value * 100) / 100;

function withRefactor(step: RunStep): RunStep[] {
  const tokens = Math.round(step.tokens * REFACTOR_SHARE);
  const minutes = Math.round(step.minutes * REFACTOR_SHARE);
  const costUsd = step.costUsd === null ? null : cents(step.costUsd * REFACTOR_SHARE);
  const rest = step.costUsd === null || costUsd === null ? null : cents(step.costUsd - costUsd);
  return [
    { ...step, tokens: step.tokens - tokens, minutes: step.minutes - minutes, costUsd: rest },
    { ...step, id: "refactor", stage: "refactor", label: "Refactor step", attempts: 1, tokens, minutes, costUsd },
  ];
}

function steps(seed: PastSeed): RunStep[] {
  const all = seed.steps.map(([agent, model, tokens, costUsd, minutes], index): RunStep => ({
    id: `s${String(index + 1)}`,
    stage: STEP_STAGE_OF[agent] ?? "implement",
    label: `${agent[0]?.toUpperCase() ?? ""}${agent.slice(1)} step`,
    model,
    modelVersion: VERSIONS[model],
    effort: seed.effort,
    agent,
    state: seed.failed && index === seed.steps.length - 1 ? "failed" : "done",
    attempts: 1 + (seed.back?.length ?? 0),
    minutes,
    tokens,
    costUsd,
  }));
  return seed.refactored ? all.flatMap((step) => (step.agent === "coder" ? withRefactor(step) : [step])) : all;
}

function events(seed: PastSeed): Run["events"] {
  const asked: Run["events"] = seed.asked
    ? [{ atMin: 4, kind: "ask", label: seed.asked }, { atMin: 6, kind: "reply", label: "You replied" }]
    : [];
  const end: Run["events"] = seed.failed
    ? [{ atMin: minutesOf(seed), kind: "fail", label: seed.failed[1] }]
    : [{ atMin: minutesOf(seed) - 2, kind: "pr", label: `PR #${String(seed.pr)} opened` }];
  return [...asked, ...end];
}

function pastRun(seed: PastSeed): Run {
  const { id, profile, report, projectId, title, model, effort, failed, pr } = seed;
  const [path, added, removed] = seed.file;
  const loops = (seed.back ?? []).map(([gate, reason], index) => ({ ...LOOP_FROM[gate], to: "implement" as const, reason, atMin: 12 * (index + 1) }));
  return createRun({
    id,
    profile,
    report,
    projectId,
    title,
    model,
    modelVersion: VERSIONS[model],
    effort,
    status: failed ? { state: "failed" } : { state: "completed" },
    stage: failed ? failed[0] : "review",
    now: failed ? failed[1] : `PR #${String(pr)} merged`,
    branch: `past/${id}`,
    worktreeRemoved: true,
    loops,
    events: events(seed),
    stream: failed ? [{ stage: failed[0], minutesAgo: finishedMinAgo(seed), at: `${seed.time}:00`, kind: "error", text: failed[1] }] : [],
    maxRounds: seed.maxRounds ?? 7,
    budget: priced(model) ? { unit: "usd", max: seed.budget } : { unit: "tokens", max: seed.budget },
    steps: steps(seed),
    files: [{ path, added, removed, uncommitted: false }],
    findings: findings(seed),
    elapsedSec: minutesOf(seed) * 60,
    updatedMinAgo: finishedMinAgo(seed),
    pr: pr
      ? { number: pr, title, state: "merged", checks: { passed: 8, failed: 0, pending: 0 }, review: "approved", conflict: false, unresolvedComments: 0, unavailableReason: null }
      : null,
  });
}

export const PAST_RUNS: Run[] = SEEDS.map(pastRun);

const fresh = SEEDS.filter((seed) => !seed.recorded);

export const PAST_HISTORY: readonly HistoryEntry[] = fresh.map((seed) => ({
  id: `h-${seed.id}`,
  projectId: seed.projectId,
  date: seed.date,
  time: seed.time,
  kind: seed.failed ? "failed" : "merged",
  title: seed.title,
  runId: seed.id,
  profile: seed.profile,
  contributions: seed.steps.map(([agent, model, tokens]) => ({ agent, provider: runModels[model].provider, tokens })),
  ...(seed.back?.some(([gate]) => gate === "agent_review") ? { reviewRejections: seed.back.filter(([gate]) => gate === "agent_review").length } : {}),
}));

export const PAST_TELEMETRY: AgentTelemetry = Object.fromEntries(
  fresh.map((seed) => [
    seed.id,
    Object.fromEntries(seed.steps.map(([agent, , tokens]) => [agent, [1, Math.round(tokens / 2500), seed.back?.length ? 1 : 0] as const])),
  ]),
);
