import { sessionId } from "@/domain/sessionIds";
import { STAGE_LABELS } from "@/domain/stages";
import type { AgentSession, Run, RunStep, StreamEvent } from "@/domain/types";
import { WRITTEN_SESSIONS } from "./agentSessionStreams";

const FIRST_AGENT_SESSION = 101;

const clock = (minutes: number) => `${String(9 + Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}:00`;

function stepEvent(run: Run, step: RunStep, at: string): StreamEvent {
  const base = { stage: step.stage ?? run.stage, minutesAgo: run.updatedMinAgo, at };
  switch (step.state) {
    case "failed":
      return { ...base, kind: "error", text: run.now };
    case "running":
      return { ...base, kind: "text", text: `Working on: ${step.label}.` };
    case "waiting":
      return { ...base, kind: "text", text: `Stopped at: ${step.label}. I go on when the work agent has answered.` };
    case "cancelled":
      return { ...base, kind: "text", text: `Stopped before the end: ${step.label}.` };
    default:
      return { ...base, kind: "done", text: `${step.label}: done.` };
  }
}

function workSession(run: Run, steps: readonly [RunStep, ...RunStep[]]): Omit<AgentSession, "id"> {
  const [first] = steps;
  const written = first.agent ? WRITTEN_SESSIONS[run.id]?.[first.agent] : undefined;
  return {
    agent: first.agent ?? first.label,
    role: first.stage ? STAGE_LABELS[first.stage].label : first.label,
    task: written?.task ?? first.label,
    stepIds: steps.map((step) => step.id),
    stream: written?.stream ?? steps.map((step, index) => stepEvent(run, step, clock(index * 10))),
  };
}

function stepsByAgent(run: Run): [RunStep, ...RunStep[]][] {
  const groups = new Map<string, [RunStep, ...RunStep[]]>();
  for (const step of run.steps.filter(({ stage, state }) => stage !== "work" && state !== "pending")) {
    const key = step.agent ?? step.id;
    const group = groups.get(key);
    if (group) group.push(step);
    else groups.set(key, [step]);
  }
  return [...groups.values()];
}

const WORK_AGENT = "Work agent";

function mainSession(run: Run): Omit<AgentSession, "id"> {
  const stepIds = run.steps.filter((step) => step.stage === "work" && step.state !== "pending").map((step) => step.id);
  return { agent: null, role: WORK_AGENT, task: "", stepIds, stream: [] };
}

export function withAgentSessions(runs: readonly Run[]): Run[] {
  let next = FIRST_AGENT_SESSION;
  return runs.map((run) => {
    if (run.kind !== "orchestrator" || run.status.state === "queued") return run;
    const sessions = [mainSession(run), ...stepsByAgent(run).map((steps) => workSession(run, steps))];
    return { ...run, agentSessions: sessions.map((session) => ({ ...session, id: sessionId(next++) })) };
  });
}
