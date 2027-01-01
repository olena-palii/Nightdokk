import type { BoardTask } from "@/domain/types";
import { mergedAt } from "./homeRuns";

export const MANAGER_TASKS: readonly Omit<BoardTask, "boardId">[] = [
  { id: "tsk-30", key: "GC-11", parentId: "st-2", title: "Trim payee names on import", priority: "P2", waitsFor: [], work: { kind: "agent", runId: "run-065" } },
  { id: "tsk-31", key: "GC-12", parentId: "st-2", title: "Parse statements in a worker", priority: "P1", waitsFor: [], work: { kind: "agent", runId: "run-082" } },
  { id: "tsk-32", key: "GC-13", parentId: "st-2", title: "Match refunds with their purchases", priority: "P1", waitsFor: [], work: { kind: "agent", runId: "run-070" } },
  { id: "tsk-33", key: "GC-14", parentId: "st-2", title: "Show the import time in the list", priority: "P3", waitsFor: [], work: { kind: "agent", runId: "run-077" } },
  { id: "tsk-35", key: "ND-49", parentId: "st-7", title: "Cache the parsed workflow file", priority: "P3", waitsFor: [], work: { kind: "agent", runId: "run-062" }, history: mergedAt("07:50") },
  { id: "tsk-36", key: "ND-50", parentId: "st-7", title: "Retry provider calls with back-off", priority: "P1", waitsFor: [], work: { kind: "agent", runId: "run-067" }, history: mergedAt("07:20") },
  { id: "tsk-37", key: "ND-51", parentId: "st-7", title: "Log the start time of each container", priority: "P3", waitsFor: [], work: { kind: "agent", runId: "run-068" }, history: mergedAt("06:55") },
  { id: "tsk-38", key: "ND-52", parentId: "st-7", title: "Log run events before replying", priority: "P1", waitsFor: [], work: { kind: "agent", runId: "run-073" } },
  { id: "tsk-39", key: "ND-53", parentId: "st-7", title: "Prune merged worktrees every night", priority: "P2", waitsFor: [], work: { kind: "agent", runId: "run-074" } },
  { id: "tsk-40", key: "ND-54", parentId: "st-7", title: "Stop a stuck git fetch", priority: "P2", waitsFor: [], work: { kind: "agent", runId: "run-080" } },
  { id: "tsk-41", key: "ND-55", parentId: "st-7", title: "Add a busy timeout to worker connections", priority: "P1", waitsFor: [], work: { kind: "agent", runId: "run-096" } },
  { id: "tsk-34", key: "GC-15", parentId: "st-2", title: "Compare totals with the bank", priority: "P1", waitsFor: ["tsk-29"], work: { kind: "human", column: "backlog" } },
];
